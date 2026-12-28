import { FuzzySuggestModal, ItemView, Keymap, setIcon, TFile, type App, type HoverPopover, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type { Strings } from "./i18n.ts";
import { SidePane, targetFor } from "./open.ts";
import { zoomOnCtrlWheel } from "./font-zoom.ts";
import { aliasesOf, compare, fieldStats, isBlank, kindOfPath, type Field, type NoteKind } from "./kinds.ts";

export const OVERVIEW_TYPE = "note-kind-manager-overview";
/** How long after the last change to notes the overview is drawn again. */
const REDRAW_DELAY_MS = 800;

/** What the overview needs from the plugin. */
export interface OverviewHost {
  readonly s: Strings;
  kinds(): NoteKind[];
  kindOf(file: TFile): NoteKind | null;
  notesOfKind(kind: NoteKind): TFile[];
  readDefinition(kind: NoteKind): Promise<Field[] | null>;
  openForm(file: TFile, explain: boolean): Promise<void>;
  /** Opens the list of properties to add to the kind's notes: one property, or all that are missing. */
  addMissing(kind: NoteKind, key?: string): Promise<void>;
  /** Kind values notes hold that no set-up kind gives, with those notes. */
  unregistered(): { value: string; files: TFile[] }[];
  /** Adds a kind for a value to the settings and opens them to finish it. */
  registerKind(value: string): Promise<void>;
  /** Bases that filter on the kind. */
  basesOf(kind: NoteKind): Promise<TFile[]>;
  /** Makes a base for the kind and opens it. */
  createBase(kind: NoteKind): Promise<void>;
}

/** A searchable list of notes; picking one opens it, and with `fill`, its form too. */
class NoteList extends FuzzySuggestModal<TFile> {
  constructor(app: App, title: string, private readonly files: TFile[], private readonly onPick: (file: TFile) => void) {
    super(app);
    this.setPlaceholder(title);
  }
  getItems(): TFile[] {
    return this.files;
  }
  getItemText(file: TFile): string {
    return file.path;
  }
  onChooseItem(file: TFile): void {
    this.onPick(file);
  }
}

/**
 * The state of each kind of note: how many notes it has, how full each property is, what the
 * template has that notes lack and the other way round, and notes in its folder that say they are
 * of another kind. Drawn again when notes or templates change, while it is open.
 */
export class OverviewView extends ItemView {
  /** Where a note preview opened from a link in the overview attaches. */
  hoverPopover: HoverPopover | null = null;
  private timer: number | null = null;
  /** Kinds (by template) whose note list is folded, and the text each list is searched with. */
  private folded = new Set<string>();
  private searches = new Map<string, string>();
  /** The template of the kind shown on the right; kept in the view's state across restarts. */
  private selected = "";
  private readonly sidePane = new SidePane(this.app);

  constructor(leaf: WorkspaceLeaf, private readonly host: OverviewHost) {
    super(leaf);
  }

  getViewType(): string {
    return OVERVIEW_TYPE;
  }

  getDisplayText(): string {
    return this.host.s.overview.title;
  }

  getIcon(): string {
    return "list-checks";
  }

  getState(): Record<string, unknown> {
    return { ...super.getState(), selected: this.selected };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const sel = (state as { selected?: unknown } | null)?.selected;
    if (typeof sel === "string") this.selected = sel;
    await super.setState(state, result);
    this.redrawSoon();
  }

  async onOpen(): Promise<void> {
    zoomOnCtrlWheel(this.app, (cb) => this.registerDomEvent(this.contentEl, "wheel", cb, { passive: true }));
    this.registerEvent(this.app.metadataCache.on("changed", () => this.redrawSoon()));
    this.registerEvent(this.app.vault.on("delete", () => this.redrawSoon()));
    this.registerEvent(this.app.vault.on("rename", () => this.redrawSoon()));
    this.registerEvent(this.app.vault.on("modify", (f) => this.host.kinds().some((k) => k.template === f.path) && this.redrawSoon()));
    await this.draw();
  }

  async onClose(): Promise<void> {
    if (this.timer !== null) window.clearTimeout(this.timer);
  }

  redrawSoon(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.draw();
    }, REDRAW_DELAY_MS);
  }

  /**
   * Opens a note outside the overview, so it stays where it is: a new tab, or with the modifier
   * keys of a click, the side pane or a new window.
   */
  private openNote(file: TFile, fill: boolean, evt?: MouseEvent): void {
    const target = targetFor(evt ? Keymap.isModEvent(evt) : false);
    const opened = target === "side" ? this.sidePane.open(file, this.leaf) : this.app.workspace.getLeaf(target).openFile(file);
    void opened.then(() => {
      if (fill) void this.host.openForm(file, true);
    });
  }

  private list(title: string, files: TFile[], fill: boolean): void {
    if (files.length === 1) return this.openNote(files[0], fill);
    new NoteList(this.app, title, files, (f) => this.openNote(f, fill)).open();
  }

  /**
   * An empty note in a kind's folder, named as Obsidian names a new note. What the vault does with
   * new notes there (a template, say) then fills it in, and the form follows once it has properties.
   */
  private async newNote(folder: string): Promise<void> {
    const base = this.host.s.overview.untitled;
    let path = `${folder}/${base}.md`;
    for (let i = 1; this.app.vault.getAbstractFileByPath(path); i++) path = `${folder}/${base} ${i}.md`;
    const file = await this.app.vault.create(path, "");
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  /**
   * The kind's notes, newest first: each with how many of its properties are still empty or
   * missing (which ones, on hover), and a button that opens it with its form.
   */
  private drawNotes(parent: HTMLElement, kind: NoteKind, notes: TFile[], fms: Record<string, unknown>[], fields: Field[]): void {
    const s = this.host.s.overview;
    const details = parent.createEl("details", { cls: "note-kind-manager-notes" });
    details.open = !this.folded.has(kind.template);
    details.addEventListener("toggle", () => (details.open ? this.folded.delete(kind.template) : this.folded.add(kind.template)));
    details.createEl("summary", { text: s.notes(notes.length) });

    const search = details.createEl("input", { cls: "note-kind-manager-search", attr: { type: "search", placeholder: s.search } });
    search.value = this.searches.get(kind.template) ?? "";
    const table = details.createEl("table", { cls: "note-kind-manager-stats note-kind-manager-note-table" });
    const hr = table.createEl("tr");
    for (const h of [s.note, s.unfilled, s.modified, ""]) hr.createEl("th", { text: h });

    const editable = fields.filter((f) => !f.computed);
    const rows = notes
      .map((file, i) => ({ file, aliases: aliasesOf(fms[i]), blank: editable.filter((f) => isBlank(fms[i][f.key])).map((f) => f.key) }))
      .sort((a, b) => b.file.stat.mtime - a.file.stat.mtime)
      .map(({ file, aliases, blank }) => {
        const tr = table.createEl("tr");
        const link = tr.createEl("td").createEl("a", { cls: "internal-link", text: file.basename, attr: { href: file.path } });
        link.addEventListener("click", (evt) => {
          evt.preventDefault();
          this.openNote(file, false, evt);
        });
        // Page preview shows the note, with Ctrl held unless its settings say otherwise.
        link.addEventListener("mouseover", (evt) => {
          this.app.workspace.trigger("hover-link", { event: evt, source: OVERVIEW_TYPE, hoverParent: this, targetEl: link, linktext: file.path, sourcePath: "" });
        });
        const left = tr.createEl("td");
        if (blank.length) left.createSpan({ cls: "note-kind-manager-unfilled", text: String(blank.length), attr: { "aria-label": blank.join(", ") } });
        else left.createSpan({ cls: "note-kind-manager-muted", text: "✓" });
        tr.createEl("td", { cls: "note-kind-manager-muted", text: window.moment(file.stat.mtime).format("YYYY-MM-DD HH:mm") });
        const op = tr.createEl("td").createDiv({ cls: "note-kind-manager-ops" });
        const b = op.createEl("button", { cls: "note-kind-manager-small clickable-icon", attr: { "aria-label": this.host.s.command } });
        setIcon(b, "pencil");
        b.addEventListener("click", (evt) => this.openNote(file, true, evt));
        // One name per line, so a search never matches across the end of one and the start of the next.
        return { tr, name: [file.basename, ...aliases].join("\n").toLowerCase() };
      });

    const apply = () => {
      const q = search.value.trim().toLowerCase();
      this.searches.set(kind.template, search.value);
      for (const r of rows) r.tr.toggleClass("is-hidden", q !== "" && !r.name.includes(q));
    };
    search.addEventListener("input", apply);
    apply();
  }

  /**
   * The kinds on the left, each with its count of notes and of notes with properties still empty;
   * the selected kind's details on the right. Narrow, the list goes above as a row.
   */
  async draw(): Promise<void> {
    const s = this.host.s.overview;
    const root = this.contentEl;
    root.empty();
    root.addClass("note-kind-manager-overview");
    const kinds = this.host.kinds().filter((k) => k.template);
    const unregistered = this.host.unregistered();
    if (!kinds.length && !unregistered.length) {
      root.createEl("p", { cls: "note-kind-manager-muted", text: s.noKinds });
      return;
    }
    if (kinds.length && !kinds.some((k) => k.template === this.selected)) this.selected = kinds[0].template;

    const layout = root.createDiv({ cls: "note-kind-manager-layout" });
    const nav = layout.createDiv({ cls: "note-kind-manager-nav" });
    const detail = layout.createDiv({ cls: "note-kind-manager-detail" });
    for (const kind of kinds) {
      const fields = (await this.host.readDefinition(kind)) ?? [];
      const editable = fields.filter((f) => !f.computed);
      const notes = this.host.notesOfKind(kind);
      const incomplete = notes.filter((n) => {
        const fm = this.app.metadataCache.getFileCache(n)?.frontmatter ?? {};
        return editable.some((f) => isBlank(fm[f.key]));
      }).length;
      const item = nav.createDiv({ cls: "note-kind-manager-nav-item", attr: { role: "button", tabindex: "0" } });
      item.toggleClass("is-active", kind.template === this.selected);
      item.createSpan({ cls: "note-kind-manager-nav-name", text: kind.name || kind.folder });
      item.createSpan({ cls: "note-kind-manager-muted", text: String(notes.length) });
      if (incomplete) item.createSpan({ cls: "note-kind-manager-unfilled", text: String(incomplete), attr: { "aria-label": s.incomplete(incomplete) } });
      const pick = () => {
        this.selected = kind.template;
        this.app.workspace.requestSaveLayout();
        void this.draw();
      };
      item.addEventListener("click", pick);
      item.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter" || evt.key === " ") {
          evt.preventDefault();
          pick();
        }
      });
    }
    this.drawUnregistered(nav, unregistered);
    const kind = kinds.find((k) => k.template === this.selected);
    if (kind) await this.drawKind(detail.createDiv({ cls: "note-kind-manager-kind-card" }), kind);
    else detail.createEl("p", { cls: "note-kind-manager-muted", text: s.noKinds });
  }

  /**
   * Kind values found in notes but not set up as a kind, below the kinds: a kind still to set up,
   * or a misspelling. Each shows its notes, and can be set up from here.
   */
  private drawUnregistered(nav: HTMLElement, unregistered: { value: string; files: TFile[] }[]): void {
    if (!unregistered.length) return;
    const s = this.host.s.overview;
    const box = nav.createDiv({ cls: "note-kind-manager-unregistered" });
    box.createDiv({ cls: "note-kind-manager-nav-heading", text: s.unregistered });
    for (const u of unregistered) {
      const item = box.createDiv({ cls: "note-kind-manager-nav-item note-kind-manager-nav-unregistered" });
      const name = item.createSpan({ cls: "note-kind-manager-nav-name", text: u.value, attr: { role: "button", tabindex: "0", "aria-label": s.showNotes } });
      name.addEventListener("click", () => this.list(s.unregisteredTitle(u.value), u.files, false));
      item.createSpan({ cls: "note-kind-manager-muted", text: String(u.files.length) });
      const add = item.createEl("button", { cls: "note-kind-manager-small", text: s.register });
      add.addEventListener("click", () => void this.host.registerKind(u.value));
    }
  }

  private async drawKind(card: HTMLElement, kind: NoteKind): Promise<void> {
    const s = this.host.s.overview;
    const name = kind.name || kind.folder;
    const fields = await this.host.readDefinition(kind);
    const notes = this.host.notesOfKind(kind);
    const fms = notes.map((n) => this.app.metadataCache.getFileCache(n)?.frontmatter ?? {});

    const head = card.createDiv({ cls: "note-kind-manager-kind-head" });
    head.createEl("h3", { text: name });
    head.createSpan({ cls: "note-kind-manager-muted", text: s.count(notes.length) });
    const actions = head.createDiv({ cls: "note-kind-manager-actions" });
    const button = (label: string, icon: string, onClick: () => void, el: HTMLElement = actions) => {
      const b = el.createEl("button", { cls: "note-kind-manager-small" });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.addEventListener("click", onClick);
      return b;
    };
    button(s.openTemplate, "file-text", () => {
      const t = this.app.vault.getAbstractFileByPath(kind.template);
      if (t instanceof TFile) void this.app.workspace.getLeaf("tab").openFile(t);
    });
    if (kind.folder) {
      button(s.newNote, "file-plus", () => void this.newNote(kind.folder));
    }

    if (!fields) {
      card.createEl("p", { cls: "note-kind-manager-warning", text: this.host.s.noTemplate(kind.template) });
      return;
    }

    const stats = fieldStats(fields, fms);
    const { missing } = compare(fields, fms);
    if (missing.length > 1) button(s.addAll, "list-plus", () => void this.host.addMissing(kind));
    const table = card.createEl("table", { cls: "note-kind-manager-stats" });
    const hr = table.createEl("tr");
    for (const h of [s.field, s.filled, s.lacking, ""]) hr.createEl("th", { text: h });
    for (const st of stats) {
      const tr = table.createEl("tr");
      tr.createEl("td", { text: st.key });
      const total = notes.length || 1;
      // Flex boxes go inside the cells: a cell that is itself a flex box stops being a table cell.
      const cell = tr.createEl("td").createDiv({ cls: "note-kind-manager-fill" });
      const bar = cell.createDiv({ cls: "note-kind-manager-bar" });
      bar.createDiv({ cls: "note-kind-manager-bar-fill", attr: { style: `width: ${Math.round((st.filled / total) * 100)}%` } });
      cell.createSpan({ cls: "note-kind-manager-muted", text: `${st.filled}/${notes.length}` });
      tr.createEl("td", { text: st.missing ? s.missingCount(st.missing) : "" });
      const ops = tr.createEl("td").createDiv({ cls: "note-kind-manager-ops" });
      if (st.computed) {
        ops.createSpan({ cls: "note-kind-manager-muted", text: s.computed });
        continue;
      }
      const blankNotes = notes.filter((n, i) => isBlank(fms[i][st.key]));
      if (blankNotes.length) button(s.showBlank(blankNotes.length), "search", () => this.list(s.blankTitle(st.key), blankNotes, true), ops);
      if (missing.some((m) => m.key === st.key)) button(s.add, "plus", () => void this.host.addMissing(kind, st.key), ops);
    }

    const { extra } = compare(fields, fms);
    if (extra.length) {
      const p = card.createDiv({ cls: "note-kind-manager-extra" });
      p.createSpan({ text: s.extra });
      for (const e of extra) {
        const holders = notes.filter((_, i) => Object.prototype.hasOwnProperty.call(fms[i], e.key));
        const chip = p.createEl("button", { cls: "note-kind-manager-small", text: `${e.key} (${e.count})` });
        chip.addEventListener("click", () => this.list(s.extraTitle(e.key), holders, false));
      }
    }

    // Notes in the kind's folder that name another kind (or none set up here).
    if (kind.folder) {
      const strays = this.app.vault
        .getMarkdownFiles()
        .filter((f) => f.path !== kind.template && kindOfPath(f.path, [kind]) === kind && this.host.kindOf(f) !== kind);
      if (strays.length) {
        const p = card.createDiv({ cls: "note-kind-manager-extra" });
        p.createSpan({ text: s.strays(strays.length) });
        button(s.showNotes, "search", () => this.list(s.straysTitle, strays, false), p);
      }
    }

    // The kind's notes, under a line apart from the properties: first the bases that list them
    // (or a way to make one), then the notes themselves. Last, as the list can be long: what
    // needs attention stays in view above it.
    const section = card.createDiv({ cls: "note-kind-manager-notes-section" });
    const bases = await this.host.basesOf(kind);
    const baseRow = section.createDiv({ cls: "note-kind-manager-extra" });
    baseRow.createSpan({ text: s.bases });
    for (const b of bases) {
      const link = baseRow.createEl("button", { cls: "note-kind-manager-small" });
      setIcon(link.createSpan(), "layout-grid");
      link.createSpan({ text: b.basename });
      link.addEventListener("click", () => void this.app.workspace.getLeaf("tab").openFile(b));
    }
    if (!bases.length) {
      baseRow.createSpan({ cls: "note-kind-manager-muted", text: s.noBases });
      button(s.createBase, "plus", () => void this.host.createBase(kind), baseRow);
    }

    this.drawNotes(section, kind, notes, fms, fields);
  }
}
