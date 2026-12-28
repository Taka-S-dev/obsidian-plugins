import { AbstractInputSuggest, getLanguage, Notice, parseYaml, Plugin, PluginSettingTab, Setting, TFile, TFolder, type App, type TAbstractFile } from "obsidian";
import { PropertyForm, type FormField } from "./form.ts";
import { stringsFor, type Strings } from "./i18n.ts";
import { baseForKind, baseUsesKind, cleanPath, compare, fieldsOf, frontmatterOf, kindOfNote, kindValue, loadSettings, unregisteredValues, type Field, type NoteKind, type Settings } from "./kinds.ts";
import { OVERVIEW_TYPE, OverviewView } from "./overview.ts";
import { noticeWithButton, SyncModal } from "./sync.ts";
import { kindOf, type Kind } from "./values.ts";

/** How long after a note is made the form still waits for its properties to arrive. */
const CREATE_WAIT_MS = 15_000;
/** How long a template must stay unchanged before its notes are checked; typing saves often. */
const TEMPLATE_SETTLE_MS = 3_000;

/**
 * Fills in a note's properties from a form. Each kind of note is a folder tied to a template, and
 * the template's front matter defines the kind's properties; the form offers them in order, with
 * values other notes of the kind already use. A note names its kind with the kind property (the
 * value its template gives it), wherever it is; a note without it takes its folder's kind.
 */
export default class NoteKindManager extends Plugin {
  s!: Strings;
  settings: Settings = loadSettings(null);
  /** A kind just added from the overview, which the settings point out until it has a template. */
  justAdded: string | null = null;
  /** Each kind's fields, by template path, read when the plugin starts and when a template changes. */
  private definitions = new Map<string, Field[] | null>();
  /** New notes waiting for their first properties, by path, with when they were made. */
  private pending = new Map<string, number>();
  /** By template path: a check waiting for the template to settle. */
  private settleTimers = new Map<string, number>();
  /** By template path: what the last notice said was missing, so the same one is not shown again. */
  private lastNotified = new Map<string, string>();

  async onload(): Promise<void> {
    this.s = stringsFor(getLanguage());
    this.settings = loadSettings(await this.loadData());
    this.addSettingTab(new AssistSettingTab(this.app, this));

    this.registerView(
      OVERVIEW_TYPE,
      (leaf) =>
        new OverviewView(leaf, {
          s: this.s,
          kinds: () => this.settings.kinds,
          kindOf: (f) => this.kindOf(f),
          notesOfKind: (k) => this.notesOfKind(k),
          readDefinition: (k) => this.readDefinition(k),
          openForm: (f, explain) => this.openForm(f, explain),
          addMissing: async (k, key) => {
            if (!(await this.checkKind(k, true, key))) new Notice(this.s.syncNothing);
          },
          unregistered: () => this.unregistered(),
          basesOf: (k) => this.basesOf(k),
          createBase: (k) => this.createBase(k),
          registerKind: (v) => this.registerKind(v),
        }),
    );
    // Listed in the page preview settings, where the need for Ctrl can be turned off as elsewhere.
    this.registerHoverLinkSource(OVERVIEW_TYPE, { display: this.s.overview.title, defaultMod: true });
    this.addRibbonIcon("list-checks", this.s.overview.open, () => void this.openOverview());
    this.addCommand({ id: "overview", name: this.s.overview.open, callback: () => void this.openOverview() });

    this.addCommand({
      id: "fill-in",
      name: this.s.command,
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.openForm(file, true);
        return true;
      },
    });
    this.addCommand({
      id: "sync",
      name: this.s.syncCommand,
      callback: () => void this.syncCommand(),
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || !this.kindOf(file)) return;
        menu.addItem((item) => item.setTitle(this.s.menu).setIcon("list-checks").onClick(() => void this.openForm(file, true)));
      }),
    );

    // A new note is filled in once its properties arrive: a template may write them a moment after
    // the note is made, and asks for its name first. Files found while the vault loads are not new.
    this.app.workspace.onLayoutReady(() => {
      void this.readDefinitions();
      // Any new note is watched, since one made from a kind's template anywhere in the vault is of
      // that kind once its properties say so.
      this.registerEvent(
        this.app.vault.on("create", (file) => {
          if (this.settings.openOnCreate && file instanceof TFile && file.extension === "md") this.pending.set(file.path, Date.now());
        }),
      );
      // Editing a kind's template: once it settles, its notes are checked for properties it gained.
      this.registerEvent(
        this.app.vault.on("modify", (file) => {
          const noteKind = this.settings.kinds.find((k) => k.template === file.path);
          if (!noteKind) return;
          window.clearTimeout(this.settleTimers.get(file.path));
          this.settleTimers.set(
            file.path,
            window.setTimeout(() => {
              this.settleTimers.delete(file.path);
              void this.readDefinition(noteKind).then(() => this.checkKind(noteKind, false));
            }, TEMPLATE_SETTLE_MS),
          );
        }),
      );
      this.registerEvent(
        this.app.vault.on("rename", (file, oldPath) => {
          const at = this.pending.get(oldPath);
          if (at === undefined) return;
          this.pending.delete(oldPath);
          this.pending.set(file.path, at);
        }),
      );
      this.registerEvent(
        this.app.metadataCache.on("changed", (file, _data, cache) => {
          const at = this.pending.get(file.path);
          if (at === undefined) return;
          if (Date.now() - at > CREATE_WAIT_MS) return void this.pending.delete(file.path);
          if (!cache.frontmatter) return;
          this.pending.delete(file.path);
          if (this.kindOf(file)) void this.openForm(file, false);
        }),
      );
    });
  }

  onunload(): void {
    for (const t of this.settleTimers.values()) window.clearTimeout(t);
  }

  /** Shows the overview, in the tab it is already in or a new one. */
  async openOverview(): Promise<void> {
    const open = this.app.workspace.getLeavesOfType(OVERVIEW_TYPE)[0];
    const leaf = open ?? this.app.workspace.getLeaf("tab");
    if (!open) await leaf.setViewState({ type: OVERVIEW_TYPE, active: true });
    void this.app.workspace.revealLeaf(leaf);
  }

  /** The value a kind's template gives the kind property. */
  private valueOf(kind: NoteKind): string | null {
    return kindValue(this.definitions.get(kind.template) ?? null, this.settings.kindProperty);
  }

  /** Bases in the vault whose filters pick out the kind by its value. */
  async basesOf(kind: NoteKind): Promise<TFile[]> {
    const value = this.valueOf(kind);
    if (!value) return [];
    const out: TFile[] = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "base") continue;
      if (baseUsesKind(await this.app.vault.cachedRead(f), this.settings.kindProperty, value)) out.push(f);
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Makes a base listing the kind's notes with its properties as columns, in the bases folder (or
   * the kind's folder, or the vault's top), and opens it.
   */
  async createBase(kind: NoteKind): Promise<void> {
    const fields = await this.readDefinition(kind);
    const value = this.valueOf(kind);
    if (!fields || !value) return void new Notice(this.s.baseNeedsValue(this.settings.kindProperty));
    const folder = this.settings.basesFolder || kind.folder;
    if (folder && !this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
    const base = `${folder ? folder + "/" : ""}${kind.name || value}${this.s.baseSuffix}`;
    let path = `${base}.base`;
    for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = `${base} ${i}.base`;
    const file = await this.app.vault.create(path, baseForKind(kind, value, this.settings.kindProperty, fields));
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  /** Kind values notes hold that no set-up kind's template gives. */
  unregistered(): { value: string; files: TFile[] }[] {
    const known = this.settings.kinds.map((k) => kindValue(this.definitions.get(k.template) ?? null, this.settings.kindProperty)).filter((v): v is string => !!v);
    const files = this.app.vault.getMarkdownFiles().filter((f) => !this.settings.kinds.some((k) => k.template === f.path));
    const byPath = new Map(files.map((f) => [f.path, f]));
    return unregisteredValues(
      files.map((f) => ({ path: f.path, frontmatter: this.app.metadataCache.getFileCache(f)?.frontmatter })),
      this.settings.kindProperty,
      known,
    ).map((u) => ({ value: u.value, files: u.paths.map((p) => byPath.get(p)!).filter(Boolean) }));
  }

  /**
   * Adds a kind named after a value to the settings, and opens them so its folder and template can
   * be chosen. The template must give the kind property that value for the notes to join it.
   */
  async registerKind(value: string): Promise<void> {
    if (!this.settings.kinds.some((k) => k.name === value && !k.template)) this.settings.kinds.push({ name: value, folder: "", template: "" });
    this.justAdded = value;
    await this.saveSettings();
    // Not in the public API: opening the settings at this plugin's tab.
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (setting) {
      setting.open();
      setting.openTabById(this.manifest.id);
    } else new Notice(this.s.registerHint(value, this.settings.kindProperty), 10_000);
  }

  /** Reads every kind's template. */
  async readDefinitions(): Promise<void> {
    this.definitions.clear();
    for (const k of this.settings.kinds) await this.readDefinition(k);
  }

  /** Reads a kind's template again, keeping its fields for telling notes' kinds. */
  async readDefinition(noteKind: NoteKind): Promise<Field[] | null> {
    const fields = await this.definition(noteKind);
    this.definitions.set(noteKind.template, fields);
    return fields;
  }

  /** The kind of a note, by its kind property or else its folder. */
  kindOf(file: TFile): NoteKind | null {
    if (file.extension !== "md") return null;
    return kindOfNote(file.path, this.app.metadataCache.getFileCache(file)?.frontmatter, this.settings.kinds, this.settings.kindProperty, (k) =>
      kindValue(this.definitions.get(k.template) ?? null, this.settings.kindProperty),
    );
  }

  /**
   * Compares a kind's notes with its template. With properties to add, `ask` opens the list at
   * once; otherwise a notice offers it, once for each new difference.
   */
  async checkKind(noteKind: NoteKind, ask: boolean, onlyKey?: string): Promise<boolean> {
    const fields = await this.readDefinition(noteKind);
    if (!fields) return false;
    const notes = this.notesOfKind(noteKind);
    const compared = compare(
      fields,
      notes.map((n) => this.app.metadataCache.getFileCache(n)?.frontmatter ?? {}),
    );
    // From one property's row in the overview, only that property is offered.
    const missing = onlyKey ? compared.missing.filter((m) => m.key === onlyKey) : compared.missing;
    const extra = onlyKey ? [] : compared.extra;
    if (!missing.length) {
      this.lastNotified.delete(noteKind.template);
      return false;
    }
    const open = () => new SyncModal(this.app, this.s, noteKind, notes, missing, extra).open();
    if (ask) {
      open();
      return true;
    }
    const said = JSON.stringify(missing.map((m) => [m.key, m.count]));
    if (this.lastNotified.get(noteKind.template) === said) return true;
    this.lastNotified.set(noteKind.template, said);
    const name = noteKind.name || noteKind.folder;
    noticeWithButton(this.s.syncNotice(name, missing.map((m) => `${m.key} (${m.count})`).join(", ")), this.s.syncOpen, open);
    return true;
  }

  /** The command: the open note's kind, or every kind, checked one by one. */
  private async syncCommand(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    const own = file ? this.kindOf(file) : null;
    const kinds = own ? [own] : this.settings.kinds.filter((k) => k.folder && k.template);
    for (const k of kinds) if (await this.checkKind(k, true)) return;
    new Notice(this.s.syncNothing);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    await this.readDefinitions();
    for (const leaf of this.app.workspace.getLeavesOfType(OVERVIEW_TYPE)) if (leaf.view instanceof OverviewView) leaf.view.redrawSoon();
  }

  /** The kind's fields from its template, in order, or null when the template has none. */
  private async definition(noteKind: NoteKind): Promise<ReturnType<typeof fieldsOf> | null> {
    const template = this.app.vault.getAbstractFileByPath(noteKind.template);
    if (!(template instanceof TFile)) return null;
    const yaml = frontmatterOf(await this.app.vault.cachedRead(template));
    if (yaml === null) return null;
    try {
      const fields = fieldsOf(parseYaml(yaml));
      return fields.length ? fields : null;
    } catch {
      return null;
    }
  }

  /** Notes of the same kind, whose values are suggested. */
  notesOfKind(noteKind: NoteKind): TFile[] {
    return this.app.vault.getMarkdownFiles().filter((f) => this.kindOf(f) === noteKind);
  }

  private kind(key: string, sample: unknown): Kind {
    // Not in the public API: the type Obsidian assigned to the property, as its properties panel shows.
    const types = (this.app as unknown as { metadataTypeManager?: { getPropertyInfo?: (name: string) => { widget?: string } | undefined } }).metadataTypeManager;
    const widget = types?.getPropertyInfo?.(key.toLowerCase())?.widget ?? types?.getPropertyInfo?.(key)?.widget;
    if (widget) return kindOf(widget);
    if (Array.isArray(sample)) return "list";
    if (typeof sample === "boolean") return "checkbox";
    if (typeof sample === "number") return "number";
    return "text";
  }

  /** Opens the form on a note; `explain` says why when the note is not of a kind. */
  async openForm(file: TFile, explain: boolean): Promise<void> {
    const noteKind = this.kindOf(file);
    if (!noteKind) return void (explain && new Notice(this.s.noKind));
    const defined = await this.readDefinition(noteKind);
    if (!defined) return void (explain && new Notice(this.s.noTemplate(noteKind.template)));

    const notes = this.notesOfKind(noteKind).filter((f) => f !== file);
    const current = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const extra = Object.keys(current)
      .filter((k) => !defined.some((f) => f.key === k))
      .map((key) => ({ key, default: null, computed: false }));

    const fields: FormField[] = [...defined.map((f) => ({ ...f, defined: true })), ...extra.map((f) => ({ ...f, defined: false }))].map((f) => {
      const values: unknown[] = [];
      for (const n of notes) {
        const v = this.app.metadataCache.getFileCache(n)?.frontmatter?.[f.key];
        if (Array.isArray(v)) values.push(...v);
        else values.push(v);
      }
      const kind = this.kind(f.key, current[f.key] ?? f.default);
      const candidates = values
        .filter((v) => v !== null && v !== undefined && typeof v !== "object")
        .map((v) => (kind === "tags" ? String(v).replace(/^#/, "") : String(v)));
      return { ...f, kind, candidates, fixed: f.key === this.settings.kindProperty };
    });
    new PropertyForm(this.app, this.s, file, noteKind, fields).open();
  }
}

/** Suggests vault folders or Markdown files for a settings field. */
class PathSuggest extends AbstractInputSuggest<string> {
  constructor(app: App, private readonly input: HTMLInputElement, private readonly folders: boolean) {
    super(app, input);
  }
  protected getSuggestions(query: string): string[] {
    const q = query.toLowerCase();
    return this.app.vault
      .getAllLoadedFiles()
      .filter((f: TAbstractFile) => (this.folders ? f instanceof TFolder && !f.isRoot() : f instanceof TFile && f.extension === "md"))
      .map((f) => f.path)
      .filter((p) => p.toLowerCase().includes(q))
      .sort()
      .slice(0, 50);
  }
  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }
  selectSuggestion(value: string): void {
    this.setValue(value);
    this.input.dispatchEvent(new Event("input"));
    this.close();
  }
}

class AssistSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: NoteKindManager) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl, plugin } = this;
    const s = plugin.s.settings;
    containerEl.empty();
    new Setting(containerEl).setName(s.openOnCreate).setDesc(s.openOnCreateDesc).addToggle((t) =>
      t.setValue(plugin.settings.openOnCreate).onChange(async (v) => {
        plugin.settings.openOnCreate = v;
        await plugin.saveSettings();
      }),
    );
    new Setting(containerEl).setName(s.kindProperty).setDesc(s.kindPropertyDesc).addText((t) =>
      t.setPlaceholder("note_type").setValue(plugin.settings.kindProperty).onChange(async (v) => {
        plugin.settings.kindProperty = v.trim() || "note_type";
        await plugin.saveSettings();
      }),
    );
    new Setting(containerEl).setName(s.basesFolder).setDesc(s.basesFolderDesc).addText((t) => {
      t.setPlaceholder(s.basesFolderPlaceholder).setValue(plugin.settings.basesFolder).onChange(async (v) => {
        plugin.settings.basesFolder = cleanPath(v);
        await plugin.saveSettings();
      });
      new PathSuggest(this.app, t.inputEl, true);
    });
    new Setting(containerEl).setName(s.kinds).setDesc(s.kindsDesc).setHeading();
    const added = plugin.justAdded;
    if (added && plugin.settings.kinds.some((k) => k.name === added && !k.template)) {
      containerEl.createDiv({ cls: "note-kind-manager-hint-box", text: plugin.s.registerHint(added, plugin.settings.kindProperty) });
    } else plugin.justAdded = null;

    plugin.settings.kinds.forEach((k, i) => {
      const row = new Setting(containerEl).setClass("note-kind-manager-kind");
      if (added && k.name === added && !k.template) row.settingEl.addClass("is-just-added");
      const text = (placeholder: string, value: string, set: (v: string) => void, paths?: "folder" | "file") =>
        row.addText((t) => {
          t.setPlaceholder(placeholder).setValue(value).onChange(async (v) => {
            set(paths ? cleanPath(v) : v.trim());
            await plugin.saveSettings();
          });
          if (paths) new PathSuggest(this.app, t.inputEl, paths === "folder");
        });
      text(s.name, k.name, (v) => (k.name = v));
      text(s.folder, k.folder, (v) => (k.folder = v), "folder");
      text(s.template, k.template, (v) => (k.template = v), "file");
      row.addExtraButton((b) =>
        b.setIcon("trash").setTooltip(s.remove).onClick(async () => {
          plugin.settings.kinds.splice(i, 1);
          await plugin.saveSettings();
          this.display();
        }),
      );
    });
    new Setting(containerEl).addButton((b) =>
      b.setButtonText(s.add).onClick(async () => {
        plugin.settings.kinds.push({ name: "", folder: "", template: "" });
        await plugin.saveSettings();
        this.display();
      }),
    );
  }
}
