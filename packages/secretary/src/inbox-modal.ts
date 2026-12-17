import { App } from "obsidian";
import { EntryModal, type AttachmentEditor, type LinkEditor } from "./entry-modal.ts";
import type { Strings } from "./i18n.ts";
import { linkOnPaste } from "./paste-link.ts";

export interface InboxModalStart {
  title: string;
  /** Shown above the text. */
  hint?: string;
  /** The button's label. */
  submit: string;
  text?: string;
  notes?: string;
  links?: string[];
  /** For an item already in the note: writes its links as they change. */
  linkEditor?: LinkEditor;
  renderLink: (el: HTMLElement, link: string) => void;
  attachments: AttachmentEditor;
  /** Runs when the dialog closes, however it does. */
  closed?: () => void;
}

/** What is saved with the text. `links` is undefined when they were written as they changed. */
export interface InboxExtras {
  notes: string;
  links?: string[];
}

/**
 * An inbox item: one line of text, so typing it and pressing Enter stays all there is to do, and
 * under it the details, links and files that came with it. onSubmit returns false to keep the
 * dialog open.
 */
export class InboxModal extends EntryModal {
  constructor(
    app: App,
    s: Strings["capture"],
    private start: InboxModalStart,
    private onSubmit: (text: string, extras: InboxExtras) => Promise<boolean>,
  ) {
    super(app, s);
  }

  onOpen(): void {
    const start = this.start;
    this.titleEl.setText(start.title);
    if (start.hint) this.contentEl.createDiv({ cls: "secretary-line-hint", text: start.hint });
    const input = this.contentEl.createEl("input", {
      type: "text",
      cls: "secretary-line-input",
      attr: { placeholder: this.s.placeholder },
      value: start.text ?? "",
    });
    linkOnPaste(input);
    const { input: notesEl } = this.notesSection(start.notes ?? "", () => void submit());
    const links = this.linkSection({ links: start.links ?? [], editor: start.linkEditor, render: start.renderLink });
    this.attachmentSection(start.attachments);
    const button = this.contentEl.createDiv({ cls: "modal-button-container" }).createEl("button", { cls: "mod-cta", text: start.submit });

    const update = () => {
      button.disabled = !input.value.trim();
    };
    // Copying files takes a moment: a second Enter meanwhile must not add the item twice.
    let busy = false;
    const submit = async () => {
      const text = input.value.trim();
      if (!text || busy) return;
      busy = true;
      try {
        links.takePending();
        const ok = await this.onSubmit(text, { notes: notesEl.value, links: start.linkEditor ? undefined : links.list() });
        if (ok) this.close();
        else input.focus();
      } finally {
        busy = false;
      }
    };
    /** Enter with no text closes the dialog, but not over something else already filled in. */
    const closeIfEmpty = async () => {
      if (notesEl.value.trim() !== "" || links.list().length > 0) return;
      if ((await start.attachments.load()).length === 0) this.close();
    };
    input.addEventListener("input", update);
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      void (input.value.trim() ? submit() : closeIfEmpty());
    });
    button.addEventListener("click", () => void submit());
    update();
    window.setTimeout(() => input.focus(), 0);
  }

  onClose(): void {
    super.onClose();
    this.start.closed?.();
  }
}
