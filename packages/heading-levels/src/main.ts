import type { Extension } from "@codemirror/state";
import { App, ColorComponent, DropdownComponent, ExtraButtonComponent, getLanguage, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile, type MarkdownPostProcessorContext } from "obsidian";
import { indentExtension } from "./editor.ts";
import { stringsFor, type Strings } from "./i18n.ts";
import {
  buildCss,
  classesOf,
  defaultSettings,
  depthClass,
  depthsOf,
  findHeadings,
  LEVELS,
  loadSettings,
  MAX_DEPTH,
  MAX_INDENT,
  NARROW_PX,
  OFF_CLASS,
  suggestedLevels,
  withClass,
  type Color,
  type Level,
  type Settings,
  type Underline,
  type Weight,
} from "./levels.ts";

const STYLE_ID = "heading-levels-style";
/** How long after the last change the settings are written. */
const SAVE_DELAY_MS = 500;
const DEPTH_CLASSES = Array.from({ length: MAX_DEPTH }, (_, i) => depthClass(i + 1)!);

/**
 * Indents the text under each heading by its level, in the editor and in reading view, and draws
 * each level's headings with the size, weight, colour and underline chosen in the settings.
 */
export default class HeadingLevels extends Plugin {
  s!: Strings;
  settings: Settings = defaultSettings();
  /** Given to Obsidian once; its contents are swapped when a setting the editor reads changes. */
  private editorExtension: Extension[] = [];
  private styles = new Set<HTMLStyleElement>();
  /** The last reading-view text and its depths, as every block of one note asks about the same text. */
  private lastText = "";
  private lastDepths: number[] = [];
  /** By note: the levels of its headings, in order, when its reading view was last drawn. */
  private shapes = new Map<string, string>();
  private rerenderQueued = new Set<string>();
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    this.s = stringsFor(getLanguage());
    this.settings = loadSettings(await this.loadData());

    this.editorExtension.push(indentExtension(this.settings.fromTop));
    this.registerEditorExtension(this.editorExtension);
    this.registerMarkdownPostProcessor((el, ctx) => this.indentBlock(el, ctx));

    this.addStyle(document);
    // A popout window has a document of its own, which needs the stylesheet too.
    this.registerEvent(this.app.workspace.on("window-open", (win) => this.addStyle(win.doc)));
    this.registerEvent(this.app.workspace.on("window-close", (win) => this.dropStyle(win.doc)));

    this.addCommand({
      id: "toggle-indent",
      name: this.s.commands.toggleIndent,
      callback: () => {
        this.update((s) => (s.indenting = !s.indenting));
        new Notice(this.settings.indenting ? this.s.commands.indentOn : this.s.commands.indentOff);
      },
    });
    this.addCommand({
      id: "toggle-note",
      name: this.s.commands.toggleNote,
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.toggleNote(file);
        return true;
      },
    });

    this.addSettingTab(new HeadingLevelsSettingTab(this.app, this));
  }

  /** Turns the plugin off for one note, or back on, through the note's cssclasses property. */
  private async toggleNote(file: TFile): Promise<void> {
    let off = false;
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      off = !classesOf(fm.cssclasses).includes(OFF_CLASS);
      const next = withClass(fm.cssclasses, OFF_CLASS, off);
      if (next) fm.cssclasses = next;
      else delete fm.cssclasses;
    });
    new Notice(off ? this.s.commands.noteOff(file.basename) : this.s.commands.noteOn(file.basename));
  }

  onunload(): void {
    for (const el of this.styles) el.remove();
    this.styles.clear();
    // A change made just before is not lost.
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      void this.saveData(this.settings);
    }
  }

  private addStyle(doc: Document): void {
    if (doc.getElementById(STYLE_ID)) return;
    const el = doc.head.createEl("style", { attr: { id: STYLE_ID } });
    el.textContent = buildCss(this.settings);
    this.styles.add(el);
  }

  private dropStyle(doc: Document): void {
    for (const el of this.styles) if (el.ownerDocument === doc) this.styles.delete(el);
  }

  /**
   * A block of reading view: its class for how deep it sits, from the headings of the whole note.
   * The note's text comes with the block, so blocks scrolled out of view, which reading view does
   * not draw, are counted all the same.
   */
  private indentBlock(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    const info = ctx.getSectionInfo(el);
    if (!info) return;
    if (info.text !== this.lastText) {
      const headings = findHeadings(info.text);
      this.lastText = info.text;
      this.lastDepths = depthsOf(headings, info.text.split(/\r?\n/).length, this.settings.fromTop);
      this.noteShape(ctx.sourcePath, headings.map((h) => h.level).join(""));
    }
    // A block drawn again may be the same element, with the class it had before.
    const cls = depthClass(this.lastDepths[info.lineStart] ?? 0);
    for (const c of DEPTH_CLASSES) if (c !== cls) el.removeClass(c);
    if (cls) el.addClass(cls);
  }

  /**
   * Reading view draws again only the blocks whose text changed. When a heading is added, removed
   * or changes level, blocks below it that were not drawn again would keep their old depth, so the
   * whole note is drawn again, once.
   */
  private noteShape(path: string, shape: string): void {
    const before = this.shapes.get(path);
    this.shapes.set(path, shape);
    if (before === undefined || before === shape || this.rerenderQueued.has(path)) return;
    this.rerenderQueued.add(path);
    window.setTimeout(() => {
      this.rerenderQueued.delete(path);
      this.rerenderReading(path);
    }, 0);
  }

  /** Draws reading view again, for one note or for all. */
  private rerenderReading(path?: string): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || view.getMode() !== "preview") return;
      if (path === undefined || view.file?.path === path) view.previewMode.rerender(true);
    });
  }

  /**
   * Applies a change at once and saves it a moment later, so dragging a slider writes the settings
   * file once, not at every step.
   */
  update(change: (s: Settings) => void): void {
    const fromTop = this.settings.fromTop;
    change(this.settings);
    const css = buildCss(this.settings);
    for (const el of this.styles) el.textContent = css;
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveData(this.settings);
    }, SAVE_DELAY_MS);
    if (this.settings.fromTop !== fromTop) {
      // The editor counts depths in its own state: it is given a new one, and every editor reloads it.
      this.editorExtension.length = 0;
      this.editorExtension.push(indentExtension(this.settings.fromTop));
      this.app.workspace.updateOptions();
      this.lastText = "";
      this.rerenderReading();
    }
  }
}

const SIZES = [0.9, 1, 1.05, 1.15, 1.25, 1.35, 1.5, 1.6, 1.8, 2];

class HeadingLevelsSettingTab extends PluginSettingTab {
  private sample: HTMLElement | null = null;

  constructor(app: App, private plugin: HeadingLevels) {
    super(app, plugin);
  }

  /** Applies a change, and shows it in the sample at the top. */
  private set(change: (s: Settings) => void): void {
    this.plugin.update(change);
    this.drawSample();
  }

  display(): void {
    const { containerEl } = this;
    const p = this.plugin;
    const t = p.s;
    containerEl.empty();

    // The sample stays in view while the settings below it scroll, so each change is seen as it is made.
    const wrap = containerEl.createDiv({ cls: "heading-levels-sample-wrap" });
    wrap.createDiv({ cls: "heading-levels-sample-label", text: t.sample.label });
    this.sample = wrap.createDiv({ cls: "markdown-preview-view markdown-rendered heading-levels-sample" });
    this.drawSample();

    new Setting(containerEl).setName(t.indent.heading).setDesc(t.indent.desc).setHeading();
    new Setting(containerEl)
      .setName(t.indent.on)
      .setDesc(t.indent.onDesc)
      .addToggle((tg) => tg.setValue(p.settings.indenting).onChange((v) => this.set((s) => (s.indenting = v))));
    new Setting(containerEl)
      .setName(t.indent.narrow)
      .setDesc(t.indent.narrowDesc(NARROW_PX))
      .addToggle((tg) => tg.setValue(p.settings.narrowHalf).onChange((v) => this.set((s) => (s.narrowHalf = v))));
    let width = String(p.settings.indents[0]);
    new Setting(containerEl)
      .setName(t.indent.all)
      .setDesc(t.indent.allDesc)
      .addText((tx) => {
        tx.inputEl.type = "number";
        tx.inputEl.min = "0";
        tx.inputEl.max = String(MAX_INDENT);
        tx.inputEl.addClass("heading-levels-number");
        tx.setValue(width).onChange((v) => (width = v));
      })
      .addButton((b) =>
        b.setButtonText(t.indent.allButton).onClick(() => {
          const v = Math.min(Math.max(Math.round(Number(width)) || 0, 0), MAX_INDENT);
          this.set((s) => (s.indents = s.indents.map(() => v)));
          this.display();
        }),
      );
    p.settings.indents.forEach((w, i) => {
      const row = new Setting(containerEl).setName(t.indent.step(i + 1)).setClass("heading-levels-step");
      const value = row.controlEl.createSpan({ cls: "heading-levels-value", text: t.indent.px(w) });
      row.addSlider((sl) =>
        sl
          .setLimits(0, MAX_INDENT, 2)
          .setValue(w)
          .onChange((v) => {
            value.setText(t.indent.px(v));
            this.set((s) => (s.indents[i] = v));
          }),
      );
    });
    new Setting(containerEl)
      .setName(t.indent.fromTop)
      .setDesc(t.indent.fromTopDesc)
      .addToggle((tg) => tg.setValue(p.settings.fromTop).onChange((v) => this.set((s) => (s.fromTop = v))));
    new Setting(containerEl)
      .setName(t.indent.guides)
      .setDesc(t.indent.guidesDesc)
      .addToggle((tg) => tg.setValue(p.settings.guides).onChange((v) => this.set((s) => (s.guides = v))));

    new Setting(containerEl).setName(t.style.heading).setDesc(t.style.desc).setHeading();
    this.styleTable(containerEl);
    new Setting(containerEl)
      .setName(t.style.suggested)
      .setDesc(t.style.suggestedDesc)
      .addButton((b) =>
        b.setButtonText(t.style.apply).onClick(() => {
          this.set((s) => (s.levels = suggestedLevels()));
          this.display();
        }),
      );
    new Setting(containerEl).setName(t.style.reset).addButton((b) =>
      b.setButtonText(t.style.resetButton).onClick(() => {
        this.set((s) => (s.levels = defaultSettings().levels));
        this.display();
      }),
    );

    new Setting(containerEl).setName(t.off.heading).setDesc(t.off.desc(OFF_CLASS)).setHeading();
  }

  /**
   * A few headings and lines of text, drawn as reading view draws a note, with the plugin's classes,
   * so the stylesheet in use shows on them as it does in notes.
   */
  private drawSample(): void {
    const el = this.sample;
    if (!el) return;
    el.empty();
    const lines = this.plugin.s.sample.lines;
    const depths = depthsOf(findHeadings(lines.join("\n")), lines.length, this.plugin.settings.fromTop);
    const section = el.createDiv({ cls: "markdown-preview-section" });
    lines.forEach((line, n) => {
      const block = section.createDiv();
      const cls = depthClass(depths[n]);
      if (cls) block.addClass(cls);
      const h = /^(#{1,6}) (.*)$/.exec(line);
      if (h) block.createEl(`h${h[1].length}` as keyof HTMLElementTagNameMap, { text: h[2] });
      else block.createEl("p", { text: line });
    });
  }

  /** H1 to H6 in rows, with a column each for size, weight, colour and underline, and one to set the row back. */
  private styleTable(containerEl: HTMLElement): void {
    const t = this.plugin.s.style;
    const table = containerEl.createDiv({ cls: "heading-levels-table", attr: { role: "table" } });
    const head = table.createDiv({ cls: "heading-levels-table-row is-head", attr: { role: "row" } });
    for (const label of ["", t.size, t.weight, t.color, t.underline, ""]) head.createDiv({ text: label, attr: { role: "columnheader" } });
    for (const level of LEVELS) this.levelRow(table, level);
  }

  private levelRow(table: HTMLElement, level: Level): void {
    const t = this.plugin.s.style;
    const v = this.plugin.settings.levels[level];
    const set = (change: (l: Settings["levels"][Level]) => void) => this.set((s) => change(s.levels[level]));
    const row = table.createDiv({ cls: "heading-levels-table-row", attr: { role: "row" } });
    row.createDiv({ cls: "heading-levels-level", text: t.level(level), attr: { role: "rowheader" } });
    const cell = (column: string) => row.createDiv({ attr: { role: "cell", "aria-label": `${t.level(level)} ${column}` } });

    const sizes = SIZES.includes(v.size) || v.size === 0 ? SIZES : [...SIZES, v.size].sort((a, b) => a - b);
    new DropdownComponent(cell(t.size))
      .addOption("0", t.theme)
      .addOptions(Object.fromEntries(sizes.map((x) => [String(x), t.sizeTimes(x)])))
      .setValue(String(v.size))
      .onChange((x) => set((l) => (l.size = Number(x))));
    new DropdownComponent(cell(t.weight))
      .addOption("theme", t.theme)
      .addOptions(t.weights)
      .setValue(v.weight)
      .onChange((x) => set((l) => (l.weight = x as Weight)));
    const colorCell = cell(t.color);
    colorCell.addClass("heading-levels-color");
    let picker: HTMLElement | null = null;
    new DropdownComponent(colorCell)
      .addOption("theme", t.theme)
      .addOptions(t.colors)
      .setValue(v.color)
      .onChange((x) => {
        picker?.toggle(x === "custom");
        set((l) => (l.color = x as Color));
      });
    // The picker comes after the choice, and only once "Pick a colour" is chosen.
    new ColorComponent(colorCell).setValue(v.custom).onChange((x) => set((l) => (l.custom = x)));
    picker = colorCell.querySelector<HTMLElement>("input[type=color]");
    picker?.toggle(v.color === "custom");
    new DropdownComponent(cell(t.underline))
      .addOptions(t.underlines)
      .setValue(v.underline)
      .onChange((x) => set((l) => (l.underline = x as Underline)));
    new ExtraButtonComponent(cell(t.resetLevel))
      .setIcon("rotate-ccw")
      .setTooltip(t.resetLevel)
      .onClick(() => {
        set((l) => Object.assign(l, defaultSettings().levels[level]));
        this.display();
      });
  }
}
