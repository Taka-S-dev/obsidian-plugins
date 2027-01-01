import { type App, setIcon, SuggestModal } from "obsidian";
import type { Strings } from "./i18n.ts";
import { findLinks, linkKey, linkTitle, matchSpans, type FoundLink, type LinkedNote } from "./note-links.ts";
import { pathKind } from "./safety.ts";
import { mostUsed, type LinkUses } from "./usage.ts";

/**
 * One row per link: a link in frequent use, at the top with its note named under it, or a link
 * listed under its note. The first link of each note also carries the note's name above it, so
 * the arrow keys move only between links.
 */
type Row = { recent: boolean; firstRecent?: boolean; group?: LinkedNote } & FoundLink;

export interface FinderActions {
  open(found: FoundLink): void;
  copy(found: FoundLink): void;
  /** Opens the note at the link's line. */
  reveal(found: FoundLink): void;
  /** Opens the folder a file link is in, with the file picked. */
  showInFolder(found: FoundLink): void;
  openNote(note: LinkedNote): void;
}

const RECENT_SHOWN = 5;

const PATH_ICONS = { program: "app-window", file: "file", folder: "folder" } as const;

/**
 * Like the quick switcher, but for the links in notes: typing a note's name lists the note with
 * its links under it. Enter opens a link without opening the note; Alt+Enter, or a click on the
 * note's name, opens the note.
 * The links opened most often and most lately among those found come first.
 */
export class LinkFinder extends SuggestModal<Row> {
  /** The words typed, lowercased, to mark where they were found. */
  private words: string[] = [];

  constructor(
    app: App,
    private s: Strings,
    private notes: LinkedNote[],
    private uses: LinkUses,
    private actions: FinderActions,
  ) {
    super(app);
    this.setPlaceholder(s.finder.placeholder);
    this.emptyStateText = s.finder.empty;
    this.limit = 300;
    this.setInstructions([
      { command: "↑↓", purpose: s.finder.move },
      { command: "↵", purpose: s.finder.open },
      { command: "shift ↵", purpose: s.finder.copy },
      { command: "ctrl ↵", purpose: s.finder.folder },
      { command: "alt ↵", purpose: s.finder.reveal },
    ]);
    // The other keys act on the row picked, then close, as Enter does.
    const on = (mod: "Shift" | "Alt" | "Mod", act: (found: FoundLink) => void) =>
      this.scope.register([mod], "Enter", (e) => {
        const row = this.selected();
        if (!row || e.isComposing) return;
        e.preventDefault();
        this.close();
        act(row);
        return false;
      });
    on("Shift", (found) => this.actions.copy(found));
    on("Alt", (found) => this.actions.reveal(found));
    // A web link has no folder, so it opens as Enter would.
    on("Mod", (found) => (found.link.kind === "file" ? this.actions.showInFolder(found) : this.actions.open(found)));
    // Ctrl+J down and Ctrl+K up, as in Vim; Obsidian's list already takes Ctrl+N and Ctrl+P. Only
    // while the box is open: the link shortcut keeps Ctrl+K everywhere else. Keys are matched in
    // capitals.
    for (const [key, down] of [["J", true], ["K", false]] as const) {
      this.scope.register(["Ctrl"], key, (e) => {
        const chooser = this.list();
        if (down) chooser?.moveDown?.(e);
        else chooser?.moveUp?.(e);
        return false;
      });
    }
  }

  getSuggestions(query: string): Row[] {
    const rows: Row[] = [];
    this.words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = findLinks(this.notes, query);
    // The same link can be in several notes; the first found stands for it. A link found only
    // in its path is not lifted: typing "fol" means a link named folder, not one inside it.
    const byKey = new Map<string, FoundLink>();
    for (const f of found) if (!f.byPath && !byKey.has(linkKey(f.link))) byKey.set(linkKey(f.link), f);
    for (const key of mostUsed([...byKey.keys()], this.uses, Date.now()).slice(0, RECENT_SHOWN)) rows.push({ recent: true, firstRecent: rows.length === 0, ...byKey.get(key)! });
    // Each note's name once, with its first link.
    let last: LinkedNote | null = null;
    for (const f of found) {
      rows.push({ recent: false, group: f.note !== last ? f.note : undefined, ...f });
      last = f.note;
    }
    return rows;
  }

  renderSuggestion(row: Row, el: HTMLElement): void {
    el.addClass("path-links-finder-row");
    if (row.group) {
      // The note's name, drawn as a heading over its first link: part of that row, not a row of
      // its own, so the list never stops on it.
      el.addClass("path-links-finder-first");
      const group = el.createDiv({ cls: "path-links-finder-group" });
      // A click on the name opens the note; stopped here, it never reaches the link's row.
      const note = row.group;
      group.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        this.actions.openNote(note);
      });
      // Nor does hovering it pick the link below, which a click here would not open.
      for (const type of ["mousemove", "mouseover"]) group.addEventListener(type, (e) => e.stopPropagation());
      setIcon(group.createSpan({ cls: "path-links-finder-icon" }), "file-text");
      const text = group.createDiv({ cls: "path-links-finder-text" });
      const head = text.createDiv({ cls: "path-links-finder-title" });
      this.marked(head.createSpan(), row.group.name);
      // Its other names, which find it too.
      if (row.group.aliases.length > 0) this.marked(head.createSpan({ cls: "path-links-finder-heading" }), row.group.aliases.join(", "));
      const folder = row.group.path.includes("/") ? row.group.path.slice(0, row.group.path.lastIndexOf("/")) : "";
      if (folder) text.createDiv({ cls: "path-links-finder-sub", text: folder });
    }
    el.addClass(row.recent ? "path-links-finder-recent" : "path-links-finder-link");
    const line = el.createDiv({ cls: "path-links-finder-line path-links-finder-body" });
    setIcon(line.createSpan({ cls: "path-links-finder-icon" }), row.link.kind === "web" ? "globe" : PATH_ICONS[pathKind(row.link.target)]);
    const text = line.createDiv({ cls: "path-links-finder-text" });
    const title = linkTitle(row.link);
    const head = text.createDiv({ cls: "path-links-finder-title" });
    this.marked(head.createSpan(), title);
    // The heading it is under, when it is not already the name.
    if (row.link.heading && row.link.heading !== title) this.marked(head.createSpan({ cls: "path-links-finder-heading" }), `# ${row.link.heading}`);
    const sub = [...(row.recent ? [row.note.name] : []), ...(row.link.target !== title ? [row.link.target] : [])];
    if (sub.length > 0) this.marked(text.createDiv({ cls: "path-links-finder-sub" }), sub.join(" · "));
    // Says why these come first, on the first of them only.
    if (row.firstRecent) line.createSpan({ cls: "path-links-finder-often", text: this.s.finder.often });
  }

  /** Writes text into el, with the words typed marked as the quick switcher marks them. */
  private marked(el: HTMLElement, text: string): void {
    let at = 0;
    for (const [start, end] of matchSpans(text, this.words)) {
      el.appendText(text.slice(at, start));
      el.createSpan({ cls: "suggestion-highlight", text: text.slice(start, end) });
      at = end;
    }
    el.appendText(text.slice(at));
  }

  onChooseSuggestion(row: Row): void {
    this.actions.open(row);
  }

  /** The row picked with the arrow keys. */
  private selected(): Row | undefined {
    const chooser = this.list();
    return chooser?.values?.[chooser.selectedItem ?? -1];
  }

  /** The list's own selection: SuggestModal keeps it in its chooser field, outside the API. */
  private list(): { values?: Row[]; selectedItem?: number; moveUp?(e: KeyboardEvent): void; moveDown?(e: KeyboardEvent): void } | undefined {
    return (this as unknown as { chooser?: ReturnType<LinkFinder["list"]> }).chooser;
  }
}
