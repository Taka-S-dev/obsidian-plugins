import { type App, type Editor, getLanguage, MarkdownRenderChild, Notice, parseFrontMatterAliases, Plugin, PluginSettingTab, setIcon, Setting, TFile } from "obsidian";
import { clipboard, shell } from "electron";
import { confirmRiskyOpen } from "./confirm.ts";
import { stringsFor, type Strings } from "./i18n.ts";
import { buildLinks } from "./links.ts";
import { copyButtons, fileLinkTarget, showSpinner, spinners } from "./live-preview.ts";
import { LinkFinder } from "./link-finder.ts";
import { extractLinks, linkKey, type FoundLink, type LinkedNote } from "./note-links.ts";
import { noteFilter } from "./note-filter.ts";
import { openPath, showInFolder } from "./open-path.ts";
import { filePath, frontmatterEnd, InputError, insertion, parseEntries } from "./paths.ts";
import { parseTrustedFolders } from "./safety.ts";
import { loadUses, recordUse, type LinkUses } from "./usage.ts";

/**
 * The file:// target of a property link (Properties panel or Bases), or null.
 * Obsidian renders these as a div carrying the URL in data-href rather than as an <a>.
 */
function propertyLinkTarget(target: HTMLElement): string | null {
  const link = target.closest(".metadata-link-inner.external-link");
  const href = link?.getAttribute("data-href");
  return href ? filePath(href) : null;
}

/**
 * Spinner on a clicked link until the returned function runs. Live Preview links get an editor
 * widget instead of a class, since the editor reverts class changes on the links it renders.
 */
function spinnerOn(el: HTMLElement): () => void {
  const stop = showSpinner(el);
  if (stop) return stop;
  el.addClass("path-links-opening");
  return () => el.removeClass("path-links-opening");
}

/** Message for a caught error in the user's language. */
function describe(error: unknown, s: Strings): string {
  if (error instanceof InputError) return s.inputErrors[error.code];
  return error instanceof Error ? error.message : String(error);
}

class PathLinksBlock extends MarkdownRenderChild {
  constructor(
    container: HTMLElement,
    private source: string,
    private s: Strings,
    private open: (path: string, button: HTMLElement) => Promise<void>,
  ) {
    super(container);
  }

  onload(): void {
    const { s } = this;
    this.containerEl.empty();
    this.containerEl.addClass("path-links-container");
    let paths: { path: string; label: string }[];
    try { paths = parseEntries(this.source); }
    catch (error) {
      this.containerEl.createEl("div", { text: describe(error, s), cls: "path-links-error" });
      this.containerEl.createEl("pre", { text: this.source });
      return;
    }
    for (const { path, label } of paths) {
      const row = this.containerEl.createDiv({ cls: "path-links-row" });
      const icon = row.createSpan({ cls: "path-links-icon" });
      setIcon(icon, "folder-open");
      icon.setAttribute("aria-hidden", "true");
      // Buttons avoid Markdown/URL normalization entirely; pass the raw path to Windows.
      const open = row.createEl("button", { text: label, cls: "path-links-open" });
      open.type = "button";
      open.title = s.openTitle(path);
      this.registerDomEvent(open, "click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        open.disabled = true;
        try { await this.open(path, open); }
        finally { open.disabled = false; }
      });
      const copy = row.createEl("button", { text: s.copy, cls: "path-links-copy" });
      copy.type = "button";
      copy.title = s.copyTitle;
      copy.setAttribute("aria-label", s.copyPathLabel(path));
      copy.setAttribute("aria-live", "polite");
      let timer: ReturnType<typeof setTimeout> | undefined;
      this.register(() => { if (timer) clearTimeout(timer); });
      this.registerDomEvent(copy, "click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          clipboard.writeText(path);
          copy.textContent = s.copied;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => { copy.textContent = s.copy; }, 1400);
        } catch (error) { new Notice(s.copyFailed(String(error))); }
      });
    }
  }
}

/** Text with the parts between backquotes shown as code. */
function withCode(text: string): DocumentFragment {
  return createFragment((f) => text.split("`").forEach((part, i) => (i % 2 ? f.createEl("code", { text: part }) : f.appendText(part))));
}

/** The notes the finder leaves out, and the trusted folders with the lines that cannot be used. */
class PathLinksSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: PathLinksPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    const t = this.plugin.s.settings;
    containerEl.empty();
    let count: HTMLElement | undefined;
    const showCount = (text: string) => {
      const searched = noteFilter(text);
      const files = this.app.vault.getMarkdownFiles();
      count?.setText(t.finderCount(files.filter((f) => searched(f.path)).length, files.length));
    };
    const finder = new Setting(containerEl)
      .setName(t.finderName)
      .setDesc(withCode(t.finderDesc))
      .addTextArea((area) => {
        area.setPlaceholder("Daily/").setValue(this.plugin.finderIgnore).onChange((text) => {
          showCount(text);
          void this.plugin.setFinderIgnore(text);
        });
        area.inputEl.rows = 4;
        area.inputEl.addClass("path-links-finder-ignore");
      });
    count = finder.descEl.createDiv({ cls: "path-links-finder-count" });
    showCount(this.plugin.finderIgnore);
    let warning: HTMLElement | undefined;
    const showRejected = (text: string) => {
      const { rejected } = parseTrustedFolders(text);
      warning?.remove();
      warning = undefined;
      if (rejected.length > 0) warning = containerEl.createDiv({ cls: "mod-warning", text: t.rejected(rejected.join(", ")) });
    };
    new Setting(containerEl)
      .setName(t.trustedName)
      .setDesc(t.trustedDesc)
      .addTextArea((area) => {
        area.setPlaceholder("C:\\tools").setValue(this.plugin.trustedText).onChange((text) => {
          showRejected(text);
          void this.plugin.setTrustedText(text);
        });
        area.inputEl.rows = 4;
        area.inputEl.addClass("path-links-trusted");
      });
    showRejected(this.plugin.trustedText);
  }
}

export default class PathLinksPlugin extends Plugin {
  s: Strings = stringsFor("en");
  /** The trusted folders as typed in the settings, one per line. */
  trustedText = "";
  private trusted: string[] = [];
  /** The notes the finder leaves out, as lines of a .gitignore file. */
  finderIgnore = "";
  private opening = new Set<string>();
  /** When each link was opened from the finder (see linkKey), to list those in daily use first. */
  private uses: LinkUses = {};

  async onload(): Promise<void> {
    const s = (this.s = stringsFor(getLanguage()));
    await this.loadSettings();
    this.addSettingTab(new PathLinksSettingTab(this.app, this));
    const copyPath = (path: string) => this.copyPath(path);

    this.registerMarkdownCodeBlockProcessor("path-links", (source, el, ctx) => {
      ctx.addChild(new PathLinksBlock(el, source, s, (path, button) => this.openAndReport(path, button)));
    });
    this.registerMarkdownPostProcessor((el, ctx) => {
      for (const link of Array.from(el.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
        const path = filePath(link.getAttribute("href") ?? "");
        if (!path || link.closest(".path-links-inline")) continue;
        const wrapper = document.createElement("span");
        wrapper.className = "path-links-inline";
        link.replaceWith(wrapper);
        wrapper.appendChild(link);
        const child = new MarkdownRenderChild(wrapper);
        ctx.addChild(child);
        child.registerDomEvent(link, "click", event => {
          event.preventDefault();
          event.stopPropagation();
          void this.openAndReport(path, link);
        });
        const label = s.copyPathLabel(path);
        const copy = wrapper.createEl("button", { cls: "path-links-inline-copy", attr: { title: label, "aria-label": label } });
        setIcon(copy, "copy");
        child.registerDomEvent(copy, "click", event => {
          event.preventDefault();
          event.stopPropagation();
          copyPath(path);
        });
      }
    });

    // Live Preview: same copy button and foreground Explorer as in Reading view.
    this.registerEditorExtension([copyButtons(copyPath, s.copyPathLabel), spinners]);
    // Capture phase, so Obsidian's own link handling (which opens folders behind the window and
    // skips the executable check) never runs. Covers Live Preview links and property links,
    // which Obsidian renders the same way in the Properties panel and in Bases.
    const interceptLinkClick = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof HTMLElement)) return;
      const path = fileLinkTarget(event.target) ?? propertyLinkTarget(event.target);
      if (path === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "click") return;
      const link = event.target.closest<HTMLElement>(".cm-link, .metadata-link-inner") ?? undefined;
      void this.openAndReport(path, link);
    };
    this.registerDomEvent(document, "mousedown", interceptLinkClick, { capture: true });
    this.registerDomEvent(document, "click", interceptLinkClick, { capture: true });

    // Right-click menu on any external link: body, Properties panel and Bases alike.
    this.registerEvent(
      this.app.workspace.on("url-menu", (menu, url) => {
        const path = filePath(url);
        if (path === null) return;
        menu.addItem((item) => item.setTitle(s.menuCopyPath).setIcon("copy").onClick(() => copyPath(path)));
      }),
    );

    this.addCommand({
      id: "find-link",
      name: s.finderCommand,
      callback: () => void this.openFinder(),
    });
    // obsidian://path-links-find opens the finder from outside Obsidian, such as a system-wide shortcut.
    this.registerObsidianProtocolHandler("path-links-find", () => void this.openFinder());

    this.addCommand({
      id: "paste-path-links",
      name: s.pasteCommand,
      // editorCallback keeps the command limited to notes being edited. The paste itself waits
      // a tick: run from the command palette, the command fires before the palette has closed
      // and handed the editor back, and on some systems the selection read then is not the one
      // on screen yet, so the links landed elsewhere in the note.
      editorCallback: () => {
        window.setTimeout(() => {
          const editor = this.app.workspace.activeEditor?.editor;
          if (editor) this.pasteLinks(editor);
        }, 0);
      }
    });
  }

  /** Reads every note for its links and opens the finder over them. */
  private async openFinder(): Promise<void> {
    const searched = noteFilter(this.finderIgnore);
    const files = this.app.vault.getMarkdownFiles().filter((f) => searched(f.path)).sort((a, b) => b.stat.mtime - a.stat.mtime);
    // Read together: one after another, the first search after a start took over a second with a few hundred notes.
    // A note that cannot be read is left out rather than keeping the finder from opening.
    const texts = await Promise.all(files.map((f) => this.app.vault.cachedRead(f).catch(() => "")));
    const notes: LinkedNote[] = [];
    for (const [i, file] of files.entries()) {
      const text = texts[i];
      if (!/file:|https?:/i.test(text)) continue;
      const links = extractLinks(text);
      const aliases = parseFrontMatterAliases(this.app.metadataCache.getFileCache(file)?.frontmatter) ?? [];
      if (links.length > 0) notes.push({ path: file.path, name: file.basename, aliases, links });
    }
    new LinkFinder(this.app, this.s, notes, this.uses, {
      open: (row) => void this.openFound(row),
      copy: (row) => this.copyFound(row),
      reveal: (row) => void this.reveal(row),
      showInFolder: (row) => void this.showFoundInFolder(row),
      openNote: (note) => void this.openNote(note.path),
    }).open();
  }

  private async openFound({ link }: FoundLink): Promise<void> {
    this.uses = recordUse(this.uses, linkKey(link), Date.now());
    void this.save();
    // Only http and https links are found, so the browser is the one to open them.
    if (link.kind === "web") await shell.openExternal(link.target);
    else await this.openAndReport(link.target);
  }

  private async openNote(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) await this.app.workspace.getLeaf(false).openFile(file);
  }

  private async showFoundInFolder({ link }: FoundLink): Promise<void> {
    this.uses = recordUse(this.uses, linkKey(link), Date.now());
    void this.save();
    const error = await showInFolder(link.target).catch((e) => String(e));
    if (error) new Notice(this.s.openFailed(link.target, error), 8000);
  }

  private async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as { linkUses?: unknown; recentLinks?: unknown; trustedFolders?: unknown; finderIgnore?: unknown } | null;
    this.uses = loadUses(saved?.linkUses, saved?.recentLinks, Date.now());
    this.applyTrusted(Array.isArray(saved?.trustedFolders) ? saved.trustedFolders.filter((f): f is string => typeof f === "string").join("\n") : "");
    this.finderIgnore = typeof saved?.finderIgnore === "string" ? saved.finderIgnore : "";
  }

  /** data.json changed outside Obsidian (by hand, by sync): use it, so the next save does not undo it. */
  async onExternalSettingsChange(): Promise<void> {
    await this.loadSettings();
  }

  private applyTrusted(text: string): void {
    this.trustedText = text;
    this.trusted = parseTrustedFolders(text).folders;
  }

  async setFinderIgnore(text: string): Promise<void> {
    this.finderIgnore = text;
    await this.save();
  }

  async setTrustedText(text: string): Promise<void> {
    this.applyTrusted(text);
    await this.save();
  }

  private save(): Promise<void> {
    // Lines are kept as typed, including unusable ones, so the settings show them again.
    const trustedFolders = this.trustedText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
    return this.saveData({ linkUses: this.uses, trustedFolders, finderIgnore: this.finderIgnore });
  }

  private copyFound({ link }: FoundLink): void {
    if (link.kind === "file") return this.copyPath(link.target);
    try { clipboard.writeText(link.target); new Notice(this.s.urlCopied, 1400); }
    catch (error) { new Notice(this.s.copyFailed(String(error))); }
  }

  private async reveal({ note, link }: FoundLink): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(note.path);
    if (file instanceof TFile) await this.app.workspace.getLeaf(false).openFile(file, { eState: { line: link.line } });
  }

  private pasteLinks(editor: Editor): void {
    const { s } = this;
    try {
      // A freshly opened note keeps its cursor at the very top, hidden behind the Properties
      // panel in Live Preview. Writing there would break the frontmatter, so put the links
      // on their own line right below it instead.
      const end = frontmatterEnd(editor.lineCount(), (line) => editor.getLine(line));
      if (end >= 0 && editor.getCursor("from").line <= end) {
        const { text } = buildLinks(clipboard.readText());
        const line = end + 1;
        if (line < editor.lineCount()) editor.replaceRange(insertion(text, "", editor.getLine(line)), { line, ch: 0 });
        else editor.replaceRange(`\n${text}`, { line: end, ch: editor.getLine(end).length });
        const added = text.split("\n");
        editor.setCursor({ line: line + added.length - 1, ch: added[added.length - 1].length });
        new Notice(s.pastedBelowProperties);
        return;
      }
      const { text, multiline } = buildLinks(clipboard.readText(), editor.getSelection());
      if (!multiline) {
        editor.replaceSelection(text);
        return;
      }
      const from = editor.getCursor("from");
      const to = editor.getCursor("to");
      const before = editor.getLine(from.line).slice(0, from.ch);
      const after = editor.getLine(to.line).slice(to.ch);
      editor.replaceSelection(insertion(text, before, after));
    } catch (error) { new Notice(describe(error, s)); }
  }

  /**
   * Every open goes through here, so files Windows would execute ask first unless they are
   * inside a trusted folder.
   * Repeat clicks on a path that is still opening are ignored, and the clicked element
   * shows a spinner meanwhile; an unreachable share can take many seconds to answer.
   * Cancelling the confirmation or failing to open releases the link at once.
   */
  private async openAndReport(path: string, el?: HTMLElement): Promise<void> {
    if (this.opening.has(path)) return;
    this.opening.add(path);
    const stopSpinner = el ? spinnerOn(el) : () => {};
    let notice: Notice | undefined;
    const slow = window.setTimeout(() => { notice = new Notice(this.s.opening(path), 0); }, 1500);
    let launched = false;
    try {
      const error = await openPath(path, (p) => confirmRiskyOpen(this.app, p, this.s), this.trusted);
      if (error) new Notice(this.s.openFailed(path, error), 8000);
      launched = error === "";
    } catch (error) { new Notice(this.s.openFailed(path, String(error)), 8000); }
    finally {
      window.clearTimeout(slow);
      notice?.hide();
      // Explorer shows its window a moment after it starts. Until then keep the spinner and
      // ignore clicks, or the spinner flashes unseen and a click in that gap opens a second window.
      const settle = () => { stopSpinner(); this.opening.delete(path); };
      if (launched) window.setTimeout(settle, 1000);
      else settle();
    }
  }

  private copyPath(path: string): void {
    try { clipboard.writeText(path); new Notice(this.s.pathCopied, 1400); }
    catch (error) { new Notice(this.s.copyFailed(String(error))); }
  }
}
