import { AbstractInputSuggest, App, PluginSettingTab, Setting } from "obsidian";
import { parseSlots } from "./checks.ts";
import type Secretary from "./main";
import { PathSuggest } from "./path-suggest.ts";
import { matchPaths, queueDirLabel } from "./paths.ts";
import { loadScheduled, type ScheduledNote } from "./scheduled-notes.ts";
import { hm } from "./time.ts";

export interface SecretarySettings {
  /** Empty means the default for the interface language (Strings.defaultInboxPath). */
  inboxPath: string;
  /** Empty means the default for the interface language (Strings.defaultRemindersPath). */
  remindersPath: string;
  /** Folder for files attached to reminders; empty means one next to the reminders note. */
  attachmentsFolder: string;
  /** Empty means defaultQueueDir(). */
  queueDir: string;
  summaryTimes: string[];
  /** Watch Tasks plugin due dates (📅) across the vault. */
  tasksEnabled: boolean;
  /** Folder in the vault to watch for due dates; empty means the whole vault. */
  tasksFolder: string;
  desktopNotify: boolean;
  /** Bring the Obsidian window to the front when a reminder is due. */
  reminderFront: boolean;
  /** Play a short sound when a reminder is due. */
  reminderSound: boolean;
  /** Notes made from a template on a day of the week at a set time. */
  scheduledNotes: ScheduledNote[];
}

export const DEFAULT_SETTINGS: SecretarySettings = {
  inboxPath: "",
  remindersPath: "",
  attachmentsFolder: "",
  queueDir: "",
  summaryTimes: ["09:00", "16:30"],
  tasksEnabled: true,
  tasksFolder: "",
  desktopNotify: true,
  reminderFront: true,
  reminderSound: true,
  scheduledNotes: [],
};

/** Saved data over defaults. Unknown or mistyped keys are dropped. */
export function mergeSettings(saved: unknown): SecretarySettings {
  const merged: SecretarySettings = { ...DEFAULT_SETTINGS, summaryTimes: [...DEFAULT_SETTINGS.summaryTimes], scheduledNotes: [] };
  if (saved === null || typeof saved !== "object") return merged;
  const data = saved as Record<string, unknown>;
  const target = merged as unknown as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (key === "summaryTimes" || key === "scheduledNotes") continue;
    if (typeof data[key] === typeof target[key]) target[key] = data[key];
  }
  merged.inboxPath = merged.inboxPath.trim();
  merged.remindersPath = merged.remindersPath.trim();
  merged.attachmentsFolder = merged.attachmentsFolder.trim().replace(/^\/+|\/+$/g, "");
  merged.queueDir = merged.queueDir.trim();
  merged.tasksFolder = merged.tasksFolder.trim().replace(/^\/+|\/+$/g, "");
  if (Array.isArray(data.summaryTimes)) merged.summaryTimes = parseSlots(data.summaryTimes.join(","));
  merged.scheduledNotes = loadScheduled(data.scheduledNotes);
  return merged;
}

export class SecretarySettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: Secretary) {
    super(app, plugin);
  }

  hide(): void {
    void this.plugin.applyQueueDir();
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    const strings = this.plugin.s;
    const t = strings.settings;
    const save = () => this.plugin.saveSettings();

    new Setting(containerEl)
      .setName(t.inboxPath)
      .setDesc(t.inboxPathDesc(strings.defaultInboxPath))
      .addText((c) =>
        {
          c.setPlaceholder(strings.defaultInboxPath).setValue(s.inboxPath).onChange(async (v) => {
            s.inboxPath = v.trim();
            await save();
          });
          new PathSuggest(this.app, c.inputEl, strings.defaultInboxPath);
        },
      );

    new Setting(containerEl)
      .setName(t.remindersPath)
      .setDesc(t.remindersPathDesc(strings.defaultRemindersPath))
      .addText((c) =>
        {
          c.setPlaceholder(strings.defaultRemindersPath).setValue(s.remindersPath).onChange(async (v) => {
            s.remindersPath = v.trim();
            await save();
          });
          new PathSuggest(this.app, c.inputEl, strings.defaultRemindersPath);
        },
      );

    new Setting(containerEl)
      .setName(t.attachmentsFolder)
      .setDesc(t.attachmentsFolderDesc(this.plugin.defaultAttachmentsFolder()))
      .addText((c) => {
        c.setPlaceholder(this.plugin.defaultAttachmentsFolder()).setValue(s.attachmentsFolder).onChange(async (v) => {
          s.attachmentsFolder = v.trim().replace(/^\/+|\/+$/g, "");
          await save();
        });
        new PathSuggest(this.app, c.inputEl);
      });

    new Setting(containerEl)
      .setName(t.queueDir)
      // Shown as %LOCALAPPDATA%, so the user's own folder name stays out of screenshots.
      .setDesc(t.queueDirDesc(queueDirLabel(process.env)))
      .addText((c) =>
        {
          c.setPlaceholder(queueDirLabel(process.env)).setValue(s.queueDir).onChange(async (v) => {
            s.queueDir = v.trim();
            await save();
          });
          // Used once the field is left (or Enter is pressed), not while the path is half typed.
          c.inputEl.addEventListener("blur", () => void this.plugin.applyQueueDir());
          c.inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter") void this.plugin.applyQueueDir();
          });
        },
      );

    new Setting(containerEl)
      .setName(t.summaryTimes)
      .setDesc(t.summaryTimesDesc)
      .addText((c) =>
        c.setPlaceholder("09:00, 16:30").setValue(s.summaryTimes.join(", ")).onChange(async (v) => {
          s.summaryTimes = parseSlots(v);
          await save();
        }),
      );

    new Setting(containerEl)
      .setName(t.tasksEnabled)
      .setDesc(t.tasksEnabledDesc)
      .addToggle((c) => c.setValue(s.tasksEnabled).onChange(async (v) => { s.tasksEnabled = v; await save(); }));

    new Setting(containerEl)
      .setName(t.tasksFolder)
      .setDesc(t.tasksFolderDesc)
      .addText((c) =>
        {
          c.setValue(s.tasksFolder).onChange(async (v) => {
            s.tasksFolder = v.trim().replace(/^\/+|\/+$/g, "");
            await save();
          });
          new PathSuggest(this.app, c.inputEl);
        },
      );

    new Setting(containerEl)
      .setName(t.desktopNotify)
      .setDesc(t.desktopNotifyDesc)
      .addToggle((c) => c.setValue(s.desktopNotify).onChange(async (v) => { s.desktopNotify = v; await save(); }));

    new Setting(containerEl)
      .setName(t.reminderFront)
      .setDesc(t.reminderFrontDesc)
      .addToggle((c) => c.setValue(s.reminderFront).onChange(async (v) => { s.reminderFront = v; await save(); }));

    new Setting(containerEl)
      .setName(t.reminderSound)
      .setDesc(t.reminderSoundDesc)
      .addToggle((c) => c.setValue(s.reminderSound).onChange(async (v) => { s.reminderSound = v; await save(); }));

    this.scheduledSection(containerEl);
  }

  /** Each scheduled note on its own rows: the template, the day and time, then the note it makes. */
  private scheduledSection(containerEl: HTMLElement): void {
    const s = this.plugin.settings;
    const t = this.plugin.s.scheduled;
    const save = () => this.plugin.saveSettings();
    new Setting(containerEl).setName(t.heading).setDesc(t.desc).setHeading();
    s.scheduledNotes.forEach((entry, i) => {
      // Under the note's path: when and where the next one is made, as the fields change.
      let preview: HTMLElement | null = null;
      const refresh = () => {
        if (!preview) return;
        const next = this.plugin.nextScheduled(entry);
        preview.toggleClass("is-invalid", next === null);
        if (!next) return void preview.setText(t.badTime);
        const when = next.at <= new Date() ? t.now : `${next.at.getMonth() + 1}/${next.at.getDate()} ${t.weekdays[next.at.getDay()]} ${hm(next.at)}`;
        preview.setText(next.path ? t.next(when, next.path) : t.nextByTemplate(when));
      };
      new Setting(containerEl)
        .setName(t.template)
        .addText((c) => {
          c.setValue(entry.template).onChange(async (v) => {
            entry.template = v.trim();
            await save();
          });
          new FileSuggest(this.app, c.inputEl);
        })
        .addDropdown((c) => {
          t.weekdays.forEach((name, d) => c.addOption(String(d), name));
          c.setValue(String(entry.weekday)).onChange(async (v) => {
            entry.weekday = Number(v);
            refresh();
            await save();
          });
        })
        .addText((c) => {
          c.inputEl.type = "time";
          c.setPlaceholder(t.time).setValue(entry.time).onChange(async (v) => {
            entry.time = v.trim();
            refresh();
            await save();
          });
        })
        .addExtraButton((c) =>
          c.setIcon("trash").setTooltip(t.remove).onClick(async () => {
            s.scheduledNotes.splice(i, 1);
            await save();
            this.display();
          }),
        );
      const noteRow = new Setting(containerEl)
        .setName(t.note)
        .setDesc(t.noteDesc)
        .setClass("secretary-scheduled-note")
        .addText((c) =>
          c.setPlaceholder("Weekly/{{GGGG-[W]WW}}").setValue(entry.note).onChange(async (v) => {
            entry.note = v.trim();
            refresh();
            await save();
          }),
        );
      preview = noteRow.descEl.createDiv({ cls: "secretary-line-preview" });
      refresh();
    });
    new Setting(containerEl).addButton((c) =>
      c.setButtonText(t.add).onClick(async () => {
        s.scheduledNotes.push({ template: "", weekday: 0, time: "20:00", note: "" });
        await save();
        this.display();
      }),
    );
  }
}

/** Suggests Markdown files in the vault as a path is typed, for a template field. */
class FileSuggest extends AbstractInputSuggest<string> {
  constructor(
    app: App,
    private field: HTMLInputElement,
  ) {
    super(app, field);
  }

  protected getSuggestions(query: string): string[] {
    return matchPaths(this.app.vault.getMarkdownFiles().map((f) => f.path), query, 30);
  }

  renderSuggestion(path: string, el: HTMLElement): void {
    el.setText(path);
  }

  selectSuggestion(path: string): void {
    this.setValue(path);
    // The field's onChange listens for input events; setValue alone does not send one.
    this.field.dispatchEvent(new Event("input"));
    this.close();
  }
}
