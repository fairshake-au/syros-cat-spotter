import { describe, expect, it } from 'vitest';
import { MAX_SCALE, MIN_SCALE, clampOffset, clampScale, scaleFromWheel, stepScale } from '../photoZoom';

describe('clampScale', () => {
  it('runs from 1 to 5', () => {
    expect([MIN_SCALE, MAX_SCALE]).toEqual([1, 5]);
    expect(clampScale(0.4)).toBe(1);
    expect(clampScale(2.5)).toBe(2.5);
    expect(clampScale(9)).toBe(5);
  });
  it('treats a number that is not a number as no zoom', () => {
    expect(clampScale(Number.NaN)).toBe(1);
  });
});

describe('clampOffset', () => {
  const box = { width: 400, height: 600 };
  it('does not move a photo that is not zoomed', () => {
    expect(clampOffset({ x: 80, y: -30 }, 1, box)).toEqual({ x: 0, y: 0 });
  });
  it('lets the photo move by half the extra size each way, so no edge leaves the screen', () => {
    // At 2x the photo is 800 x 1200: 200 and 300 spare on each side.
    expect(clampOffset({ x: 150, y: -100 }, 2, box)).toEqual({ x: 150, y: -100 });
    expect(clampOffset({ x: 999, y: -999 }, 2, box)).toEqual({ x: 200, y: -300 });
  });
  it('allows more at 5x', () => {
    expect(clampOffset({ x: 5000, y: 5000 }, 5, box)).toEqual({ x: 800, y: 1200 });
  });
  it('clamps the scale first', () => {
    expect(clampOffset({ x: 5000, y: 0 }, 50, box).x).toBe(800);
  });
});

describe('stepScale (the + and - buttons)', () => {
  it('zooms in and out by half again, within 1 to 5', () => {
    expect(stepScale(1, 1)).toBe(1.5);
    expect(stepScale(2, -1)).toBeCloseTo(2 / 1.5);
    expect(stepScale(4, 1)).toBe(5);
    expect(stepScale(5, 1)).toBe(5);
    expect(stepScale(1, -1)).toBe(1);
  });
  it('snaps back to exactly 1 when zooming out from just above it', () => {
    expect(stepScale(1.4, -1)).toBe(1);
  });
});

describe('scaleFromWheel (a trackpad pinch on the website)', () => {
  it('zooms in on a negative delta and out on a positive one', () => {
    expect(scaleFromWheel(2, -10)).toBeGreaterThan(2);
    expect(scaleFromWheel(2, 10)).toBeLessThan(2);
  });
  it('stays within 1 to 5', () => {
    expect(scaleFromWheel(1, 500)).toBe(1);
    expect(scaleFromWheel(5, -500)).toBe(5);
  });
});
