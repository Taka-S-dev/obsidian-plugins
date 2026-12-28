import { BasesView, Keymap, NullValue, setIcon, type BasesEntry, type TFile, type WorkspaceLeaf, type BasesPropertyId, type BasesSortConfig, type HoverPopover, type QueryController, type RenderContext, type Value } from "obsidian";
import { chosenValues, compareValues, distinctValues, EMPTY, isCondition, isFiltered, keptValues, passes, readFilters, TEXT_OPS, withColumn, withCondition, type ColumnFilters, type TextOp } from "./filters.ts";
import { FILE_NAME, Grid, type History } from "./grid.ts";
import type { Strings } from "./i18n.ts";
import { OPEN_IN_KEY, targetFor, type SidePane } from "./open.ts";
import { formatNumber, summarize } from "./stats.ts";
import { zoomOnCtrlWheel } from "./font-zoom.ts";
import type { SelectionStatus } from "./status.ts";
import type { Range } from "./edit.ts";

export const VIEW_TYPE = "sheet-view";
/** Key in the view's entry of the .base file that holds the column filters. */
const FILTERS_KEY = "columnFilters";
/** View option: where editing suggestions come from, "base" (the default) or "vault". */
export const SUGGEST_KEY = "suggestFrom";

/** Whether a value is a list, told by shape so it does not depend on the class being exported. */
function isList(v: Value): v is Value & { length(): number; get(i: number): Value } {
  const l = v as unknown as { length?: unknown; get?: unknown };
  return typeof l.length === "function" && typeof l.get === "function";
}

function isEmpty(v: Value | null): boolean {
  return v === null || (typeof NullValue === "function" && v instanceof NullValue);
}

/** The values a cell holds for filtering: one per list item, or EMPTY for an empty cell. */
function valuesOf(v: Value | null): string[] {
  if (isEmpty(v)) return [EMPTY];
  if (isList(v!)) {
    const out: string[] = [];
    for (let i = 0; i < v.length(); i++) {
      const item = v.get(i);
      out.push(isEmpty(item) ? EMPTY : item.toString().trim());
    }
    return out.length ? out : [EMPTY];
  }
  return [v!.toString().trim()];
}

/**
 * A table for Bases whose column headers open a spreadsheet-style menu: sort the column, or tick
 * the values to keep. Filters are saved in the view's entry of the .base file, so they survive
 * reopening, and apply on top of the base's own filters, sort and grouping. Cells are selected
 * and edited as in a spreadsheet; see Grid.
 */
export class SheetView extends BasesView {
  type = VIEW_TYPE;
  hoverPopover: HoverPopover | null = null;
  private readonly root: HTMLElement;
  /** Emptied and drawn again on each render; the grid's editor sits beside it and stays. */
  private readonly content: HTMLElement;
  private readonly s: Strings;
  private readonly grid: Grid;
  private readonly sidePane: SidePane;
  private readonly status: SelectionStatus;
  /** The visible rows top to bottom, and their cells, as last drawn. */
  private rowEntries: BasesEntry[] = [];
  private cells: HTMLElement[][] = [];
  /** Cell values by entry and property, rebuilt on each render because entries are recreated on update. */
  private cache = new Map<BasesEntry, Map<string, string[]>>();
  private popover: { el: HTMLElement; close: () => void } | null = null;
  /** Data changed while a header menu was open; drawn when the menu closes. */
  private renderPending = false;
  /**
   * A sort chosen from a header through config.set (the fallback in chooseSort). getSort() keeps
   * the old sort until the base is reloaded, so the chosen one is used while getSort() still
   * returns what it returned when the sort was chosen. A sort changed from the toolbar then wins.
   */
  private chosenSort: { sort: BasesSortConfig[]; before: string } | null = null;

  constructor(controller: QueryController, containerEl: HTMLElement, strings: Strings, history: History, sidePane: SidePane, status: SelectionStatus) {
    super(controller);
    this.s = strings;
    this.sidePane = sidePane;
    this.status = status;
    this.root = containerEl.createDiv({ cls: "sheet-view" });
    this.content = this.root.createDiv();
    zoomOnCtrlWheel(this.app, (cb) => this.registerDomEvent(this.root, "wheel", cb, { passive: true }));
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const view = this;
    this.grid = new Grid(
      {
        app: this.app,
        root: this.root,
        rowFiles: () => view.rowEntries.map((e) => e.file),
        columns: () => view.columns(),
        cellEl: (r, c) => view.cells[r]?.[c] ?? null,
        displayText: (r, c) => {
          const entry = view.rowEntries[r];
          const prop = view.columns()[c];
          return entry && prop ? view.cellValues(entry, prop).join(", ") : "";
        },
        suggestFrom: () => (view.config.get(SUGGEST_KEY) === "vault" ? null : view.data.data.map((e) => e.file)),
        render: () => view.render(),
        selectionChanged: (range) => view.showStats(range),
        registerDomEvent: this.registerDomEvent.bind(this) as never,
      },
      history,
      strings,
    );
  }

  onDataUpdated(): void {
    if (this.grid.isEditing) this.grid.deferRender();
    // A sort or filter chosen from a menu is saved by Bases about two seconds later, and that
    // save comes back here. Drawing then would close a menu opened in the meantime.
    else if (this.popover) this.renderPending = true;
    else this.render();
  }

  onunload(): void {
    this.renderPending = false;
    this.closePopover();
    this.grid.unload();
    this.status.set(this.root, null);
  }

  /** Count, and sum and average when numbers are among them, of two or more selected cells. */
  private showStats(range: Range | null): void {
    const cols = this.columns();
    if (!range || (range.r0 === range.r1 && range.c0 === range.c1)) return this.status.set(this.root, null);
    const cells: string[][] = [];
    for (let r = range.r0; r <= range.r1; r++) {
      const entry = this.rowEntries[r];
      if (!entry) continue;
      for (let c = range.c0; c <= range.c1; c++) {
        const prop = cols[c];
        if (prop) cells.push(this.cellValues(entry, prop));
      }
    }
    const sum = summarize(cells);
    const n = sum.numbers;
    this.status.set(this.root, this.s.selectionStats(sum.count, n ? formatNumber(sum.sum) : null, n ? formatNumber(sum.sum / n) : null));
  }

  private get filters(): ColumnFilters {
    return readFilters(this.config.get(FILTERS_KEY));
  }

  private saveFilters(filters: ColumnFilters): void {
    this.config.set(FILTERS_KEY, isFiltered(filters) ? filters : null);
    this.render();
  }

  private columns(): BasesPropertyId[] {
    const order = this.config.getOrder();
    return order.length ? order : this.data.properties;
  }

  private cellValues(entry: BasesEntry, prop: string): string[] {
    let row = this.cache.get(entry);
    if (!row) this.cache.set(entry, (row = new Map()));
    let values = row.get(prop);
    if (!values) {
      values = prop === FILE_NAME ? [entry.file.basename] : valuesOf(entry.getValue(prop as BasesPropertyId));
      row.set(prop, values);
    }
    return values;
  }

  private currentSort(): BasesSortConfig[] {
    const sort = this.config.getSort();
    if (this.chosenSort && this.chosenSort.before === JSON.stringify(sort)) return this.chosenSort.sort;
    this.chosenSort = null;
    return sort;
  }

  private chooseSort(property: BasesPropertyId, direction: "ASC" | "DESC"): void {
    // Not in the public API: the method the built-in table's headers use. It puts the column
    // first in the view's own sort and saves it. config.set("sort") is the fallback, but it is
    // not saved when the view already has a sort, as the view's own sort is written over it.
    const config = this.config as unknown as { setSortProperty?: (p: BasesPropertyId, d: "ASC" | "DESC") => void };
    if (typeof config.setSortProperty === "function") {
      config.setSortProperty(property, direction);
    } else {
      const sort: BasesSortConfig[] = [{ property, direction }];
      this.chosenSort = { sort, before: JSON.stringify(this.config.getSort()) };
      this.config.set("sort", sort);
    }
    this.render();
  }

  /** Rows sorted by the view's sort, so a sort chosen from a header applies at once. */
  private sorted(entries: BasesEntry[]): BasesEntry[] {
    const sort = this.currentSort();
    if (!sort.length) return entries;
    return [...entries].sort((a, b) => {
      for (const { property, direction } of sort) {
        const c = compareValues(this.cellValues(a, property).join(", "), this.cellValues(b, property).join(", "));
        if (c) return direction === "DESC" ? -c : c;
      }
      return 0;
    });
  }

  private render(): void {
    this.renderPending = false;
    this.closePopover();
    this.cache = new Map();
    this.content.empty();
    this.rowEntries = [];
    this.cells = [];
    const s = this.s;
    const filters = this.filters;
    const columns = this.columns();
    const all = this.data.data;
    const keep = (e: BasesEntry) => passes((p) => this.cellValues(e, p), filters);
    const shown = all.filter(keep).length;

    if (isFiltered(filters)) {
      const bar = this.content.createDiv({ cls: "sheet-view-bar" });
      bar.createSpan({ text: s.shown(shown, all.length) });
      const clear = bar.createEl("button", { text: s.clearAll });
      clear.addEventListener("click", () => this.saveFilters({}));
    }

    const table = this.content.createEl("table", { cls: "sheet-view-table" });
    const headRow = table.createEl("thead").createEl("tr");
    const sort = this.currentSort()[0];
    for (const prop of columns) {
      const name = this.config.getDisplayName(prop);
      const th = headRow.createEl("th");
      const button = th.createEl("button", { cls: "sheet-view-head", attr: { "aria-label": s.filterBy(name) } });
      button.createSpan({ cls: "sheet-view-head-name", text: name });
      if (sort?.property === prop) setIcon(button.createSpan({ cls: "sheet-view-icon" }), sort.direction === "ASC" ? "arrow-up" : "arrow-down");
      const active = prop in filters;
      th.toggleClass("is-filtered", active);
      setIcon(button.createSpan({ cls: "sheet-view-icon sheet-view-menu-icon" }), active ? "filter" : "chevron-down");
      button.addEventListener("click", (evt) => {
        evt.stopPropagation();
        this.openPopover(prop, name, th);
      });
    }

    const body = table.createEl("tbody");
    const groups = this.data.groupedData;
    for (const group of groups) {
      const rows = this.sorted(group.entries.filter(keep));
      if (!rows.length) continue;
      if (group.hasKey()) {
        const tr = body.createEl("tr", { cls: "sheet-view-group" });
        const td = tr.createEl("td", { attr: { colspan: String(columns.length) } });
        td.createSpan({ cls: "sheet-view-group-name", text: group.key!.toString() || s.empty });
        td.createSpan({ cls: "sheet-view-group-count", text: String(rows.length) });
      }
      for (const entry of rows) {
        const r = this.rowEntries.length;
        const tr = body.createEl("tr");
        const cells = columns.map((prop, c) => {
          const td = tr.createEl("td", { attr: { "data-r": String(r), "data-c": String(c) } });
          this.renderCell(td, entry, prop);
          return td;
        });
        this.rowEntries.push(entry);
        this.cells.push(cells);
      }
    }
    if (!shown) {
      const td = body.createEl("tr").createEl("td", { cls: "sheet-view-empty", attr: { colspan: String(Math.max(columns.length, 1)) } });
      td.setText(all.length ? s.noMatch : s.noRows);
    }
    this.grid.afterRender();
  }

  private openFile(file: TFile, evt: MouseEvent): void {
    const target = targetFor(Keymap.isModEvent(evt), this.config.get(OPEN_IN_KEY));
    if (target === "side") void this.sidePane.open(file, this.ownLeaf());
    else void this.app.workspace.openLinkText(file.path, "", target === "here" ? false : target);
  }

  /** The leaf showing this view: the base's own tab, or the note the base is embedded in. */
  private ownLeaf(): WorkspaceLeaf | null {
    let found: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!found && leaf.view.containerEl.contains(this.root)) found = leaf;
    });
    return found;
  }

  private renderCell(td: HTMLElement, entry: BasesEntry, prop: BasesPropertyId): void {
    if (prop === FILE_NAME) {
      const file = entry.file;
      const a = td.createEl("a", { cls: "internal-link", text: file.basename, attr: { href: file.path } });
      a.addEventListener("click", (evt) => {
        evt.preventDefault();
        this.openFile(file, evt);
      });
      a.addEventListener("mouseover", (evt) => {
        this.app.workspace.trigger("hover-link", { event: evt, source: "bases", hoverParent: this, targetEl: a, linktext: file.path });
      });
      return;
    }
    const value = entry.getValue(prop);
    if (isEmpty(value)) return;
    try {
      // The view carries hoverPopover, which is all a render context holds, so links in cells can preview.
      value!.renderTo(td, this as unknown as RenderContext);
    } catch {
      td.setText(value!.toString());
    }
  }

  private closePopover(): void {
    this.popover?.close();
    this.popover = null;
    if (this.renderPending) this.render();
  }

  /** The spreadsheet-style menu under a column header. */
  private openPopover(prop: BasesPropertyId, name: string, anchor: HTMLElement): void {
    if (this.popover?.el.dataset.prop === prop) return this.closePopover();
    // Another column's menu: close it without drawing, which would replace the anchor.
    this.popover?.close();
    this.popover = null;
    const s = this.s;
    const doc = anchor.doc;
    const win = doc.defaultView ?? window;
    const filters = this.filters;
    // Like a spreadsheet, the list offers the values left by the other columns' filters.
    const rows = this.data.data.filter((e) => passes((p) => this.cellValues(e, p), filters, prop));
    const offered = distinctValues(rows, (e) => this.cellValues(e, prop));
    const current = filters[prop];
    const kept = new Set(keptValues(current, offered.map((o) => o.value)));

    const el = doc.body.createDiv({ cls: "sheet-view-popover menu", attr: { "data-prop": prop, "aria-label": name } });
    const sortItem = (label: string, icon: string, direction: "ASC" | "DESC") => {
      const item = el.createDiv({ cls: "sheet-view-item" });
      setIcon(item.createSpan({ cls: "sheet-view-icon" }), icon);
      item.createSpan({ text: label });
      item.addEventListener("click", () => this.chooseSort(prop, direction));
    };
    sortItem(s.sortAsc, "arrow-up", "ASC");
    sortItem(s.sortDesc, "arrow-down", "DESC");
    if (prop in filters) {
      const item = el.createDiv({ cls: "sheet-view-item" });
      setIcon(item.createSpan({ cls: "sheet-view-icon" }), "filter-x");
      item.createSpan({ text: s.clearColumn });
      item.addEventListener("click", () => this.saveFilters(withColumn(filters, prop, null, [])));
    }
    el.createDiv({ cls: "menu-separator" });

    // A text condition, such as "does not contain desi". Saved as the condition, so values added
    // later follow it; ticking values below and pressing OK replaces it with those values.
    const condition = isCondition(current) ? current : null;
    const condItem = el.createDiv({ cls: "sheet-view-item" });
    setIcon(condItem.createSpan({ cls: "sheet-view-icon" }), "text-search");
    condItem.createSpan({ text: condition ? `${s.textFilter}：${s.describeCondition(condition.op, condition.text)}` : s.textFilter });
    const form = el.createDiv({ cls: "sheet-view-condition" });
    form.toggleClass("is-hidden", !condition);
    const opSelect = form.createEl("select", { cls: "dropdown" });
    for (const op of TEXT_OPS) opSelect.createEl("option", { value: op, text: s.textOps[op] });
    opSelect.value = condition?.op ?? "contains";
    const condText = form.createEl("input", { attr: { type: "text", placeholder: s.conditionText } });
    condText.value = condition?.text ?? "";
    const condApply = form.createEl("button", { text: s.apply });
    const applyCondition = () => {
      if (!condText.value.trim()) return condText.focus();
      this.saveFilters(withCondition(filters, prop, { op: opSelect.value as TextOp, text: condText.value }));
    };
    condApply.addEventListener("click", applyCondition);
    condItem.addEventListener("click", () => {
      form.toggleClass("is-hidden", !form.hasClass("is-hidden"));
      if (!form.hasClass("is-hidden")) condText.focus();
    });
    el.createDiv({ cls: "menu-separator" });

    const search = el.createEl("input", { cls: "sheet-view-search", attr: { type: "search", placeholder: s.search } });
    const list = el.createDiv({ cls: "sheet-view-list" });
    const footer = el.createDiv({ cls: "sheet-view-footer" });
    const ok = footer.createEl("button", { cls: "mod-cta", text: s.ok });
    const cancel = footer.createEl("button", { text: s.cancel });

    const boxes: { value: string; row: HTMLElement; box: HTMLInputElement }[] = [];
    const allRow = list.createEl("label", { cls: "sheet-view-option sheet-view-all" });
    const allBox = allRow.createEl("input", { attr: { type: "checkbox" } });
    allRow.createSpan({ text: s.selectAll });
    const editable = prop.startsWith("note.");
    for (const { value, count } of offered) {
      const row = list.createEl("label", { cls: "sheet-view-option" });
      const box = row.createEl("input", { attr: { type: "checkbox" } });
      box.checked = kept.has(value);
      row.createSpan({ cls: "sheet-view-option-name", text: value === EMPTY ? s.empty : value });
      row.createSpan({ cls: "sheet-view-option-count", text: String(count) });
      if (editable) {
        const pencil = row.createSpan({ cls: "sheet-view-option-edit clickable-icon", attr: { "aria-label": s.editValue } });
        setIcon(pencil, "pencil");
        pencil.addEventListener("click", (evt) => {
          // Inside the label: keep the click from ticking the box.
          evt.preventDefault();
          evt.stopPropagation();
          this.closePopover();
          // The rows shown now, with every column's filter applied.
          const shownFiles = this.data.data.filter((e) => passes((p) => this.cellValues(e, p), filters)).map((e) => e.file);
          this.grid.replaceValue(prop, name, value, shownFiles, offered.map((o) => o.value));
        });
      }
      boxes.push({ value, row, box });
    }
    if (!offered.length) list.createDiv({ cls: "sheet-view-none", text: s.noValues });

    const visible = () => boxes.filter((b) => !b.row.hasClass("is-hidden"));
    const chosen = () =>
      chosenValues(
        boxes.map((b) => ({ value: b.value, checked: b.box.checked, shown: !b.row.hasClass("is-hidden") })),
        search.value.trim() !== "",
      );
    // Untouched, OK leaves the column's filter as it is, so a text condition is not turned into
    // the values it happens to match today.
    let touched = false;
    const refresh = () => {
      const shown = visible();
      const on = shown.filter((b) => b.box.checked).length;
      allBox.checked = shown.length > 0 && on === shown.length;
      allBox.indeterminate = on > 0 && on < shown.length;
      ok.disabled = chosen().length === 0;
    };
    allBox.addEventListener("change", () => {
      touched = true;
      for (const b of visible()) b.box.checked = allBox.checked;
      refresh();
    });
    for (const b of boxes) {
      b.box.addEventListener("change", () => {
        touched = true;
        refresh();
      });
    }
    search.addEventListener("input", () => {
      touched = true;
      const q = search.value.trim().toLowerCase();
      for (const b of boxes) b.row.toggleClass("is-hidden", q !== "" && !(b.value === EMPTY ? s.empty : b.value).toLowerCase().includes(q));
      refresh();
    });
    refresh();

    const apply = () => {
      if (ok.disabled) return;
      if (!touched) return this.closePopover();
      this.saveFilters(withColumn(filters, prop, chosen(), offered.map((o) => o.value)));
    };
    ok.addEventListener("click", apply);
    cancel.addEventListener("click", () => this.closePopover());

    const onKey = (evt: KeyboardEvent) => {
      if (evt.key === "Escape") this.closePopover();
      else if (evt.key === "Enter" && evt.target === search) apply();
      else if (evt.key === "Enter" && evt.target === condText) applyCondition();
    };
    const onDown = (evt: MouseEvent) => {
      if (el.contains(evt.target as Node) || anchor.contains(evt.target as Node)) return;
      // Draw only after this click is handled, so it still lands on the cell or link it was
      // aimed at. A menu opened by the click keeps the drawing waiting.
      const pending = this.renderPending;
      this.renderPending = false;
      this.closePopover();
      if (!pending) return;
      const later = () => win.setTimeout(() => (this.popover ? (this.renderPending = true) : this.render()));
      doc.addEventListener("mouseup", later, { once: true, capture: true });
    };
    doc.addEventListener("keydown", onKey, true);
    doc.addEventListener("mousedown", onDown, true);

    // Below the header, kept inside the window.
    const rect = anchor.getBoundingClientRect();
    el.style.top = `${rect.bottom + 2}px`;
    el.style.left = `${Math.max(4, Math.min(rect.left, win.innerWidth - el.offsetWidth - 4))}px`;
    search.focus();

    this.popover = {
      el,
      close: () => {
        doc.removeEventListener("keydown", onKey, true);
        doc.removeEventListener("mousedown", onDown, true);
        el.remove();
      },
    };
  }
}
