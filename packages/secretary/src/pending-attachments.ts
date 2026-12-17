import type { TFile } from "obsidian";
import { isImage, type Attachment } from "./attachments.ts";
import type { AttachmentEditor } from "./entry-modal.ts";
import type { ViewerImage } from "./image-viewer.ts";

/** What the files need from the plugin. */
export interface PendingHost {
  /** The vault file for a file from the computer, copied in if it is not there yet; null on failure. */
  store(file: File): Promise<TFile | null>;
  resourcePath(file: TFile): string;
  view(images: ViewerImage[], index: number): void;
}

interface Pending {
  att: Attachment;
  file: File | TFile;
  /** The vault file once copied in, so trying again after a failure does not copy it twice. */
  stored: TFile | null;
  /** A picture's address for the thumbnail and the viewer. */
  src: string | null;
}

/**
 * The files picked for an entry that is not in the note yet. They are held here and copied into
 * the vault only when the entry is added, so closing the dialog leaves nothing behind.
 */
export class PendingAttachments implements AttachmentEditor {
  private items: Pending[] = [];
  private nextId = 0;

  constructor(private host: PendingHost) {}

  render(el: HTMLElement, att: Attachment): void {
    // Only a picture can be shown before it is in the vault.
    if (!isImage(att.target)) return void el.setText(att.target);
    const a = el.createEl("a", { cls: "secretary-link", text: att.target, href: "#" });
    a.addEventListener("click", (event) => {
      event.preventDefault();
      this.open(att);
    });
  }

  load(): Promise<Attachment[]> {
    return Promise.resolve(this.items.map((p) => p.att));
  }

  thumbnail(att: Attachment): string | null {
    return this.items.find((p) => p.att === att)?.src ?? null;
  }

  open(att: Attachment): void {
    const pictures = this.items.filter((p) => p.src !== null);
    const index = pictures.findIndex((p) => p.att === att);
    if (index >= 0) this.host.view(pictures.map((p) => ({ name: p.att.target, src: p.src ?? "" })), index);
  }

  add(files: File[]): Promise<boolean> {
    for (const file of files) this.hold(file, isImage(file.name) ? URL.createObjectURL(file) : null);
    return Promise.resolve(true);
  }

  addVault(files: TFile[]): Promise<boolean> {
    for (const file of files) {
      if (this.items.some((p) => p.file === file)) continue;
      this.hold(file, isImage(file.path) ? this.host.resourcePath(file) : null).stored = file;
    }
    return Promise.resolve(true);
  }

  remove(att: Attachment): Promise<boolean> {
    for (const p of this.items) if (p.att === att) release(p);
    this.items = this.items.filter((p) => p.att !== att);
    return Promise.resolve(true);
  }

  /** The vault files to link, copying in those from the computer; null if one could not be copied. */
  async store(): Promise<TFile[] | null> {
    for (const p of this.items) {
      p.stored ??= await this.host.store(p.file as File);
      if (!p.stored) return null;
    }
    return this.items.flatMap((p) => (p.stored ? [p.stored] : []));
  }

  /** Lets go of the pictures' addresses, once the dialog is closed. */
  dispose(): void {
    this.items.forEach(release);
  }

  private hold(file: File | TFile, src: string | null): Pending {
    const id = this.nextId++;
    const p: Pending = { att: { line: id, raw: String(id), link: "", target: file.name }, file, stored: null, src };
    this.items.push(p);
    return p;
  }
}

function release(p: Pending): void {
  if (p.src?.startsWith("blob:")) URL.revokeObjectURL(p.src);
}
