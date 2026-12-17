import { App, Modal, Scope, setIcon, setTooltip, type TFile } from "obsidian";
import type { Attachment } from "./attachments.ts";
import type { Strings } from "./i18n.ts";
import { linkFromInput, nameOf, renamed } from "./link-lines.ts";
import { draggedVaultFiles } from "./obsidian-internals.ts";

/** The files attached to the entry being edited; like subtasks, each change is written at once. */
export interface AttachmentEditor {
  /** Writes an attachment as a link that opens the file; `all` are the entry's attachments. */
  render(el: HTMLElement, att: Attachment, all: Attachment[]): void;
  load(): Promise<Attachment[]>;
  /** A picture's address for a thumbnail; null for other files. */
  thumbnail(att: Attachment): string | null;
  /** Shows the file: a picture in the image viewer, along with the other pictures in `all`. */
  open(att: Attachment, all: Attachment[]): void;
  /** Files from the computer (dropped, picked or pasted). */
  add(files: File[]): Promise<boolean>;
  /** Files dragged from the vault's own file list. */
  addVault(files: TFile[]): Promise<boolean>;
  remove(att: Attachment): Promise<boolean>;
}

/** An existing entry's links; like attachments, each change is written at once. */
export interface LinkEditor {
  load(): Promise<string[]>;
  save(links: string[]): Promise<boolean>;
}

/** What the links section starts with. */
export interface LinkSectionStart {
  links: string[];
  /** For an existing entry: writes its links as they change. */
  editor?: LinkEditor;
  /** Writes a link so that a click opens it. */
  render?: (el: HTMLElement, link: string) => void;
}

/**
 * What the dialogs for an entry in a note share: the details, the links and the attached files kept
 * under its line.
 */
export abstract class EntryModal extends Modal {
  private stopPaste: () => void = () => {};
  /** Ends the naming of a link, if one is being named. */
  private stopRename: () => void = () => {};

  constructor(
    app: App,
    protected s: Strings["capture"],
  ) {
    super(app);
    // The close button stays put while a long dialog scrolls.
    this.modalEl.addClass("secretary-scroll-body");
  }

  /** The details, in a field that grows with them. Enter starts a new line; Ctrl+Enter submits. */
  protected notesSection(value: string, submit: () => void): { box: HTMLElement; input: HTMLTextAreaElement } {
    const c = this.s;
    const box = this.contentEl.createDiv({ cls: "secretary-modal-notes" });
    box.createDiv({ cls: "secretary-modal-subtasks-head" }).createSpan({ text: c.notesHeading });
    const input = box.createEl("textarea", { cls: "secretary-modal-notes-input", attr: { rows: "2", placeholder: c.notesPlaceholder } });
    input.value = value;
    const grow = () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight + 2, 240)}px`;
    };
    input.addEventListener("input", grow);
    window.setTimeout(grow, 0);
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      submit();
    });
    return { box, input };
  }

  /**
   * The links kept with the entry, each with buttons that name it and take it off, and a field
   * where a pasted path or address is added at once (a typed one on Enter). For an existing
   * entry each change is written at once, as attachments are; for a new one, with the dialog.
   */
  protected linkSection(start: LinkSectionStart): { list(): string[]; takePending(): void } {
    const c = this.s;
    const editor = start.editor;
    let list = [...start.links];
    const section = this.contentEl.createDiv({ cls: "secretary-modal-subtasks secretary-modal-links" });
    const head = section.createDiv({ cls: "secretary-modal-subtasks-head" });
    head.createSpan({ text: c.linksHeading });
    head.createSpan({ cls: "secretary-modal-subtasks-note", text: editor ? c.linksNoteNow : c.linksNote });
    const rows = section.createDiv();
    const input = section.createEl("input", { type: "text", cls: "secretary-modal-subtask-add", placeholder: c.linkAdd });
    let busy = false;
    // One change at a time; for an existing entry the list is read again from the note after it.
    const change = async (next: string[]) => {
      if (busy) return;
      busy = true;
      try {
        if (editor) {
          await editor.save(next);
          list = await editor.load();
        } else {
          list = next;
        }
      } finally {
        busy = false;
        draw();
      }
    };
    const draw = () => {
      rows.empty();
      list.forEach((link, i) => {
        const row = rows.createDiv({ cls: "secretary-modal-subtask secretary-modal-link" });
        setIcon(row.createSpan({ cls: "secretary-modal-link-icon" }), "link");
        const text = row.createSpan({ cls: "secretary-modal-subtask-text" });
        if (start.render) start.render(text, link);
        else text.setText(link);
        const name = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete secretary-modal-link-rename" });
        setIcon(name, "pencil");
        setTooltip(name, c.linkRename);
        name.addEventListener("click", () => rename(i, text));
        const del = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete" });
        setIcon(del, "x");
        setTooltip(del, c.linkRemove);
        del.addEventListener("click", () => void change(list.filter((_, j) => j !== i)));
      });
    };
    // The link's name, edited in place of it: Enter or leaving the field keeps it, Esc does not.
    // Esc goes through a scope of its own, as the dialog's would close the whole dialog.
    const rename = (i: number, text: HTMLElement) => {
      this.stopRename();
      text.empty();
      const field = text.createEl("input", { type: "text", cls: "secretary-modal-link-name", placeholder: c.linkNamePlaceholder });
      field.value = nameOf(list[i]);
      let done = false;
      const keys = new Scope(this.scope);
      const finish = (keep: boolean) => {
        if (done) return;
        done = true;
        this.app.keymap.popScope(keys);
        this.stopRename = () => {};
        const next = renamed(list[i], field.value);
        if (keep && next !== list[i]) void change(list.map((l, j) => (j === i ? next : l)));
        else draw();
      };
      keys.register([], "Escape", () => {
        finish(false);
        return false;
      });
      this.app.keymap.pushScope(keys);
      this.stopRename = () => finish(true);
      field.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        finish(true);
      });
      field.addEventListener("blur", () => finish(true));
      field.focus();
      field.select();
    };
    const add = (value: string): boolean => {
      const link = linkFromInput(value);
      input.toggleClass("is-invalid", link === null && value.trim() !== "");
      if (link === null) return false;
      input.value = "";
      if (!list.includes(link)) void change([...list, link]);
      return true;
    };
    input.addEventListener("paste", (e) => {
      if (add(e.clipboardData?.getData("text/plain") ?? "")) e.preventDefault();
      else input.removeClass("is-invalid");
    });
    input.addEventListener("input", () => input.removeClass("is-invalid"));
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      add(input.value);
    });
    draw();
    return { list: () => list, takePending: () => void (input.value.trim() && add(input.value)) };
  }

  /**
   * The attached files, a picture with a thumbnail, each with a button that takes it off. Files are
   * added with the button, or dropped or pasted anywhere on the dialog.
   */
  protected attachmentSection(editor: AttachmentEditor): void {
    const c = this.s;
    const section = this.contentEl.createDiv({ cls: "secretary-modal-subtasks secretary-modal-attachments" });
    const head = section.createDiv({ cls: "secretary-modal-subtasks-head" });
    head.createSpan({ text: c.attachmentsHeading });
    head.createSpan({ cls: "secretary-modal-subtasks-note", text: c.attachmentsNote });
    const list = section.createDiv();
    const picker = section.createEl("input", { type: "file", attr: { multiple: "", hidden: "" } });
    const add = section.createEl("button", { cls: "secretary-modal-attach" });
    setIcon(add.createSpan(), "paperclip");
    add.createSpan({ text: c.attach });
    let busy = false;
    const run = async (act: () => Promise<boolean>) => {
      if (busy) return;
      busy = true;
      try {
        await act();
      } finally {
        await draw();
        busy = false;
      }
    };
    const draw = async () => {
      const attachments = await editor.load();
      list.empty();
      for (const att of attachments) {
        const row = list.createDiv({ cls: "secretary-modal-subtask secretary-modal-attachment" });
        const src = editor.thumbnail(att);
        if (src) {
          const img = row.createEl("img", { cls: "secretary-modal-thumb", attr: { src, alt: "" } });
          img.addEventListener("click", () => editor.open(att, attachments));
        } else {
          setIcon(row.createSpan({ cls: "secretary-modal-file-icon" }), "file");
        }
        editor.render(row.createSpan({ cls: "secretary-modal-subtask-text" }), att, attachments);
        const del = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete" });
        setIcon(del, "x");
        setTooltip(del, c.detach);
        del.addEventListener("click", () => void run(() => editor.remove(att)));
      }
    };
    add.addEventListener("click", () => picker.click());
    picker.addEventListener("change", () => {
      const files = Array.from(picker.files ?? []);
      picker.value = "";
      if (files.length > 0) void run(() => editor.add(files));
    });
    // Dropped anywhere on the dialog, from the computer or from the vault's file list.
    this.modalEl.addEventListener("dragover", (e) => {
      e.preventDefault();
      this.modalEl.addClass("secretary-drop-target");
    });
    this.modalEl.addEventListener("dragleave", (e) => {
      if (e.target === this.modalEl) this.modalEl.removeClass("secretary-drop-target");
    });
    this.modalEl.addEventListener("drop", (e) => {
      e.preventDefault();
      this.modalEl.removeClass("secretary-drop-target");
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) void run(() => editor.add(files));
      else {
        const vault = draggedVaultFiles(this.app);
        if (vault.length > 0) void run(() => editor.addVault(vault));
      }
    });
    // A pasted picture or file; pasted text is left to the field it goes into. Listened for on the
    // whole document: after a click on the dialog's background no field has the focus, and the
    // paste then goes to the page body, not to the dialog. Only while this dialog is the top one.
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      const target = e.target instanceof Node ? e.target : null;
      const inDialog = target !== null && this.modalEl.contains(target);
      const onPage = target === null || target === document.body || target === document.documentElement;
      if (!inDialog && !(onPage && this.isTopModal())) return;
      e.preventDefault();
      e.stopPropagation();
      void run(() => editor.add(files));
    };
    document.addEventListener("paste", onPaste, true);
    this.stopPaste = () => document.removeEventListener("paste", onPaste, true);
    void draw();
  }

  /** Whether no other dialog is open over this one. */
  private isTopModal(): boolean {
    const all = document.querySelectorAll(".modal-container");
    return all.length > 0 && all[all.length - 1] === this.containerEl;
  }

  onClose(): void {
    this.stopRename();
    this.stopPaste();
    this.contentEl.empty();
  }
}
