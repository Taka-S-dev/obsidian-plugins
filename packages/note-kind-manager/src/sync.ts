import { Modal, Notice, type App, type TFile } from "obsidian";
import type { Strings } from "./i18n.ts";
import type { KeyCount, NoteKind } from "./kinds.ts";
import { formatValue, valueLike } from "./values.ts";

/** One property added to one note, so it can be taken out again. */
interface Added {
  file: TFile;
  key: string;
  value: unknown;
}

/**
 * Adds the template's missing properties to every note of a kind that lacks them, with the
 * template's values. Properties are only added, never removed or changed. Returns what was added.
 */
export async function addMissing(app: App, notes: TFile[], missing: KeyCount[]): Promise<Added[]> {
  const added: Added[] = [];
  for (const file of notes) {
    try {
      await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        for (const m of missing) {
          if (Object.prototype.hasOwnProperty.call(fm, m.key)) continue;
          fm[m.key] = structuredClone(m.default ?? null);
          added.push({ file, key: m.key, value: m.default ?? null });
        }
      });
    } catch (error) {
      console.error(`[note-kind-manager] could not write ${file.path}`, error);
    }
  }
  return added;
}

/** Takes added properties out again, where they still hold the value that was added. */
async function takeOut(app: App, added: Added[]): Promise<number> {
  const byFile = new Map<TFile, Added[]>();
  for (const a of added) byFile.set(a.file, [...(byFile.get(a.file) ?? []), a]);
  let removed = 0;
  for (const [file, list] of byFile) {
    try {
      await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        for (const a of list) {
          if (JSON.stringify(fm[a.key] ?? null) !== JSON.stringify(a.value ?? null)) continue;
          delete fm[a.key];
          removed++;
        }
      });
    } catch (error) {
      console.error(`[note-kind-manager] could not write ${file.path}`, error);
    }
  }
  return removed;
}

/** A notice with a button; it stays until the button is pressed or it is closed. */
export function noticeWithButton(text: string, button: string, onClick: () => void, timeout = 0): Notice {
  const fragment = createFragment((f) => {
    f.createDiv({ text });
    const b = f.createEl("button", { cls: "note-kind-manager-notice-button", text: button });
    b.addEventListener("click", (evt) => {
      evt.stopPropagation();
      notice.hide();
      onClick();
    });
  });
  const notice = new Notice(fragment, timeout);
  return notice;
}

/** Lists what will be added to the notes of a kind, and adds it on OK. */
export class SyncModal extends Modal {
  constructor(
    app: App,
    private readonly s: Strings,
    private readonly noteKind: NoteKind,
    private readonly notes: TFile[],
    private readonly missing: KeyCount[],
    private readonly extra: KeyCount[],
  ) {
    super(app);
  }

  onOpen(): void {
    const { s, contentEl } = this;
    const name = this.noteKind.name || this.noteKind.folder;
    this.setTitle(s.syncTitle(name));
    contentEl.addClass("note-kind-manager-sync");
    contentEl.createEl("p", { text: s.syncLead(this.notes.length) });
    const table = contentEl.createEl("table");
    const head = table.createEl("tr");
    head.createEl("th", { text: s.syncKey });
    head.createEl("th", { text: s.syncCount });
    head.createEl("th", { text: s.syncValue });
    // The value to add can be changed or emptied here: the template's value suits new notes, not
    // always ones written before (a status, say).
    const inputs: { m: KeyCount; input: HTMLInputElement }[] = [];
    for (const m of this.missing) {
      const tr = table.createEl("tr");
      tr.createEl("td", { text: m.key });
      tr.createEl("td", { text: String(m.count) });
      const input = tr.createEl("td").createEl("input", { cls: "note-kind-manager-sync-value", attr: { type: "text", placeholder: s.syncEmpty } });
      input.value = formatValue(m.default);
      inputs.push({ m, input });
    }
    contentEl.createEl("p", { cls: "note-kind-manager-sync-extra", text: s.syncValueHint });
    if (this.extra.length) {
      contentEl.createEl("p", { cls: "note-kind-manager-sync-extra", text: s.syncExtra(this.extra.map((e) => `${e.key} (${e.count})`).join(", ")) });
    }
    const buttons = contentEl.createDiv({ cls: "modal-button-container" });
    buttons.createEl("button", { text: s.cancel }).addEventListener("click", () => this.close());
    const ok = buttons.createEl("button", { cls: "mod-cta", text: s.syncOk });
    ok.addEventListener("click", () => {
      const chosen = inputs.map(({ m, input }) => ({ ...m, default: valueLike(input.value, m.default) }));
      this.close();
      void this.run(chosen);
    });
    ok.focus();
  }

  private async run(missing: KeyCount[]): Promise<void> {
    const added = await addMissing(this.app, this.notes, missing);
    const notes = new Set(added.map((a) => a.file)).size;
    noticeWithButton(
      this.s.syncDone(added.length, notes),
      this.s.syncUndo,
      () =>
        void takeOut(this.app, added).then((n) => {
          new Notice(this.s.syncUndone(n));
        }),
      15_000,
    );
  }
}
