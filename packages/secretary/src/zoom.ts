// Where a picture sits in the image viewer: its scale and the offset of its top-left corner inside
// the stage. Pure module (no Obsidian imports) so the arithmetic is testable.

export interface View {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The largest scale a picture is shown at. */
export const MAX_SCALE = 8;
/** A picture is never made smaller than this, or than its fitted size if that is smaller. */
export const MIN_SCALE = 0.1;

/** The scale that shows the whole picture. A small picture is left at its own size, not enlarged. */
export function fitScale(image: Size, stage: Size): number {
  if (image.width <= 0 || image.height <= 0) return 1;
  return Math.min(1, stage.width / image.width, stage.height / image.height);
}

/** The picture at that scale, in the middle of the stage. */
export function centered(image: Size, stage: Size, scale: number): View {
  return { scale, x: (stage.width - image.width * scale) / 2, y: (stage.height - image.height * scale) / 2 };
}

/** The whole picture, in the middle. */
export function fitted(image: Size, stage: Size): View {
  return centered(image, stage, fitScale(image, stage));
}

/** The scale kept within bounds, where the lower one is the fitted scale if that is lower still. */
export function clampScale(scale: number, fit: number): number {
  return Math.min(MAX_SCALE, Math.max(Math.min(MIN_SCALE, fit), scale));
}

/**
 * Scales the picture by `factor`, keeping the point under (cx, cy) in the stage where it is, so the
 * spot under the pointer stays under it.
 */
export function zoomAt(view: View, factor: number, cx: number, cy: number, fit: number): View {
  const scale = clampScale(view.scale * factor, fit);
  const k = scale / view.scale;
  return { scale, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k };
}

/** Whether the picture is shown at its fitted scale. */
export function isFitted(view: View, fit: number): boolean {
  return Math.abs(view.scale - fit) < 1e-3;
}

/**
 * What a double click does: from the fitted size to the picture's own size (or twice the fit, for a
 * small picture already at its own size) around the point clicked; from any other size back to fit.
 */
export function toggleZoom(view: View, image: Size, stage: Size, cx: number, cy: number): View {
  const fit = fitScale(image, stage);
  if (!isFitted(view, fit)) return fitted(image, stage);
  const target = fit < 1 ? 1 : Math.min(MAX_SCALE, fit * 2);
  return zoomAt(view, target / view.scale, cx, cy, fit);
}
