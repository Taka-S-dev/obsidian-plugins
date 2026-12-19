import { AbstractInputSuggest, Modal, Notice, Setting, setIcon, type App, type TFile } from "obsidian";
import type { Field, NoteKind } from "./kinds.ts";
import type { Strings } from "./i18n.ts";
import { formatValue, parseInput, suggest, type Kind } from "./values.ts";

/** What the form needs to know about one property. */
export interface FormField extends Field {
  kind: Kind;
  /** Values notes of the same kind use, for suggestions. */
  candidates: string[];
  /** In the template, or only in this note. */
  defined: boolean;
  /** The kind property: shown, not edited, since changing it changes the note's kind. */
  fixed?: boolean;
}

/** Suggests values for a text field, or for the next item of a list (leaving out items it has). */
class ValueSuggest extends AbstractInputSuggest<string> {
  constructor(
    app: App,
    private readonly input: HTMLInputElement,
    private readonly field: FormField,
    private readonly taken: () => string[] = () => [],
    private readonly picked: (value: string) => void = (v) => this.setValue(v),
  ) {
    super(app, input);
  }

  protected getSuggestions(query: string): string[] {
    const strip = (t: string) => (this.field.kind === "tags" ? t.trim().replace(/^#+/, "") : t.trim());
    return suggest(this.field.candidates, strip(query), this.taken());
  }

  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }

  selectSuggestion(value: string): void {
    this.picked(value);
    this.close();
  }
}

/**
 * A list or tags property as chips, as in Obsidian's properties panel. Enter or a comma turns
 * the typed text into a chip; Enter with nothing typed moves on to the next field, and Backspace
 * with nothing typed removes the last chip.
 */
class ChipInput {
  readonly input: HTMLInputElement;
  private readonly chipsEl: HTMLElement;
  private items: string[];

  constructor(app: App, parent: HTMLElement, private readonly field: FormField, initial: string[]) {
    this.items = initial;
    const box = parent.createDiv({ cls: "note-kind-manager-chips" });
    this.chipsEl = box.createDiv({ cls: "note-kind-manager-chip-list" });
    this.input = box.createEl("input", { cls: "note-kind-manager-input note-kind-manager-chip-input", attr: { type: "text" } });
    box.addEventListener("mousedown", (evt) => {
      if (evt.target === box || evt.target === this.chipsEl) {
        evt.preventDefault();
        this.input.focus();
      }
    });
    this.input.addEventListener("keydown", (evt) => {
      if (evt.isComposing || evt.defaultPrevented) return;
      if ((evt.key === "Enter" && !evt.ctrlKey && !evt.metaKey) || evt.key === ",") {
        if (!this.input.value.trim()) {
          if (evt.key === ",") evt.preventDefault();
          return;
        }
        evt.preventDefault();
        this.add(this.input.value);
      } else if (evt.key === "Backspace" && this.input.value === "" && this.items.length) {
        evt.preventDefault();
        this.items.pop();
        this.paint();
      }
    });
    // Text pasted with commas becomes several chips.
    this.input.addEventListener("input", () => {
      if (!/[,、\n]/.test(this.input.value)) return;
      const parts = this.input.value.split(/[,、\n]/);
      const last = parts.pop() ?? "";
      for (const p of parts) this.add(p, false);
      this.input.value = last;
    });
    if (field.candidates.length) new ValueSuggest(app, this.input, field, () => this.items, (v) => this.add(v));
    this.paint();
  }

  private clean(text: string): string {
    const t = text.trim();
    return this.field.kind === "tags" ? t.replace(/^#+/, "") : t;
  }

  private add(text: string, clear = true): void {
    const item = this.clean(text);
    if (item && !this.items.includes(item)) this.items.push(item);
    if (clear) this.input.value = "";
    this.paint();
  }

  private paint(): void {
    this.chipsEl.empty();
    this.items.forEach((item, i) => {
      const chip = this.chipsEl.createSpan({ cls: "note-kind-manager-chip" });
      chip.createSpan({ text: item });
      const remove = chip.createSpan({ cls: "note-kind-manager-chip-remove", attr: { "aria-label": "×" } });
      setIcon(remove, "x");
      remove.addEventListener("mousedown", (evt) => {
        evt.preventDefault();
        this.items.splice(i, 1);
        this.paint();
        this.input.focus();
      });
    });
  }

  /** The chips, and any text still being typed, as list text for parseInput. */
  read(): string {
    return [...this.items, this.clean(this.input.value)].filter(Boolean).join(", ");
  }
}

/** The text a datetime property is shown as in a datetime-local input, and back. */
const toLocalInput = (v: string) => v.replace(" ", "T").slice(0, 16);

/**
 * A form for one note's properties: the kind's fields in the template's order, each with an input
 * suited to its type and suggestions from notes of the same kind. Saving writes every field of
 * the kind, so a note missing one gains it.
 */
export class PropertyForm extends Modal {
  private readonly inputs: { field: FormField; read: () => string | boolean }[] = [];

  constructor(
    app: App,
    private readonly s: Strings,
    private readonly file: TFile,
    private readonly noteKind: NoteKind,
    private readonly fields: FormField[],
  ) {
    super(app);
  }

  onOpen(): void {
    const { s, contentEl } = this;
    this.setTitle(s.formTitle(this.noteKind.name || this.noteKind.folder, this.file.basename));
    contentEl.addClass("note-kind-manager-form");
    const current = this.app.metadataCache.getFileCache(this.file)?.frontmatter ?? {};

    for (const field of this.fields) {
      const has = Object.prototype.hasOwnProperty.call(current, field.key);
      const value = has ? current[field.key] : field.default;
      const setting = new Setting(contentEl).setName(field.key);
      if (field.computed) {
        setting.setDesc(s.autoFilled).setDisabled(true);
        setting.controlEl.createSpan({ cls: "note-kind-manager-computed", text: has ? formatValue(value) : "" });
        continue;
      }
      if (field.fixed) {
        setting.setDesc(s.kindField);
        const shown = formatValue(value);
        setting.controlEl.createSpan({ cls: "note-kind-manager-computed", text: shown });
        // Written as it is, so a note without it gains it from the template.
        this.inputs.push({ field, read: () => shown });
        continue;
      }
      if (!field.defined) setting.setDesc(s.notInDefinition);
      else if (!has) setting.setDesc(s.fromDefinition);

      if (field.kind === "checkbox") {
        let on = value === true;
        setting.addToggle((t) => t.setValue(on).onChange((v) => (on = v)));
        this.inputs.push({ field, read: () => on });
        continue;
      }
      if (field.kind === "list" || field.kind === "tags") {
        const items = (Array.isArray(value) ? value : value === null || value === undefined || value === "" ? [] : [value]).map((v) => String(v));
        const chips = new ChipInput(this.app, setting.controlEl, field, items.map((v) => (field.kind === "tags" ? v.replace(/^#+/, "") : v)));
        this.inputs.push({ field, read: () => chips.read() });
        continue;
      }
      setting.addText((t) => {
        const input = t.inputEl;
        input.addClass("note-kind-manager-input");
        const text = formatValue(value);
        if (field.kind === "date") {
          input.type = "date";
          t.setValue(text.slice(0, 10));
        } else if (field.kind === "datetime") {
          input.type = "datetime-local";
          t.setValue(toLocalInput(text));
        } else {
          if (field.kind === "number") input.inputMode = "decimal";
          t.setValue(text);
          if (field.candidates.length) new ValueSuggest(this.app, input, field);
        }
        this.inputs.push({ field, read: () => input.value });
      });
    }

    const footer = contentEl.createDiv({ cls: "modal-button-container" });
    footer.createSpan({ cls: "note-kind-manager-hint", text: s.saveHint });
    footer.createEl("button", { text: s.cancel }).addEventListener("click", () => this.close());
    footer.createEl("button", { cls: "mod-cta", text: s.save }).addEventListener("click", () => void this.save());

    contentEl.addEventListener("keydown", (evt) => {
      if (evt.key !== "Enter" || evt.isComposing || evt.defaultPrevented) return;
      const target = evt.target as HTMLElement;
      if (evt.ctrlKey || evt.metaKey) {
        evt.preventDefault();
        return void this.save();
      }
      if (target.tagName !== "INPUT") return;
      // Enter moves on, as in a paper form; from the last field it saves.
      const all = Array.from(contentEl.querySelectorAll<HTMLInputElement>("input.note-kind-manager-input"));
      const i = all.indexOf(target as HTMLInputElement);
      evt.preventDefault();
      if (i >= 0 && i < all.length - 1) all[i + 1].focus();
      else void this.save();
    });
    contentEl.querySelector<HTMLInputElement>("input.note-kind-manager-input")?.focus();
  }

  /** Writes the fields that changed, and every field the note does not have yet. */
  private async save(): Promise<void> {
    const values = new Map<string, unknown>();
    for (const { field, read } of this.inputs) {
      const raw = read();
      if (typeof raw === "boolean") {
        values.set(field.key, raw);
        continue;
      }
      // A datetime-local input gives 2026-12-19T09:30; properties keep that form.
      const parsed = parseInput(raw, field.kind);
      if (!parsed.ok) {
        new Notice(parsed.reason === "number" ? this.s.badNumber(field.key) : this.s.badCheckbox(field.key));
        return;
      }
      values.set(field.key, parsed.value);
    }
    let changed = 0;
    await this.app.fileManager.processFrontMatter(this.file, (fm: Record<string, unknown>) => {
      for (const [key, value] of values) {
        const has = Object.prototype.hasOwnProperty.call(fm, key);
        if (has && JSON.stringify(fm[key] ?? null) === JSON.stringify(value ?? null)) continue;
        fm[key] = value;
        changed++;
      }
    });
    new Notice(this.s.saved(changed));
    this.close();
  }
}
