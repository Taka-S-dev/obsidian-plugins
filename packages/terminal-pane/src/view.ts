// The terminal pane: a row of tabs, one TerminalSession per tab.
import { ItemView, Menu, Scope, setIcon, setTooltip, TFile, type TAbstractFile, type ViewStateResult, type WorkspaceLeaf, type WorkspaceSplit } from "obsidian";
import { type BrokenLinks, brokenLinksTo, totalBroken } from "./broken-links.ts";
import { type Change, ChangeList } from "./changes.ts";
import { tabHeaderEl, refreshHeader, menuItemEl } from "./obsidian-internals.ts";
import { askText } from "./paste-confirm.ts";
import { type SessionContext, TerminalSession } from "./session.ts";
import { searchColorsFor } from "./theme.ts";
import { TaskbarBadge } from "./taskbar.ts";
import { flashTaskbar, stopFlashing } from "./taskbar-attention.ts";

export const VIEW_TYPE = "terminal-pane";
const transferring = new WeakMap<WorkspaceLeaf, TerminalSession>();

/** A note saved this soon after typing in it is taken to be the editor's own save. */
const TYPING_GRACE_MS = 5000;

const CHANGE_ICONS: Record<Change["kind"], string> = {
  created: "file-plus",
  modified: "file-pen-line",
  renamed: "file-symlink",
  deleted: "file-x",
};

/** What the view saves in the workspace layout, so its tabs come back after a restart. */
interface SavedState {
  sessions: string[];
  active: number;
  /** Names the user gave the tabs, in the same order; null where none was given. */
  names?: (string | null)[];
}

function readState(state: unknown): SavedState | null {
  const raw = state as { sessions?: unknown; active?: unknown; names?: unknown } | null;
  if (!Array.isArray(raw?.sessions)) return null;
  const sessions = raw.sessions.filter((id): id is string => typeof id === "string");
  const names = Array.isArray(raw.names) ? raw.names.map((n) => (typeof n === "string" && n !== "" ? n : null)) : [];
  return { sessions, active: typeof raw.active === "number" ? raw.active : 0, names };
}

export class TerminalView extends ItemView {
  private readonly taskbarBadge = new TaskbarBadge();
  navigation = false;
  private sessions: TerminalSession[] = [];
  private current: TerminalSession | null = null;
  /** The row above the terminal: the assistants connected and the notes changed. */
  private barEl: HTMLElement | null = null;
  private body: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private layoutWindow: Window | null = null;
  private statusBar: HTMLElement | null = null;
  private findEl: HTMLElement | null = null;
  private findInput: HTMLInputElement | null = null;
  private findCount: HTMLElement | null = null;
  private readonly changes = new ChangeList();
  private changesButton: HTMLElement | null = null;
  private assistantsEl: HTMLElement | null = null;
  /** In a sidebar, when turned on: which terminal this is, a menu of the others, and a +. */
  private switcherEl: HTMLElement | null = null;
  /** When each note was last typed in, so the editor's own saves are not taken for a program's. */
  private readonly typedAt = new Map<string, number>();
  /** Set once the first tabs exist, from the saved state or, failing that, the default profile. */
  private populated = false;

  constructor(leaf: WorkspaceLeaf, private readonly ctx: SessionContext) {
    super(leaf);
    // Obsidian reads keys before the page does and hands them to the active view's scope. A value
    // other than undefined or false ends the lookup there without preventDefault, so the key
    // reaches the terminal instead of a hotkey (Ctrl+P, Ctrl+W, Esc, ...). Undefined falls through
    // to Obsidian's own scope, which runs this plugin's hotkeys.
    this.scope = new Scope(this.app.scope);
    this.scope.register(null, null, (event) => (this.ctx.passToObsidian(event) ? undefined : true));
  }

  getViewType(): string { return VIEW_TYPE; }
  getIcon(): string { return "square-terminal"; }
  getDisplayText(): string { return this.current?.title ?? this.ctx.s.untitled; }

  getState(): Record<string, unknown> {
    const state: SavedState = {
      sessions: this.sessions.map((session) => session.profileId),
      active: this.current ? this.sessions.indexOf(this.current) : 0,
      names: this.sessions.map((session) => session.customName),
    };
    return { ...super.getState(), ...state };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const saved = readState(state);
    if (saved && saved.sessions.length > 0 && this.body && !this.populated) {
      this.populated = true;
      saved.sessions.forEach((id, i) => {
        const session = this.add(id, false);
        if (session) session.customName = saved.names?.[i] ?? null;
      });
      this.activate(this.sessions[Math.min(Math.max(saved.active, 0), this.sessions.length - 1)]);
      await this.migrateTabs();
    }
    await super.setState(state, result);
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("terminal-pane-view");
    this.applyTitleBar();
    const bar = (this.barEl = this.contentEl.createDiv({ cls: "terminal-pane-bar" }));
    this.buildSwitcher(bar);

    const actions = bar.createDiv({ cls: "terminal-pane-actions" });
    this.assistantsEl = actions.createDiv({ cls: "terminal-pane-assistants" });
    setIcon(this.assistantsEl.createSpan({ cls: "terminal-pane-assistants-icon" }), "plug-zap");
    this.assistantsEl.createSpan({ cls: "terminal-pane-assistants-names" });
    this.renderAssistants();
    this.changesButton = this.button(actions, "file-diff", "", (event) => this.changesMenu(event));
    this.changesButton.addClass("terminal-pane-changes");
    this.changesButton.createSpan({ cls: "terminal-pane-changes-count" });
    this.renderChanges();


    this.body = this.contentEl.createDiv({ cls: "terminal-pane-body" });
    this.buildFindBar(this.body);
    const transferred = transferring.get(this.leaf);
    if (transferred) {
      transferring.delete(this.leaf);
      this.populated = true;
      this.body.append(transferred.el);
      this.sessions.push(transferred);
      this.bindSession(transferred);
      this.activate(transferred);
    }

    // Files dropped on the terminal are typed in as paths, as in VS Code.
    this.registerDomEvent(this.body, "dragover", (event) => {
      if (!this.current || this.current.status !== "running") return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    });
    this.registerDomEvent(this.body, "drop", (event) => {
      const session = this.current;
      if (!session || session.status !== "running") return;
      event.preventDefault();
      event.stopPropagation();
      const text = this.ctx.dropText(event.dataTransfer);
      if (text) session.paste(text);
    });

    this.updateLayout();
    this.registerEvent(this.app.workspace.on("layout-change", () => this.updateLayout()));
    this.registerEvent(this.app.workspace.on("css-change", () => this.applyAppearance()));
    const onFonts = () => { for (const session of this.sessions) session.fontsChanged(); };
    document.fonts.addEventListener("loadingdone", onFonts);
    this.register(() => document.fonts.removeEventListener("loadingdone", onFonts));
    this.watchVault();
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      if (leaf !== this.leaf) return;
      this.current?.setAttention(false);
      this.current?.focus();
    }));
    // setState usually follows onOpen with the saved tabs; open the default profile if it does not.
    window.setTimeout(() => {
      if (this.populated || !this.body) return;
      this.add(this.ctx.settings.defaultProfile);
    }, 0);
  }

  async onClose(): Promise<void> {
    this.taskbarBadge.dispose();
    this.observer?.disconnect();
    this.statusBar = null;
    tabHeaderEl(this.leaf)?.removeClass("terminal-pane-attention");
    stopFlashing(this);
    for (const session of this.sessions) session.dispose();
    this.sessions = [];
    this.current = null;
  }

  // Used by the plugin's commands

  /** Opens a new tab running the profile, and shows it unless `show` is false. */
  add(profileId: string, show = true): TerminalSession | null {
    if (show && this.sessions.length > 0) {
      void this.openTab(profileId);
      return null;
    }
    if (!this.body) return null;
    this.populated = true;
    const session = new TerminalSession(this.body, this.ctx, profileId);
    this.bindSession(session);
    session.setVisible(false);
    this.sessions.push(session);
    if (show) this.activate(session);
    else this.renderTabs();
    session.start();
    return session;
  }

  private bindSession(session: TerminalSession): void {
    session.onChange = () => this.renderTabs();
    session.onAttention = () => this.attention(session);
    session.onFindResults((index, count) => {
      if (session === this.current) this.showFindCount(index, count);
    });
  }

  /** Create a native sibling tab in the same window, including popouts and sidebars. */
  async openTab(profileId: string, session?: TerminalSession, focus = true): Promise<WorkspaceLeaf> {
    const parent = this.leaf.parent;
    const children = (parent as unknown as { children: WorkspaceLeaf[] }).children;
    const leaf = this.app.workspace.createLeafInParent(parent as unknown as WorkspaceSplit, children.indexOf(this.leaf) + 1);
    if (session) transferring.set(leaf, session);
    try {
      await leaf.setViewState({ type: VIEW_TYPE, active: focus, state: { sessions: [profileId], active: 0 } });
    } catch (error) {
      transferring.delete(leaf);
      leaf.detach();
      throw error;
    }
    if (focus) await this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  /** Split legacy inner tabs into native tabs without restarting their processes. */
  async migrateTabs(): Promise<void> {
    const active = this.current;
    let activeLeaf: WorkspaceLeaf | undefined;
    // Inserting after this leaf in reverse order preserves the original tab order.
    for (const session of this.sessions.slice(1).reverse()) {
      const leaf = await this.openTab(session.profileId, session, false);
      this.sessions.splice(this.sessions.indexOf(session), 1);
      if (session === active) activeLeaf = leaf;
    }
    if (this.sessions.length && !this.sessions.includes(this.current!)) this.activate(this.sessions[0]);
    this.renderTabs();
    if (activeLeaf) await this.app.workspace.revealLeaf(activeLeaf);
    this.app.workspace.requestSaveLayout();
  }

  activate(session: TerminalSession): void {
    if (session !== this.current) this.closeFind(false);
    for (const other of this.sessions) other.setVisible(other === session);
    this.current = session;
    session.setAttention(false);
    this.renderTabs();
    session.focus();
    this.app.workspace.requestSaveLayout();
  }

  /** The terminal tabs in this tab group, in tab order. */
  private siblings(): WorkspaceLeaf[] {
    const siblings = this.app.workspace.getLeavesOfType(VIEW_TYPE).filter(l => l.parent === this.leaf.parent);
    const children = (this.leaf.parent as unknown as { children: WorkspaceLeaf[] }).children;
    return siblings.sort((a, b) => children.indexOf(a) - children.indexOf(b));
  }

  /** Moves to the next (1) or previous (-1) tab, wrapping around. */
  cycle(step: number): void {
    const siblings = this.siblings();
    if (siblings.length < 2) return;
    const index = siblings.indexOf(this.leaf);
    void this.app.workspace.revealLeaf(siblings[(index + step + siblings.length) % siblings.length]);
  }

  /** Closes a tab and stops its program; closing the last tab closes the pane. */
  close(session: TerminalSession): void {
    const index = this.sessions.indexOf(session);
    if (index === -1) return;
    session.dispose();
    this.sessions.splice(index, 1);
    if (this.sessions.length === 0) {
      this.current = null;
      this.leaf.detach();
      return;
    }
    if (this.current === session) this.activate(this.sessions[Math.min(index, this.sessions.length - 1)]);
    else this.renderTabs();
    this.app.workspace.requestSaveLayout();
  }

  activeSession(): TerminalSession | null { return this.current; }

  /** Shows the search bar over the current terminal, starting from the selected text if any. */
  openFind(): void {
    const session = this.current;
    const input = this.findInput;
    if (!session || !input || !this.findEl) return;
    this.findEl.removeClass("is-hidden");
    const selected = session.selection();
    if (selected && !selected.includes("\n")) input.value = selected;
    input.focus();
    input.select();
    if (input.value) this.runFind(true, true);
  }

  findSession(profileId: string): TerminalSession | undefined {
    return this.sessions.find((session) => session.profileId === profileId);
  }

  focusActive(): void { this.current?.focus(); }

  /** The tab's own row already names the terminals; without the title bar they get its height. */
  private applyTitleBar(): void {
    this.containerEl.toggleClass("terminal-pane-no-title-bar", !this.ctx.settings.showTitleBar);
  }

  /** The open terminals, in tab order. */
  terminals(): readonly TerminalSession[] {
    return this.sessions;
  }

  /** Re-reads colors, font and font size for every tab. */
  applyAppearance(): void {
    this.applyTitleBar();
    for (const session of this.sessions) session.applyAppearance();
    this.renderTabs();
  }

  /**
   * A program may want the user. Nothing happens while its terminal has the keyboard; otherwise
   * its tab gets a blinking dot, and the taskbar button flashes when Obsidian is in the background.
   * Silent on purpose: no sound and no pop-up.
   */
  private attention(session: TerminalSession): void {
    if (!this.ctx.settings.notifications) return;
    const inBackground = !this.contentEl.ownerDocument.hasFocus();
    if (!inBackground && session.hasFocus()) return;
    session.setAttention(true);
    if (inBackground) {
      flashTaskbar(this, this.contentEl.ownerDocument);
    }
  }

  // Notes changed by the terminal's programs

  /**
   * Files in the vault that change while a program in this pane is working on what was typed, such
   * as notes an assistant edits. Changes that follow typing in Obsidian's editor are left out: they
   * are the editor saving.
   */
  private watchVault(): void {
    const { vault, workspace } = this.app;
    const working = () => this.sessions.some((session) => session.isWorking());
    const fromProgram = (file: TAbstractFile) =>
      file instanceof TFile && working() && Date.now() - (this.typedAt.get(file.path) ?? 0) > TYPING_GRACE_MS
      && !this.ctx.isRestoring(file.path);
    this.registerEvent(workspace.on("editor-change", (_editor, info) => {
      if (info.file) this.typedAt.set(info.file.path, Date.now());
    }));
    this.registerEvent(vault.on("create", (file) => {
      // Obsidian reports every file as created while it loads the vault.
      if (!workspace.layoutReady || !fromProgram(file)) return;
      this.changed(() => this.changes.record(file.path, "created"));
      void this.pairWithDeleted(file as TFile);
    }));
    this.registerEvent(vault.on("modify", (file) => {
      if (fromProgram(file)) this.changed(() => this.changes.record(file.path, "modified", this.ctx.textBefore(file.path)));
    }));
    this.registerEvent(vault.on("delete", (file) => {
      if (!fromProgram(file)) return;
      const before = this.ctx.textBefore(file.path);
      this.changed(() => this.changes.record(file.path, "deleted", before));
      // The file may already be back under another name, if the program moved it.
      const moved = before ? this.changes.list().find((c) => c.kind === "created" && this.ctx.textBefore(c.path) === before) : undefined;
      if (moved) this.changed(() => this.changes.moved(file.path, moved.path));
    }));
    // Links to a deleted or moved file are found unresolved once Obsidian has indexed the change.
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.renderChanges()));
    this.registerEvent(vault.on("rename", (file, oldPath) => {
      if (fromProgram(file)) this.changed(() => this.changes.rename(oldPath, file.path, this.ctx.textBefore(oldPath)));
    }));
  }

  /**
   * Takes a new file for a moved one when a file with the same contents was just deleted: a program
   * moving a file reaches Obsidian as a deletion and a creation.
   */
  private async pairWithDeleted(file: TFile): Promise<void> {
    let text: string;
    try {
      text = await this.app.vault.read(file);
    } catch {
      return;
    }
    const gone = text ? this.changes.deletedWith(text) : undefined;
    const created = this.changes.list().some((c) => c.path === file.path && c.kind === "created");
    if (gone && created) this.changed(() => this.changes.moved(gone.path, file.path));
  }

  /** Notes whose links pointed at a file this change deleted or moved away. */
  private brokenLinks(change: Change): BrokenLinks[] {
    const old = change.kind === "deleted" ? change.path : change.kind === "renamed" ? change.from : undefined;
    return old ? brokenLinksTo(old, this.app.metadataCache.unresolvedLinks) : [];
  }

  /** Shows which assistants are connected and which note they are told is open; hidden when none is. */
  renderAssistants(): void {
    const el = this.assistantsEl;
    if (!el) return;
    const { names, note, waiting } = this.ctx.assistants();
    // Obsidian's own tab for the pane shows it too, as when the pane's row is hidden or out of sight.
    tabHeaderEl(this.leaf)?.toggleClass("terminal-pane-waiting", waiting > 0);
    el.toggleClass("is-hidden", names.length === 0);
    this.updateBar();
    el.toggleClass("is-waiting", waiting > 0);
    if (names.length === 0) return;
    const s = this.ctx.s.assistants;
    const short = names.map((name) => name.split(" ")[0]).join(" · ");
    el.querySelector(".terminal-pane-assistants-names")?.setText(waiting > 0 ? s.waitingShort(waiting) : short);
    const lines = [s.connected(names.join(", "))];
    if (waiting > 0) lines.push(s.waiting(waiting));
    if (note) lines.push(s.sharing(note));
    const label = lines.join("\n");
    el.setAttr("aria-label", label);
    setTooltip(el, label);
  }

  /** Drops a file from the list of changes, as after its change is undone. */
  forgetChange(path: string): void {
    this.changed(() => this.changes.forget(path));
  }

  /** The changes in this terminal's list, newest first. */
  changeList(): readonly Change[] {
    return this.changes.list();
  }

  private changed(update: () => void): void {
    update();
    this.renderChanges();
    this.ctx.changesUpdated();
  }

  // Switcher

  /** The row's part that names this terminal and lists the others, as the tab's right-click does. */
  private buildSwitcher(bar: HTMLElement): void {
    const el = (this.switcherEl = bar.createDiv({ cls: "terminal-pane-switcher is-hidden" }));
    const pick = el.createDiv({ cls: "clickable-icon terminal-pane-switcher-pick", attr: { role: "button", tabindex: "0" } });
    pick.createSpan({ cls: "terminal-pane-switcher-name" });
    setIcon(pick.createSpan({ cls: "terminal-pane-switcher-chevron" }), "chevron-down");
    pick.setAttr("aria-label", this.ctx.s.tabs.switchTo);
    setTooltip(pick, this.ctx.s.tabs.switchTo);
    this.registerDomEvent(pick, "click", (event) => {
      const menu = new Menu();
      this.addTerminalList(menu, true);
      menu.showAtMouseEvent(event);
    });
    this.registerDomEvent(pick, "keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pick.click();
      }
    });
    this.button(el, "plus", this.ctx.s.tabs.newTerminal, () => this.add(this.ctx.settings.defaultProfile));
  }

  private renderSwitcher(): void {
    const el = this.switcherEl;
    if (!el) return;
    const { leftSplit, rightSplit } = this.app.workspace;
    const root = this.leaf.getRoot();
    el.toggleClass("is-hidden", !this.ctx.settings.sidebarSwitcher || (root !== leftSplit && root !== rightSplit));
    const siblings = this.siblings();
    const name = this.getDisplayText();
    // Terminals of one profile share a name, so the place in the tabs tells them apart.
    el.querySelector(".terminal-pane-switcher-name")?.setText(siblings.length > 1 ? `${name} ${siblings.indexOf(this.leaf) + 1}/${siblings.length}` : name);
    this.updateBar();
  }

  /**
   * The row shows while it has something in it, and takes no room otherwise. The assistants alone
   * do not bring it up: a connection lasts as long as the program, so the row would take its height
   * from the terminal all along. The tab's menu names them instead, and the tab carries a mark while
   * an edit waits for approval.
   */
  private updateBar(): void {
    const shown = [this.switcherEl, this.changesButton].some((el) => el && !el.hasClass("is-hidden"));
    this.barEl?.toggleClass("is-hidden", !shown);
  }

  private renderChanges(): void {
    const button = this.changesButton;
    if (!button) return;
    const count = this.changes.size;
    button.toggleClass("is-hidden", count === 0);
    this.updateBar();
    button.querySelector(".terminal-pane-changes-count")?.setText(String(count));
    const broken = totalBroken(this.changes.list().map((change) => this.brokenLinks(change)));
    button.toggleClass("has-broken-links", broken > 0);
    const s = this.ctx.s.changes;
    const label = broken > 0 ? `${s.title(count)} · ${s.brokenLinks(broken)}` : s.title(count);
    button.setAttr("aria-label", label);
    setTooltip(button, `${label}\n${s.hint}`);
  }

  /** The changed files, newest first: click shows what changed, Ctrl+click opens the file. */
  private changesMenu(event: MouseEvent): void {
    const { changes: s } = this.ctx.s;
    const menu = new Menu();
    for (const change of this.changes.list()) {
      menu.addItem((item) => {
        const broken = totalBroken([this.brokenLinks(change)]);
        const title = this.changeTitle(change);
        item.setTitle(broken > 0 ? `${title} · ${s.brokenLinks(broken)}` : title).setIcon(broken > 0 ? "unlink" : CHANGE_ICONS[change.kind]);
        item.onClick((e) => {
          if ((e.ctrlKey || e.metaKey) && change.kind !== "deleted") this.ctx.openFile(change.path, true);
          else this.ctx.reviewChange(change);
        });
      });
    }
    menu.addSeparator();
    const r = this.ctx.s.review;
    menu.addItem((item) => item.setTitle(r.reviewAll).setIcon("files").onClick(() => this.ctx.reviewAllChanges()));
    if (this.changes.list().some((change) => change.before !== undefined)) {
      menu.addItem((item) => item.setTitle(r.undoAll).setIcon("undo-2").onClick(() => this.ctx.undoAllChanges()));
    }
    menu.addItem((item) => item.setTitle(s.clear).setIcon("list-x").onClick(() => this.changed(() => this.changes.clear())));
    menu.showAtMouseEvent(event);
  }

  private changeTitle(change: Change): string {
    const { changes: s } = this.ctx.s;
    if (change.kind === "deleted") return `${change.path} ${s.deleted}`;
    if (change.kind === "renamed" && change.from) return `${change.path} ← ${change.from}`;
    if (change.kind === "created") return `${change.path} ${s.created}`;
    return change.path;
  }

  // Search bar

  /**
   * A bar over the top right of the terminal, as in VS Code. Enter finds the next match upward,
   * into older output, Shift+Enter downward, Esc closes it.
   */
  private buildFindBar(body: HTMLElement): void {
    const { find } = this.ctx.s;
    const bar = body.createDiv({ cls: "terminal-pane-find is-hidden" });
    const input = bar.createEl("input", {
      type: "text",
      cls: "terminal-pane-find-input",
      attr: { placeholder: find.placeholder, "aria-label": find.placeholder, spellcheck: "false" },
    });
    this.findCount = bar.createSpan({ cls: "terminal-pane-find-count", attr: { "aria-live": "polite" } });
    this.button(bar, "arrow-up", find.older, () => this.runFind(true));
    this.button(bar, "arrow-down", find.newer, () => this.runFind(false));
    this.button(bar, "x", find.close, () => this.closeFind(true));
    this.registerDomEvent(input, "input", () => this.runFind(true, true));
    this.registerDomEvent(input, "keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.runFind(!event.shiftKey);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.closeFind(true);
      }
    });
    this.findEl = bar;
    this.findInput = input;
  }

  /** `fromBottom` starts again at the latest output, as when the search text changes. */
  private runFind(upward: boolean, fromBottom = false): void {
    const session = this.current;
    const text = this.findInput?.value ?? "";
    if (!session) return;
    if (fromBottom || text === "") session.endFind();
    if (text === "") return void this.findCount?.setText("");
    session.find(text, upward, searchColorsFor(this.contentEl));
  }

  private showFindCount(index: number, count: number): void {
    const { find } = this.ctx.s;
    const input = this.findInput?.value ?? "";
    this.findCount?.setText(input === "" ? "" : count === 0 ? find.none : find.count(index, count));
    this.findEl?.toggleClass("has-no-results", input !== "" && count === 0);
  }

  private closeFind(focusTerminal: boolean): void {
    if (!this.findEl || this.findEl.hasClass("is-hidden")) return;
    this.findEl.addClass("is-hidden");
    this.current?.endFind();
    if (focusTerminal) this.current?.focus();
  }

  /**
   * Obsidian's status bar floats over the bottom right of the window, on top of whatever pane is
   * there. Keeps the terminal's last rows out from under it.
   */
  private updateLayout(): void {
    if (!this.body) return;
    const win = this.body.ownerDocument.defaultView as (Window & typeof globalThis) | null;
    if (!win) return;
    if (this.layoutWindow !== win) {
      this.observer?.disconnect();
      this.layoutWindow = win;
      this.statusBar = null;
      this.observer = new win.ResizeObserver(() => {
        this.reserveStatusBar();
        this.current?.scheduleFit();
      });
      this.observer.observe(this.body);
    }
    this.renderSwitcher();
    this.reserveStatusBar();
    this.taskbarBadge.update(this.contentEl);
    for (const session of this.sessions) session.matchPane();
    this.current?.scheduleFit();
  }

  private reserveStatusBar(): void {
    const body = this.body;
    if (!body) return;
    // A popout has its own viewport. The main window's bar coordinates are unrelated to it.
    const bar = body.ownerDocument.querySelector<HTMLElement>(".status-bar");
    if (bar !== this.statusBar) {
      if (this.statusBar) this.observer?.unobserve(this.statusBar);
      if (bar) this.observer?.observe(bar);
      this.statusBar = bar;
    }
    let overlap = 0;
    // Judged by its box, since a fixed element has no offsetParent even when shown.
    const rect = bar?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const pane = body.getBoundingClientRect();
      if (rect.left < pane.right && rect.right > pane.left && rect.top < pane.bottom && rect.bottom > pane.top) {
        overlap = Math.min(Math.ceil(pane.bottom - rect.top), pane.height);
      }
    }
    const reserve = `${overlap}px`;
    if (body.style.getPropertyValue("--terminal-pane-reserve") !== reserve) {
      body.setCssProps({ "--terminal-pane-reserve": reserve });
      this.current?.scheduleFit();
    }
  }

  // Tab row

  private renderTabs(): void {
    refreshHeader(this.leaf);
    this.renderSwitcher();
    // Obsidian's own tab for this pane carries the mark too: the pane's tab row is out of sight
    // while another note's tab is open or the sidebar shows another view.
    const marked = this.sessions.some((s) => s.attention);
    tabHeaderEl(this.leaf)?.toggleClass("terminal-pane-attention", marked);
    // A mark withdrawn by its program also stops the taskbar flash, unless another pane still has one.
    if (!marked) stopFlashing(this);
  }

  /** Asks for a name for the tab; an empty one goes back to the program's title or the profile. */
  private async rename(session: TerminalSession): Promise<void> {
    const t = this.ctx.s.tabs;
    const name = await askText(this.app, { title: t.renameTitle, value: session.customName ?? session.title, placeholder: session.profileTitle, confirm: t.renameConfirm, cancel: t.renameCancel });
    if (name === null) return;
    session.customName = name.trim() || null;
    this.renderTabs();
    this.app.workspace.requestSaveLayout();
    session.focus();
  }

  /**
   * Obsidian's menu for the pane (its tab's right-click menu and the title bar's ⋮) gets what the
   * pane's own row offers, so nothing is lost when that row is hidden.
   */
  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    const { s, settings } = this.ctx;
    this.addTerminalList(menu);
    const { names, note, waiting } = this.ctx.assistants();
    if (names.length > 0) {
      const lines = [s.assistants.connected(names.join(", "))];
      if (waiting > 0) lines.push(s.assistants.waitingShort(waiting));
      if (note) lines.push(s.assistants.sharing(note));
      for (const line of lines) {
        menu.addItem((item) => item.setSection("terminal-pane-assistants").setTitle(line).setIcon("plug-zap").setIsLabel(true));
      }
    }
    const session = this.current;
    if (session) {
      menu.addItem(item => item.setSection("terminal-pane").setTitle(s.tabs.rename).setIcon("pencil")
        .onClick(() => void this.rename(session)));
      menu.addItem(item => item.setSection("terminal-pane").setTitle(s.tabs.restart).setIcon("rotate-ccw")
        .onClick(() => session.restart()));
    }
    menu.addItem((item) => item.setSection("terminal-pane").setTitle(s.tabs.newTerminal).setIcon("plus")
      .onClick(() => this.add(settings.defaultProfile)));
    if (settings.profiles.length > 1) {
      for (const profile of settings.profiles) {
        const name = profile.name || profile.command || profile.id;
        menu.addItem((item) => item.setSection("terminal-pane").setTitle(s.tabs.newWithProfile(name)).setIcon("square-terminal")
          .onClick(() => this.add(profile.id)));
      }
    }
    if (this.changes.size > 0) {
      menu.addItem((item) => item.setSection("terminal-pane").setTitle(s.review.reviewAll).setIcon("files")
        .onClick(() => this.ctx.reviewAllChanges()));
    }
  }

  /**
   * The other terminals in this tab group, to switch to or close. In a sidebar the tabs are bare
   * icons, so two terminals there look the same and have no x of their own.
   */
  private addTerminalList(menu: Menu, always = false): void {
    const siblings = this.siblings();
    if (siblings.length < 2 && !always) return;
    siblings.forEach((leaf, i) => {
      menu.addItem((item) => {
        item.setSection("terminal-pane-list").setTitle(`${i + 1}. ${this.nameOf(leaf)}`).setIcon("square-terminal")
          .setChecked(leaf === this.leaf).onClick(() => void this.app.workspace.revealLeaf(leaf));
        // Each row closes its own terminal, as the x on a tab does; the menu stays open for more.
        const row = menuItemEl(item);
        if (!row) return;
        const close = row.createDiv({ cls: "clickable-icon terminal-pane-menu-close", attr: { "aria-label": this.ctx.s.tabs.close } });
        setIcon(close, "x");
        close.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          row.remove();
          leaf.detach();
        });
      });
    });
  }

  /**
   * A terminal tab's name. A tab Obsidian has not shown since it started is not built yet and
   * answers with its type, so its saved name or profile stands in.
   */
  private nameOf(leaf: WorkspaceLeaf): string {
    if (leaf.view instanceof TerminalView) return leaf.getDisplayText();
    const saved = readState(leaf.getViewState().state);
    const profile = this.ctx.settings.profiles.find((p) => p.id === saved?.sessions[0]);
    return saved?.names?.[0] || profile?.name || profile?.command || this.ctx.s.untitled;
  }

  private button(parent: HTMLElement, icon: string, label: string, onClick: (event: MouseEvent) => void): HTMLElement {
    const el = parent.createDiv({
      cls: "clickable-icon terminal-pane-action",
      attr: { role: "button", tabindex: "0", "aria-label": label },
    });
    setIcon(el, icon);
    setTooltip(el, label);
    this.registerDomEvent(el, "click", onClick);
    this.registerDomEvent(el, "keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        el.click();
      }
    });
    return el;
  }
}
