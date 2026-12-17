import { App, Modal, setIcon, setTooltip } from "obsidian";
import type { Strings } from "./i18n.ts";
import { fitScale, fitted, isFitted, toggleZoom, zoomAt, type Size, type View } from "./zoom.ts";

/** A picture the viewer can show. */
export interface ViewerImage {
  name: string;
  /** The address the picture is loaded from. */
  src: string;
  /** Opens the file in a tab; left out for a picture that is not in the vault yet. */
  open?(): void;
}

/** How much one press of a zoom button or key scales the picture. */
const STEP = 1.25;
/** A pointer that moves less than this between press and release has clicked, not dragged. */
const CLICK_SLOP_PX = 4;

/**
 * An attached picture, over the dialog it was clicked in, so the dialog stays as it was. The wheel
 * zooms around the pointer, a drag moves the picture, a double click switches between the whole
 * picture and its own size, and arrows go through the other pictures of the same entry. Esc,
 * the × or a click beside the picture closes only the viewer.
 */
export class ImageViewer extends Modal {
  private stage!: HTMLElement;
  private img!: HTMLImageElement;
  private countEl!: HTMLElement;
  private percentEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private natural: Size = { width: 0, height: 0 };
  private view: View = { scale: 1, x: 0, y: 0 };
  /** Whether the picture was showing whole, so a resized window fits it again. */
  private keepFitted = true;
  private loaded = false;
  private resize: ResizeObserver | null = null;

  constructor(
    app: App,
    private s: Strings["viewer"],
    private images: ViewerImage[],
    private index: number,
  ) {
    super(app);
  }

  onOpen(): void {
    const s = this.s;
    this.modalEl.addClass("secretary-viewer");
    this.contentEl.addClass("secretary-viewer-content");
    this.stage = this.contentEl.createDiv({ cls: "secretary-viewer-stage" });
    this.img = this.stage.createEl("img", { cls: "secretary-viewer-img", attr: { alt: "", draggable: "false" } });
    this.errorEl = this.stage.createDiv({ cls: "secretary-viewer-error", text: s.failed });
    this.errorEl.hide();

    const bar = this.contentEl.createDiv({ cls: "secretary-viewer-bar" });
    const button = (parent: HTMLElement, icon: string, tip: string, run: () => void) => {
      const b = parent.createDiv({ cls: "clickable-icon" });
      setIcon(b, icon);
      setTooltip(b, tip);
      b.addEventListener("click", run);
      return b;
    };
    const nav = bar.createDiv({ cls: "secretary-viewer-group" });
    button(nav, "chevron-left", s.prev, () => this.go(-1));
    this.countEl = nav.createSpan({ cls: "secretary-viewer-count" });
    button(nav, "chevron-right", s.next, () => this.go(1));
    const zoom = bar.createDiv({ cls: "secretary-viewer-group" });
    button(zoom, "zoom-out", s.zoomOut, () => this.zoomBy(1 / STEP));
    this.percentEl = zoom.createSpan({ cls: "secretary-viewer-percent" });
    button(zoom, "zoom-in", s.zoomIn, () => this.zoomBy(STEP));
    button(zoom, "maximize", s.fit, () => this.fit());
    bar.createDiv({ cls: "secretary-viewer-hint", text: s.hint });
    if (this.images.every((i) => i.open)) {
      button(bar, "external-link", s.openInTab, () => {
        const image = this.images[this.index];
        this.close();
        image?.open?.();
      });
    }
    if (this.images.length < 2) nav.hide();

    // null modifiers: the key counts with Shift too, as "+" needs it on many keyboards.
    const key = (k: string, run: () => void) =>
      this.scope.register(null, k, () => {
        run();
        return false;
      });
    key("ArrowLeft", () => this.go(-1));
    key("ArrowRight", () => this.go(1));
    key("+", () => this.zoomBy(STEP));
    key("=", () => this.zoomBy(STEP));
    key("-", () => this.zoomBy(1 / STEP));
    key("0", () => this.fit());

    this.img.addEventListener("load", () => {
      this.loaded = true;
      this.errorEl.hide();
      this.img.show();
      // An SVG without its own size reports 0; it is then drawn at the size of the stage.
      const w = this.img.naturalWidth || this.stage.clientWidth;
      const h = this.img.naturalHeight || this.stage.clientHeight;
      this.natural = { width: w, height: h };
      this.img.setCssStyles({ width: `${w}px`, height: `${h}px` });
      this.fit();
    });
    this.img.addEventListener("error", () => {
      this.loaded = false;
      this.img.hide();
      this.errorEl.show();
      this.percentEl.setText("");
    });
    this.stage.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.stage.addEventListener("dblclick", (e) => {
      if (!this.loaded) return;
      const p = this.point(e);
      this.setView(toggleZoom(this.view, this.natural, this.stageSize(), p.x, p.y));
    });
    this.dragging();
    this.resize = new ResizeObserver(() => {
      if (this.loaded && this.keepFitted) this.fit();
    });
    this.resize.observe(this.stage);
    this.show(this.index);
  }

  onClose(): void {
    this.resize?.disconnect();
    this.resize = null;
    this.contentEl.empty();
  }

  private show(index: number): void {
    const n = this.images.length;
    this.index = ((index % n) + n) % n;
    const image = this.images[this.index]!;
    this.titleEl.setText(image.name);
    this.countEl.setText(this.s.count(this.index + 1, n));
    this.loaded = false;
    this.img.hide();
    this.img.src = image.src;
  }

  private go(step: number): void {
    if (this.images.length > 1) this.show(this.index + step);
  }

  private stageSize(): Size {
    return { width: this.stage.clientWidth, height: this.stage.clientHeight };
  }

  private point(e: MouseEvent): { x: number; y: number } {
    const r = this.stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private fit(): void {
    if (this.loaded) this.setView(fitted(this.natural, this.stageSize()));
  }

  /** Zooms around the middle of the stage, for the buttons and keys. */
  private zoomBy(factor: number): void {
    if (!this.loaded) return;
    const size = this.stageSize();
    this.setView(zoomAt(this.view, factor, size.width / 2, size.height / 2, fitScale(this.natural, size)));
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (!this.loaded) return;
    const p = this.point(e);
    // Pixels for a mouse wheel and a trackpad alike; a line-based wheel moves about 40 px a notch.
    const delta = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 40 : e.deltaY;
    this.setView(zoomAt(this.view, Math.exp(-delta * 0.0015), p.x, p.y, fitScale(this.natural, this.stageSize())));
  }

  /** A drag moves the picture; a click beside the picture, without a drag, closes the viewer. */
  private dragging(): void {
    let start: { x: number; y: number; vx: number; vy: number; id: number } | null = null;
    let moved = false;
    this.stage.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y, id: e.pointerId };
      moved = false;
      this.stage.setPointerCapture(e.pointerId);
    });
    this.stage.addEventListener("pointermove", (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < CLICK_SLOP_PX) return;
      moved = true;
      this.stage.addClass("is-dragging");
      if (this.loaded) this.setView({ scale: this.view.scale, x: start.vx + dx, y: start.vy + dy });
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      this.stage.removeClass("is-dragging");
      if (!cancelled && !moved && !this.onPicture(e)) this.close();
    };
    this.stage.addEventListener("pointerup", (e) => end(e, false));
    this.stage.addEventListener("pointercancel", (e) => end(e, true));
  }

  /** Whether the pointer is over the picture as drawn (the capture makes the stage the target). */
  private onPicture(e: MouseEvent): boolean {
    if (!this.loaded) return false;
    const r = this.img.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  private setView(view: View): void {
    this.view = view;
    this.keepFitted = isFitted(view, fitScale(this.natural, this.stageSize()));
    this.img.setCssStyles({ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` });
    this.percentEl.setText(`${Math.round(view.scale * 100)}%`);
  }
}
