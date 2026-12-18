/**
 * The sums behind zooming the full-screen photo (SYC-870). Each is a worklet
 * so the pinch and drag handlers can call it on the UI thread, and a plain
 * function everywhere else.
 */
export const MIN_SCALE = 1;
export const MAX_SCALE = 5;
/** What one tap of + or - multiplies the zoom by. */
const STEP = 1.5;
/** Zooming out from less than this above 1 lands on exactly 1. */
const SNAP = 1.05;

export interface Offset {
  x: number;
  y: number;
}
export interface Box {
  width: number;
  height: number;
}

export function clampScale(n: number): number {
  'worklet';
  if (Number.isNaN(n)) return MIN_SCALE;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, n));
}

/**
 * Keeps a zoomed photo on the screen: it can move by half of what it has
 * grown by, each way, so its edges never come past the edges of `box`.
 */
export function clampOffset(offset: Offset, scale: number, box: Box): Offset {
  'worklet';
  const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isNaN(scale) ? MIN_SCALE : scale));
  const maxX = (box.width * (s - 1)) / 2;
  const maxY = (box.height * (s - 1)) / 2;
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)) + 0,
    y: Math.min(maxY, Math.max(-maxY, offset.y)) + 0,
  };
}

/** The + (direction 1) and - (direction -1) buttons. */
export function stepScale(scale: number, direction: 1 | -1): number {
  'worklet';
  const next = direction === 1 ? scale * STEP : scale / STEP;
  const clamped = clampScale(next);
  return clamped < SNAP ? MIN_SCALE : clamped;
}

/** A trackpad pinch reaches the website as a wheel event; `deltaY` < 0 zooms in. */
export function scaleFromWheel(scale: number, deltaY: number): number {
  'worklet';
  return clampScale(scale * Math.exp(-deltaY * 0.01));
}

export interface Zoom extends Offset {
  scale: number;
}

/**
 * Zoom to `toScale` around `focal`, a point given from the middle of `box`
 * (the pinch centre, the double-tap, the mouse pointer), so the spot of the
 * photo under it stays under it. A focal point of {0, 0} keeps the photo
 * centred (the + and - buttons). The result is kept on the screen.
 */
export function zoomAbout(from: Zoom, toScale: number, focal: Offset, box: Box): Zoom {
  'worklet';
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isNaN(toScale) ? MIN_SCALE : toScale));
  const ratio = scale / from.scale;
  const offset = clampOffset(
    { x: focal.x - (focal.x - from.x) * ratio, y: focal.y - (focal.y - from.y) * ratio },
    scale,
    box,
  );
  return { scale, x: offset.x, y: offset.y };
}
