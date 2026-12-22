import { Modal, Notice, Scope, TFile, type App, type BasesPropertyId } from "obsidian";
import { BAD_NAME, formatValue, kindOf, normalize, parseInput, parseTsv, planPaste, replaceIn, suggest, tokenStart, toTsv, type Kind, type Range } from "./edit.ts";
import type { Strings } from "./i18n.ts";

export const FILE_NAME: BasesPropertyId = "file.name";
/** Only Markdown notes hold properties; other files in a base (a canvas, a PDF) are read-only. */
function hasProperties(file: TFile): boolean {
  return file.extension === "md";
}

/** Writing this many cells or more at once asks first. */
const CONFIRM_AT = 10;
const HISTORY_LIMIT = 100;

/** One property of one note, before and after a change. */
type PropOp = { type: "prop"; path: string; key: string; had: boolean; before: unknown; after: unknown };
type RenameOp = { type: "rename"; from: string; to: string };
type Op = PropOp | RenameOp;

/**
 * Undo and redo for edits made in any sheet. Obsidian's own undo covers the editor only,
 * so changes to other notes' properties are kept here. One paste or delete is one step.
 */
export class History {
  private done: Op[][] = [];
  private undone: Op[][] = [];

  constructor(private readonly app: App) {}

  push(ops: Op[]): void {
    if (!ops.length) return;
    this.done.push(ops);
    if (this.done.length > HISTORY_LIMIT) this.done.shift();
    this.undone = [];
  }

  /** Undoes or redoes one step and says which change it was. */
  async step(redo: boolean, s: Strings): Promise<void> {
    const ops = redo ? await this.redo() : await this.undo();
    if (!ops) return void new Notice(redo ? s.nothingToRedo : s.nothingToUndo);
    new Notice((redo ? s.redone : s.undone)(History.describe(ops, s)));
  }

  /** "category (2 notes)", or for a rename "old → new". */
  static describe(ops: Op[], s: Strings): string {
    const rename = ops.find((op): op is RenameOp => op.type === "rename");
    const base = (path: string) => path.replace(/^.*\//, "").replace(/\.md$/, "");
    if (rename) return s.describeRename(base(rename.from), base(rename.to));
    const props = ops.filter((op): op is PropOp => op.type === "prop");
    const keys = [...new Set(props.map((op) => op.key))];
    return s.describeProps(keys.join(", "), new Set(props.map((op) => op.path)).size);
  }

  async undo(): Promise<Op[] | null> {
    const ops = this.done.pop();
    if (!ops) return null;
    await this.apply(ops, true);
    this.undone.push(ops);
    return ops;
  }

  async redo(): Promise<Op[] | null> {
    const ops = this.undone.pop();
    if (!ops) return null;
    await this.apply(ops, false);
    this.done.push(ops);
    return ops;
  }

  private async apply(ops: Op[], back: boolean): Promise<void> {
    const list = back ? [...ops].reverse() : ops;
    const byPath = new Map<string, PropOp[]>();
    for (const op of list) {
      if (op.type === "rename") {
        const [from, to] = back ? [op.to, op.from] : [op.from, op.to];
        const file = this.app.vault.getAbstractFileByPath(from);
        if (file instanceof TFile && !this.app.vault.getAbstractFileByPath(to)) await this.app.fileManager.renameFile(file, to);
      } else {
        byPath.set(op.path, [...(byPath.get(op.path) ?? []), op]);
      }
    }
    for (const [path, props] of byPath) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        for (const op of props) {
          if (back && !op.had) delete fm[op.key];
          else fm[op.key] = structuredClone(back ? op.before : op.after);
        }
      });
    }
  }
}

class ConfirmModal extends Modal {
  private answered = false;
  constructor(app: App, private readonly s: Strings, private readonly text: string, private readonly done: (ok: boolean) => void) {
    super(app);
  }
  onOpen(): void {
    this.setTitle(this.s.confirmTitle);
    this.contentEl.createEl("p", { text: this.text });
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    const ok = buttons.createEl("button", { cls: "mod-cta", text: this.s.confirmOk });
    ok.addEventListener("click", () => this.answer(true));
    buttons.createEl("button", { text: this.s.cancel }).addEventListener("click", () => this.answer(false));
    ok.focus();
  }
  private answer(ok: boolean): void {
    this.answered = true;
    this.done(ok);
    this.close();
  }
  onClose(): void {
    if (!this.answered) this.done(false);
  }
}

type Change = { file: TFile; prop: BasesPropertyId; value: unknown };
type ReplacePlan = { ok: true; changes: Change[] } | { ok: false; message: string };

/** Replaces one value of a column in many notes: the new value, with how many notes change. */
class ReplaceModal extends Modal {
  constructor(
    app: App,
    private readonly s: Strings,
    private readonly from: string,
    private readonly column: string,
    private readonly candidates: string[],
    private readonly plan: (text: string) => ReplacePlan,
    private readonly apply: (changes: Change[]) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const s = this.s;
    this.setTitle(s.replaceTitle(this.from === "" ? s.empty : this.from, this.column));
    const id = `sheet-view-replace-${Date.now()}`;
    const input = this.contentEl.createEl("input", { cls: "sheet-view-replace-input", attr: { type: "text", placeholder: s.replaceTo, list: id } });
    const list = this.contentEl.createEl("datalist", { attr: { id } });
    for (const c of this.candidates) list.createEl("option", { attr: { value: c } });
    const status = this.contentEl.createEl("p", { cls: "sheet-view-replace-status" });
    this.contentEl.createEl("p", { cls: "sheet-view-replace-hint", text: s.replaceHint });
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    const ok = buttons.createEl("button", { cls: "mod-cta", text: s.replaceOk });
    buttons.createEl("button", { text: s.cancel }).addEventListener("click", () => this.close());

    let current: ReplacePlan = { ok: false, message: "" };
    const update = () => {
      current = this.plan(input.value);
      ok.disabled = !current.ok || current.changes.length === 0;
      const n = current.ok ? current.changes.length : 0;
      status.setText(!current.ok ? current.message : !n ? s.replaceNone : input.value.trim() === "" ? s.replaceRemove(n) : s.replaceCount(n));
      status.toggleClass("mod-warning", !current.ok);
    };
    const submit = () => {
      if (ok.disabled || !current.ok) return;
      this.close();
      this.apply(current.changes);
    };
    input.addEventListener("input", update);
    input.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" && !evt.isComposing) {
        evt.preventDefault();
        submit();
      }
    });
    ok.addEventListener("click", submit);
    update();
    input.focus();
  }
}

/** What the grid needs from the view that draws the table. */
export interface GridHost {
  readonly app: App;
  readonly root: HTMLElement;
  /** The notes of the visible rows, top to bottom. */
  rowFiles(): TFile[];
  columns(): BasesPropertyId[];
  /** The cell's element; it carries data-r and data-c. */
  cellEl(r: number, c: number): HTMLElement | null;
  /** The text a column that cannot be edited is copied as. */
  displayText(r: number, c: number): string;
  /** The notes whose values are suggested, or null for every note in the vault. */
  suggestFrom(): TFile[] | null;
  render(): void;
  /** The selected range after each change, or null when nothing is selected. */
  selectionChanged(range: Range | null): void;
  registerDomEvent<K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, cb: (evt: HTMLElementEventMap[K]) => unknown): void;
  registerDomEvent<K extends keyof DocumentEventMap>(el: Document, type: K, cb: (evt: DocumentEventMap[K]) => unknown): void;
}

interface Pos {
  r: number;
  c: number;
  path?: string;
  prop?: string;
}

/**
 * Spreadsheet-style selection and editing over the table: a range of cells is selected with the
 * mouse or keys, typed into, cleared, copied, cut and pasted as tab-separated text.
 *
 * Keyboard focus stays on one textarea placed over the active cell. Typing goes straight into it,
 * so the first keystroke of an input method (as for Japanese) is not lost; the textarea then shows
 * as the cell's editor. Note properties are written with processFrontMatter; a note name renames
 * the note, one cell at a time; other columns are read-only.
 */
export class Grid {
  private readonly input: HTMLTextAreaElement;
  private anchor: Pos = { r: 0, c: 0 };
  private focus: Pos = { r: 0, c: 0 };
  private hasSelection = false;
  private editing: { r: number; c: number; file: TFile; prop: BasesPropertyId; kind: Kind | null } | null = null;
  /** The list of values under the editor, like the one in Obsidian's properties panel. */
  private readonly suggestEl: HTMLElement;
  /** Every value the edited property has in the vault, gathered when the edit starts. */
  private candidates: string[] = [];
  private items: string[] = [];
  /** The highlighted suggestion, or -1 when Enter should save the text as typed. */
  private active = -1;
  private dragging = false;
  /** Where the pointer is while a drag selects cells, for scrolling when it nears an edge. */
  private dragPoint: { x: number; y: number } | null = null;
  private dragFrame = 0;
  private composing = false;
  /** Set when data arrives while a cell is being edited; drawn once the edit ends. */
  private renderPending = false;
  /**
   * Keys Obsidian binds globally that the grid takes while it has focus: F2 renames the open
   * file by default, and here it edits the cell instead, as in a spreadsheet.
   */
  private readonly scope: Scope;
  private scopePushed = false;

  constructor(private readonly host: GridHost, private readonly history: History, private readonly s: Strings) {
    const root = host.root;
    this.input = root.createEl("textarea", { cls: "sheet-view-input", attr: { rows: "1", spellcheck: "false", "aria-label": s.cellEditor } });
    const input = this.input;
    this.suggestEl = root.createDiv({ cls: "sheet-view-suggest" });
    this.suggestEl.hide();
    host.registerDomEvent(this.suggestEl, "mousedown", (evt) => {
      // Keep the focus in the editor; picking with the mouse is the same as Enter.
      evt.preventDefault();
      evt.stopPropagation();
      const item = (evt.target as HTMLElement).closest("[data-i]") as HTMLElement | null;
      if (item) this.accept(Number(item.dataset.i), "enter");
    });
    this.scope = new Scope(host.app.scope);
    this.scope.register([], "F2", () => {
      if (!this.editing) this.beginEdit(true);
      return false;
    });
    host.registerDomEvent(root, "mousedown", (evt) => this.onMouseDown(evt));
    host.registerDomEvent(root, "mouseover", (evt) => this.onMouseOver(evt));
    host.registerDomEvent(root, "dblclick", (evt) => this.onDoubleClick(evt));
    host.registerDomEvent(root.doc, "mousemove", (evt) => this.onDragMove(evt));
    host.registerDomEvent(root.doc, "mouseup", () => this.endDrag());
    // Undo and redo also work with the focus elsewhere in the base (a header, the toolbar), not
    // only on a cell, except in a text field, where the keys undo typing.
    const leafEl = (root.closest(".workspace-leaf-content") as HTMLElement | null) ?? root;
    // With no element focused (as after a dialog closes), the keys go to the page; they are taken
    // when this table's pane is the active one.
    const onUndoKey = (evt: KeyboardEvent) => {
      // Handled already (by a cell, or by another table in this pane), or not this table's to take.
      if (evt.defaultPrevented || !root.isConnected || evt.isComposing || !(evt.ctrlKey || evt.metaKey) || evt.altKey) return;
      const el = evt.target as HTMLElement;
      const inPane = leafEl.contains(el);
      const unfocused = el === root.doc.body || el === root.doc.documentElement;
      if (!inPane && !(unfocused && root.closest(".workspace-leaf")?.hasClass("mod-active"))) return;
      if (el.closest("input, textarea, [contenteditable='true']")) return;
      const k = evt.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      evt.preventDefault();
      void this.undo(k === "y" || evt.shiftKey);
    };
    host.registerDomEvent(root.doc, "keydown", onUndoKey);
    host.registerDomEvent(input, "keydown", (evt) => this.onKeyDown(evt));
    host.registerDomEvent(input, "compositionstart", () => {
      this.composing = true;
      if (!this.editing) this.beginEdit(false);
    });
    host.registerDomEvent(input, "compositionend", () => {
      this.composing = false;
      this.updateSuggest();
    });
    host.registerDomEvent(input, "input", () => {
      if (!this.editing && !this.composing && input.value !== "") this.beginEdit(false);
      else if (this.editing) this.updateSuggest();
    });
    host.registerDomEvent(input, "focusout", () => {
      if (this.editing) void this.commit(0, 0, true);
      root.removeClass("is-focused");
      this.popScope();
    });
    host.registerDomEvent(input, "focusin", () => {
      root.addClass("is-focused");
      if (!this.scopePushed) {
        host.app.keymap.pushScope(this.scope);
        this.scopePushed = true;
      }
    });
    host.registerDomEvent(input, "copy", (evt) => this.onCopy(evt, false));
    host.registerDomEvent(input, "cut", (evt) => this.onCopy(evt, true));
    host.registerDomEvent(input, "paste", (evt) => this.onPaste(evt));
  }

  private popScope(): void {
    if (!this.scopePushed) return;
    this.host.app.keymap.popScope(this.scope);
    this.scopePushed = false;
  }

  /** Called when the view closes. */
  unload(): void {
    this.endDrag();
    this.popScope();
  }

  get isEditing(): boolean {
    return this.editing !== null;
  }

  /** Called by the view instead of drawing while a cell is being edited. */
  deferRender(): void {
    this.renderPending = true;
  }

  // ---- selection ----

  private size(): { rows: number; cols: number } {
    return { rows: this.host.rowFiles().length, cols: this.host.columns().length };
  }

  private posAt(r: number, c: number): Pos {
    return { r, c, path: this.host.rowFiles()[r]?.path, prop: this.host.columns()[c] };
  }

  /** Finds a remembered cell again after the rows were redrawn: by note and column, else by place. */
  private resolve(p: Pos): Pos {
    const { rows, cols } = this.size();
    const files = this.host.rowFiles();
    let r = p.path ? files.findIndex((f) => f.path === p.path) : -1;
    if (r < 0) r = Math.min(p.r, rows - 1);
    let c = p.prop ? this.host.columns().indexOf(p.prop as BasesPropertyId) : -1;
    if (c < 0) c = Math.min(p.c, cols - 1);
    return this.posAt(Math.max(r, 0), Math.max(c, 0));
  }

  private range(): Range {
    return normalize({ r0: this.anchor.r, c0: this.anchor.c, r1: this.focus.r, c1: this.focus.c });
  }

  private select(r: number, c: number, extend: boolean, scroll = true): void {
    const { rows, cols } = this.size();
    if (!rows || !cols) return;
    r = Math.max(0, Math.min(r, rows - 1));
    c = Math.max(0, Math.min(c, cols - 1));
    this.focus = this.posAt(r, c);
    if (!extend || !this.hasSelection) this.anchor = this.focus;
    this.hasSelection = true;
    this.paint(scroll);
  }

  /** Called after the view drew the table: marks the selected cells again. */
  afterRender(): void {
    this.input.removeClass("is-editing");
    if (!this.hasSelection) return this.placeInput(null);
    this.anchor = this.resolve(this.anchor);
    this.focus = this.resolve(this.focus);
    this.paint(false);
  }

  private paint(scroll: boolean): void {
    const root = this.host.root;
    root.querySelectorAll(".is-selected, .is-active").forEach((el) => el.removeClass("is-selected", "is-active"));
    const { rows, cols } = this.size();
    if (!this.hasSelection || !rows || !cols) {
      this.host.selectionChanged(null);
      return this.placeInput(null);
    }
    const g = this.range();
    this.host.selectionChanged(g);
    for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) this.host.cellEl(r, c)?.addClass("is-selected");
    const active = this.host.cellEl(this.focus.r, this.focus.c);
    active?.addClass("is-active");
    if (scroll) active?.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.placeInput(active);
  }

  /** Puts the textarea over a cell, invisible until it edits, so an input method opens there. */
  private placeInput(cell: HTMLElement | null): void {
    const input = this.input;
    if (!cell) {
      input.style.left = input.style.top = "0px";
      return;
    }
    const root = this.host.root.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    input.style.left = `${rect.left - root.left + this.host.root.scrollLeft}px`;
    input.style.top = `${rect.top - root.top + this.host.root.scrollTop}px`;
    input.style.width = `${rect.width}px`;
    input.style.minHeight = `${rect.height}px`;
  }

  focusGrid(): void {
    this.input.focus({ preventScroll: true });
  }

  // ---- mouse ----

  private cellOf(target: EventTarget | null): { r: number; c: number } | null {
    const td = (target as HTMLElement | null)?.closest?.("td[data-r]") as HTMLElement | null;
    if (!td) return null;
    return { r: Number(td.dataset.r), c: Number(td.dataset.c) };
  }

  private onMouseDown(evt: MouseEvent): void {
    if (evt.button !== 0) return;
    const cell = this.cellOf(evt.target);
    if (!cell) return;
    if (this.editing && evt.target === this.input) return;
    if (this.editing) void this.commit(0, 0, true);
    this.select(cell.r, cell.c, evt.shiftKey, false);
    this.dragging = true;
    // The row under the pointer is not marked while a drag selects, so only the range shows.
    this.host.root.addClass("is-dragging");
    // A link in the cell still opens on click; anything else keeps the focus on the grid.
    if (!(evt.target as HTMLElement).closest("a")) evt.preventDefault();
    this.focusGrid();
  }

  private onMouseOver(evt: MouseEvent): void {
    if (!this.dragging || this.editing) return;
    const cell = this.cellOf(evt.target);
    if (cell && (cell.r !== this.focus.r || cell.c !== this.focus.c)) this.select(cell.r, cell.c, true, false);
  }

  private onDragMove(evt: MouseEvent): void {
    if (!this.dragging || this.editing) return;
    this.dragPoint = { x: evt.clientX, y: evt.clientY };
    if (!this.dragFrame) this.dragStep();
  }

  /**
   * While a drag holds the pointer near or past an edge of the table, scrolls toward it, faster
   * the farther out the pointer is, and stretches the selection to the cell that comes into view.
   */
  private dragStep(): void {
    this.dragFrame = 0;
    const p = this.dragPoint;
    if (!this.dragging || this.editing || !p) return;
    const root = this.host.root;
    const box = root.getBoundingClientRect();
    const head = root.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const left = box.left + root.clientLeft;
    const top = box.top + root.clientTop + head;
    const right = left + root.clientWidth;
    const bottom = box.top + root.clientTop + root.clientHeight;
    const before = { x: root.scrollLeft, y: root.scrollTop };
    root.scrollLeft += speed(p.x - left, right - p.x);
    root.scrollTop += speed(p.y - top, bottom - p.y);
    const moved = root.scrollLeft !== before.x || root.scrollTop !== before.y;
    // Past the last row or column, the selection stops at it, as in a spreadsheet.
    const cell = this.cellNear(Math.min(Math.max(p.x, left), right - 1), Math.min(Math.max(p.y, top), bottom - 1));
    if (cell && (cell.r !== this.focus.r || cell.c !== this.focus.c)) this.select(cell.r, cell.c, true, false);
    if (moved) this.dragFrame = root.win.requestAnimationFrame(() => this.dragStep());
  }

  /** The cell at a point, or the one nearest to it in each direction when the point is off the cells. */
  private cellNear(x: number, y: number): { r: number; c: number } | null {
    const row = nearest(Array.from(this.host.root.querySelectorAll<HTMLElement>("tbody tr")), y, "bottom");
    const td = row && nearest(Array.from(row.querySelectorAll<HTMLElement>("td[data-c]")), x, "right");
    return td ? this.cellOf(td) : null;
  }

  private endDrag(): void {
    this.host.root.removeClass("is-dragging");
    this.dragging = false;
    this.dragPoint = null;
    if (this.dragFrame) this.host.root.win.cancelAnimationFrame(this.dragFrame);
    this.dragFrame = 0;
  }

  private onDoubleClick(evt: MouseEvent): void {
    const cell = this.cellOf(evt.target);
    if (!cell || (evt.target as HTMLElement).closest("a")) return;
    this.select(cell.r, cell.c, false, false);
    this.beginEdit(true);
  }

  // ---- keyboard ----

  private onKeyDown(evt: KeyboardEvent): void {
    if (evt.isComposing || this.composing) return;
    const mod = evt.ctrlKey || evt.metaKey;
    if (this.editing) {
      if (this.suggestEl.isShown()) {
        const n = this.items.length;
        if (evt.key === "ArrowDown" || evt.key === "ArrowUp") {
          evt.preventDefault();
          const step = evt.key === "ArrowDown" ? 1 : -1;
          this.active = this.active < 0 ? (step > 0 ? 0 : n - 1) : (this.active + step + n) % n;
          return this.paintSuggest();
        }
        if (evt.key === "Escape") {
          // The first Esc closes the list; the next cancels the edit.
          evt.preventDefault();
          return this.hideSuggest();
        }
        if (this.active >= 0 && !evt.altKey && (evt.key === "Enter" || evt.key === "Tab")) {
          evt.preventDefault();
          return this.accept(this.active, evt.key === "Tab" ? (evt.shiftKey ? "tab-back" : "tab") : "enter");
        }
      }
      if (evt.key === "Escape") {
        evt.preventDefault();
        this.cancelEdit();
      } else if (evt.key === "Enter" && evt.altKey) {
        evt.preventDefault();
        this.input.setRangeText("\n", this.input.selectionStart, this.input.selectionEnd, "end");
      } else if (evt.key === "Enter") {
        evt.preventDefault();
        void this.commit(evt.shiftKey ? -1 : 1, 0);
      } else if (evt.key === "Tab") {
        evt.preventDefault();
        void this.commit(0, evt.shiftKey ? -1 : 1);
      }
      return;
    }
    const { rows, cols } = this.size();
    const move = (dr: number, dc: number, extend = evt.shiftKey) => {
      evt.preventDefault();
      if (mod) {
        // To the edge, as Ctrl+arrow does in a spreadsheet.
        dr = dr ? (dr > 0 ? rows : -rows) : 0;
        dc = dc ? (dc > 0 ? cols : -cols) : 0;
      }
      this.select(this.focus.r + dr, this.focus.c + dc, extend);
    };
    switch (evt.key) {
      case "ArrowUp":
        return move(-1, 0);
      case "ArrowDown":
        return move(1, 0);
      case "ArrowLeft":
        return move(0, -1);
      case "ArrowRight":
        return move(0, 1);
      case "Tab":
        return move(0, evt.shiftKey ? -1 : 1, false);
      case "Home":
        evt.preventDefault();
        return this.select(mod ? 0 : this.focus.r, 0, evt.shiftKey);
      case "End":
        evt.preventDefault();
        return this.select(mod ? rows - 1 : this.focus.r, cols - 1, evt.shiftKey);
      case "Enter":
        evt.preventDefault();
        if (mod) return this.openNote(this.focus.r);
        return move(evt.shiftKey ? -1 : 1, 0, false);
      case "F2":
        evt.preventDefault();
        return this.beginEdit(true);
      case "Delete":
      case "Backspace":
        evt.preventDefault();
        return void this.clearSelection();
      case "Escape":
        return;
    }
    if (mod && !evt.altKey) {
      const k = evt.key.toLowerCase();
      if (k === "a") {
        evt.preventDefault();
        this.anchor = this.posAt(0, 0);
        this.focus = this.posAt(rows - 1, cols - 1);
        this.hasSelection = rows > 0 && cols > 0;
        this.paint(false);
      } else if (k === "z" && !evt.shiftKey) {
        evt.preventDefault();
        void this.undo(false);
      } else if (k === "y" || (k === "z" && evt.shiftKey)) {
        evt.preventDefault();
        void this.undo(true);
      }
      // Ctrl+C, X and V fall through to the copy, cut and paste events.
    }
  }

  private openNote(r: number): void {
    const file = this.host.rowFiles()[r];
    if (file) void this.host.app.workspace.getLeaf("tab").openFile(file);
  }

  private async undo(redo: boolean): Promise<void> {
    await this.history.step(redo, this.s);
  }

  // ---- editing ----

  private kind(prop: BasesPropertyId, file: TFile): Kind {
    const key = prop.slice("note.".length);
    const types = (this.host.app as unknown as { metadataTypeManager?: { getPropertyInfo?: (name: string) => { widget?: string } | undefined } }).metadataTypeManager;
    // Not in the public API: the type Obsidian assigned to the property, as its properties panel shows.
    const widget = types?.getPropertyInfo?.(key.toLowerCase())?.widget ?? types?.getPropertyInfo?.(key)?.widget;
    if (widget) return kindOf(widget);
    return Array.isArray(this.raw(file, key)) ? "list" : "text";
  }

  private raw(file: TFile, key: string): unknown {
    return this.host.app.metadataCache.getFileCache(file)?.frontmatter?.[key];
  }

  private editable(prop: BasesPropertyId): boolean {
    return prop === FILE_NAME || prop.startsWith("note.");
  }

  /** The text a cell is edited and copied as: the stored value for a note property. */
  private cellText(r: number, c: number): string {
    const file = this.host.rowFiles()[r];
    const prop = this.host.columns()[c];
    if (!file || !prop) return "";
    if (prop === FILE_NAME) return file.basename;
    if (prop.startsWith("note.")) return formatValue(this.raw(file, prop.slice("note.".length)));
    return this.host.displayText(r, c);
  }

  /** Opens the editor on the active cell, with its text when asked, else with what was typed. */
  private beginEdit(withText: boolean): void {
    if (!this.hasSelection) return;
    const { r, c } = this.focus;
    const file = this.host.rowFiles()[r];
    const prop = this.host.columns()[c];
    if (!file || !prop || !this.editable(prop) || (prop !== FILE_NAME && !hasProperties(file))) {
      this.input.value = "";
      new Notice(this.s.readOnly);
      return;
    }
    this.anchor = this.focus;
    this.paint(false);
    const kind = prop === FILE_NAME ? null : this.kind(prop, file);
    this.editing = { r, c, file, prop, kind };
    this.candidates = this.candidatesFor(prop, kind);
    if (withText) {
      this.input.value = this.cellText(r, c);
      this.input.setSelectionRange(this.input.value.length, this.input.value.length);
    }
    this.input.addClass("is-editing");
    this.focusGrid();
    this.updateSuggest();
  }

  // ---- suggestions ----

  /**
   * Values to suggest: those the property has in the base's notes, or with the view set to the
   * whole vault, the vault's tags for tags and else the values it has in any note.
   */
  private candidatesFor(prop: BasesPropertyId, kind: Kind | null): string[] {
    if (!kind || kind === "checkbox") return [];
    const key = prop.slice("note.".length);
    const scoped = this.host.suggestFrom();
    if (scoped) {
      const values: unknown[] = [];
      for (const file of scoped) {
        const v = this.raw(file, key);
        if (Array.isArray(v)) values.push(...v);
        else values.push(v);
      }
      return values.filter((v) => v !== null && v !== undefined && typeof v !== "object").map((v) => (kind === "tags" ? String(v).replace(/^#/, "") : String(v)));
    }
    const cache = this.host.app.metadataCache as unknown as { getTags(): Record<string, number>; getFrontmatterPropertyValuesForKey?: (key: string) => unknown[] };
    if (kind === "tags") return Object.keys(cache.getTags()).map((t) => t.replace(/^#/, ""));
    // Not in the public API: the values Obsidian's properties panel suggests. Without it, the
    // values are gathered from every note's front matter.
    let values: unknown[] | undefined = cache.getFrontmatterPropertyValuesForKey?.(key);
    if (!values) {
      values = [];
      for (const file of this.host.app.vault.getMarkdownFiles()) {
        const v = this.host.app.metadataCache.getFileCache(file)?.frontmatter?.[key];
        if (Array.isArray(v)) values.push(...v);
        else if (v !== null && v !== undefined) values.push(v);
      }
    }
    return values.filter((v) => v !== null && v !== undefined && typeof v !== "object").map(String);
  }

  private updateSuggest(): void {
    const edit = this.editing;
    if (!edit || !edit.kind || this.composing || !this.candidates.length) return this.hideSuggest();
    const list = edit.kind === "list" || edit.kind === "tags";
    const text = this.input.value;
    const start = tokenStart(text, list);
    const token = text.slice(start);
    const taken = list ? text.slice(0, start).split(/[,\n、]/).map((t) => t.trim().replace(edit.kind === "tags" ? /^#+/ : /^$/, "")).filter(Boolean) : [];
    this.items = suggest(this.candidates, edit.kind === "tags" ? token.replace(/^\s*#+/, "") : token, taken);
    if (!this.items.length) return this.hideSuggest();
    // Something typed: the best match is highlighted, so Enter takes it. Nothing typed: the whole
    // list is offered to pick from, and Enter keeps the text.
    this.active = token.trim() ? 0 : -1;
    this.suggestEl.show();
    this.paintSuggest();
  }

  private paintSuggest(): void {
    const el = this.suggestEl;
    el.empty();
    this.items.forEach((value, i) => {
      const item = el.createDiv({ cls: "sheet-view-suggest-item", text: value, attr: { "data-i": String(i) } });
      if (i === this.active) item.addClass("is-selected");
    });
    el.style.left = this.input.style.left;
    el.style.top = `${parseFloat(this.input.style.top || "0") + this.input.offsetHeight + 2}px`;
    el.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }

  private hideSuggest(): void {
    this.suggestEl.hide();
    this.items = [];
    this.active = -1;
  }

  /**
   * Puts a suggestion in place of the item being typed. Enter then saves a single value, and
   * stays in a list so more items can be added; Tab saves and moves either way.
   */
  private accept(i: number, how: "enter" | "tab" | "tab-back"): void {
    const edit = this.editing;
    const value = this.items[i];
    if (!edit || value === undefined) return;
    const list = edit.kind === "list" || edit.kind === "tags";
    const text = this.input.value;
    this.input.value = text.slice(0, tokenStart(text, list)) + value;
    this.input.setSelectionRange(this.input.value.length, this.input.value.length);
    this.hideSuggest();
    if (how === "tab" || how === "tab-back") void this.commit(0, how === "tab" ? 1 : -1);
    else if (!list) void this.commit(1, 0);
  }

  private cancelEdit(): void {
    this.endEdit();
    this.focusGrid();
  }

  private endEdit(): void {
    this.editing = null;
    this.hideSuggest();
    this.input.value = "";
    this.input.removeClass("is-editing");
    if (this.renderPending) {
      this.renderPending = false;
      this.host.render();
    }
  }

  /**
   * Writes the edited text and moves the active cell by (dr, dc). Text that does not fit the
   * property's type keeps the editor open with a notice; when the editor lost focus, it is dropped.
   */
  private async commit(dr: number, dc: number, leaving = false): Promise<void> {
    const edit = this.editing;
    if (!edit) return;
    const text = this.input.value;
    if (edit.prop === FILE_NAME) {
      const name = text.trim();
      if (name !== edit.file.basename) {
        const problem = !name ? this.s.emptyName : BAD_NAME.test(name) ? this.s.badName : null;
        const to = `${edit.file.parent && !edit.file.parent.isRoot() ? edit.file.parent.path + "/" : ""}${name}.${edit.file.extension}`;
        const taken = !problem && this.host.app.vault.getAbstractFileByPath(to) ? this.s.nameTaken(name) : null;
        if (problem || taken) {
          new Notice((problem ?? taken)!);
          if (leaving) this.endEdit();
          return;
        }
        this.endEdit();
        const from = edit.file.path;
        await this.host.app.fileManager.renameFile(edit.file, to);
        this.history.push([{ type: "rename", from, to }]);
      } else this.endEdit();
    } else {
      const parsed = parseInput(text, this.kind(edit.prop, edit.file));
      if (!parsed.ok) {
        new Notice(parsed.reason === "number" ? this.s.badNumber : this.s.badCheckbox);
        if (leaving) this.endEdit();
        return;
      }
      this.endEdit();
      await this.write([{ file: edit.file, prop: edit.prop, value: parsed.value }]);
    }
    if (!leaving) {
      this.select(edit.r + dr, edit.c + dc, false);
      this.focusGrid();
    }
  }

  /**
   * Opens the dialog that replaces one value of a column in the given notes (the rows shown).
   * Returns false for a column that cannot be edited.
   */
  replaceValue(prop: BasesPropertyId, column: string, from: string, files: TFile[], candidates: string[]): boolean {
    if (!prop.startsWith("note.")) return false;
    const key = prop.slice("note.".length);
    const kind = files.length ? this.kind(prop, files[0]) : "text";
    const plan = (text: string): ReplacePlan => {
      const parsed = parseInput(text, kind);
      if (!parsed.ok) return { ok: false, message: parsed.reason === "number" ? this.s.badNumber : this.s.badCheckbox };
      const changes: Change[] = [];
      for (const file of files) {
        if (!hasProperties(file)) continue;
        const r = replaceIn(this.raw(file, key), from, parsed.value, kind);
        if (r.changed) changes.push({ file, prop, value: r.value });
      }
      return { ok: true, changes };
    };
    new ReplaceModal(this.host.app, this.s, from, column, candidates.filter((c) => c && c !== from), plan, (changes) => {
      void this.write(changes).then(() => {
        // Back on the table, on the replaced column, so Ctrl+Z undoes it straight away.
        const c = this.host.columns().indexOf(prop);
        if (!this.hasSelection && c >= 0) this.select(0, c, false);
        // After the dialog has closed and Obsidian has moved the focus back where it was.
        window.setTimeout(() => this.focusGrid(), 150);
      });
    }).open();
    return true;
  }

  /** Writes property values, one processFrontMatter per note, as one step to undo. */
  private async write(changes: Change[]): Promise<void> {
    const byFile = new Map<TFile, { key: string; value: unknown }[]>();
    for (const ch of changes) byFile.set(ch.file, [...(byFile.get(ch.file) ?? []), { key: ch.prop.slice("note.".length), value: ch.value }]);
    const ops: Op[] = [];
    let failed = 0;
    for (const [file, props] of byFile) {
      if (!hasProperties(file)) continue;
      try {
        await this.host.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
          for (const { key, value } of props) {
            const had = Object.prototype.hasOwnProperty.call(fm, key);
            const before = structuredClone(fm[key]);
            if (had && JSON.stringify(before) === JSON.stringify(value)) continue;
            fm[key] = structuredClone(value);
            ops.push({ type: "prop", path: file.path, key, had, before, after: value });
          }
        });
      } catch (error) {
        // One note that cannot be written (its front matter does not parse, say) does not stop
        // the others, and what was written can still be undone.
        console.error(`[sheet-view] could not write ${file.path}`, error);
        failed++;
      }
    }
    this.history.push(ops);
    if (failed) new Notice(this.s.writeFailed(failed));
  }

  /**
   * Writes text into many cells at once (paste, delete). Read-only columns and note names are
   * skipped, and so is text that does not fit a property's type; a notice tells how many.
   */
  private async writeCells(cells: { r: number; c: number; text: string }[]): Promise<boolean> {
    const files = this.host.rowFiles();
    const cols = this.host.columns();
    const changes: { file: TFile; prop: BasesPropertyId; value: unknown }[] = [];
    let readOnly = 0;
    let invalid = 0;
    for (const { r, c, text } of cells) {
      const file = files[r];
      const prop = cols[c];
      if (!file || !prop) continue;
      if (!prop.startsWith("note.") || !hasProperties(file)) {
        readOnly++;
        continue;
      }
      const parsed = parseInput(text, this.kind(prop, file));
      if (!parsed.ok) {
        invalid++;
        continue;
      }
      changes.push({ file, prop, value: parsed.value });
    }
    if (changes.length >= CONFIRM_AT) {
      const notes = new Set(changes.map((ch) => ch.file.path)).size;
      const ok = await new Promise<boolean>((done) => new ConfirmModal(this.host.app, this.s, this.s.confirmBody(changes.length, notes), done).open());
      this.focusGrid();
      if (!ok) return false;
    }
    if (changes.length) await this.write(changes);
    if (readOnly) new Notice(this.s.readOnlySkipped(readOnly));
    if (invalid) new Notice(this.s.invalidSkipped(invalid));
    return changes.length > 0;
  }

  private cellsOf(g: Range, text: (r: number, c: number) => string): { r: number; c: number; text: string }[] {
    const out = [];
    for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) out.push({ r, c, text: text(r, c) });
    return out;
  }

  private async clearSelection(): Promise<void> {
    if (!this.hasSelection) return;
    await this.writeCells(this.cellsOf(this.range(), () => ""));
  }

  // ---- clipboard ----

  private onCopy(evt: ClipboardEvent, cut: boolean): void {
    if (this.editing || !this.hasSelection) return;
    evt.preventDefault();
    const g = this.range();
    const grid: string[][] = [];
    for (let r = g.r0; r <= g.r1; r++) {
      const row: string[] = [];
      for (let c = g.c0; c <= g.c1; c++) row.push(this.cellText(r, c));
      grid.push(row);
    }
    evt.clipboardData?.setData("text/plain", toTsv(grid));
    if (cut) void this.clearSelection();
  }

  private onPaste(evt: ClipboardEvent): void {
    if (this.editing || !this.hasSelection) return;
    evt.preventDefault();
    const grid = parseTsv(evt.clipboardData?.getData("text/plain") ?? "");
    const { rows, cols } = this.size();
    const writes = planPaste(grid, this.range(), rows, cols);
    if (!writes.length) return;
    void this.writeCells(writes).then((wrote) => {
      if (!wrote) return;
      // Like a spreadsheet, the pasted block ends up selected.
      const last = writes[writes.length - 1];
      this.anchor = this.posAt(writes[0].r, writes[0].c);
      this.focus = this.posAt(last.r, last.c);
      this.paint(false);
    });
  }
}

/** Pixels to scroll per frame for a pointer this far inside each edge (negative when past it). */
function speed(fromStart: number, fromEnd: number): number {
  const zone = 24;
  // At least a whole pixel: a smaller step is rounded away, the table does not move, and the
  // drag would stop scrolling while the pointer rests near the edge.
  const step = (depth: number) => Math.max(1, Math.round(Math.min(depth, 240) / 4));
  if (fromStart < zone) return -step(zone - fromStart);
  if (fromEnd < zone) return step(zone - fromEnd);
  return 0;
}

/** The element spanning a coordinate, or the first or last one when it lies before or after them all. */
function nearest(els: HTMLElement[], at: number, end: "bottom" | "right"): HTMLElement | null {
  if (!els.length) return null;
  for (const el of els) if (at < el.getBoundingClientRect()[end]) return el;
  return els[els.length - 1];
}
