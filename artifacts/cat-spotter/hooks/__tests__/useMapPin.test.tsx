// @vitest-environment jsdom
/**
 * SYC-871: the New spot map's pin, by behaviour: where it starts, when the
 * spotter has touched it (a late position then never moves it), how many times
 * they moved it, and what "Use where I am now" does to it. The rules for which
 * start wins are tested by value in lib/__tests__/mapStart.test.ts; this is the
 * screen's state around them.
 */
import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { ERMOUPOLI } from '@/lib/island';
import type { MapStart } from '@/lib/mapStart';
import { useMapPin } from '../useMapPin';

const T = 1_000_000;
const HERE = { latitude: 37.4392, longitude: 24.9381 };
const THERE = { latitude: 37.45, longitude: 24.92 };
const DRAGGED = { latitude: 37.441, longitude: 24.95 };
const town: MapStart = { status: 'ready', coords: { ...ERMOUPOLI }, origin: 'town' };
const phoneAt = (coords: typeof HERE, at: number): MapStart => ({ status: 'ready', coords, origin: 'phone', at });

function setup() {
  return renderHook(() => useMapPin());
}

describe('the start', () => {
  it('has no start and no pin until an answer is ready', () => {
    const { result } = setup();
    act(() => result.current.offer({ status: 'waiting' }));
    expect(result.current.start).toBeNull();
    expect(result.current.pin).toBeNull();
    expect(result.current.startKey).toBe(0);
  });

  it('puts the pin at the first start, and gives the map a new key so it moves there', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    expect(result.current.start).toBe(town);
    expect(result.current.pin).toEqual(ERMOUPOLI);
    expect(result.current.startKey).toBe(1);
  });

  it('an untouched Ermoupoli start gives way to a late phone position', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    const late = phoneAt(HERE, T);
    act(() => result.current.offer(late));
    expect(result.current.start).toBe(late);
    expect(result.current.pin).toEqual(HERE);
    expect(result.current.startKey).toBe(2);
  });

  it('a remembered phone position shown first gives way to a newer one, until the pin is touched', () => {
    const { result } = setup();
    act(() => result.current.offer(phoneAt(HERE, T - 50_000)));
    const precise = phoneAt(THERE, T);
    act(() => result.current.offer(precise));
    expect(result.current.start).toBe(precise);
    expect(result.current.pin).toEqual(THERE);
    act(() => result.current.moved(DRAGGED));
    act(() => result.current.offer(phoneAt(HERE, T + 10_000)));
    expect(result.current.start).toBe(precise);
    expect(result.current.pin).toEqual(DRAGGED);
  });

  it('the same answer again changes nothing (no remount)', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.offer(town));
    expect(result.current.startKey).toBe(1);
  });
});

describe('the spotter moving the pin', () => {
  it('counts as touched, so a late phone position no longer moves it', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.moved(DRAGGED));
    expect(result.current.touched).toBe(true);
    expect(result.current.pin).toEqual(DRAGGED);
    act(() => result.current.offer(phoneAt(HERE, T)));
    expect(result.current.start).toBe(town);
    expect(result.current.pin).toEqual(DRAGGED);
  });

  it('the map reporting its own start is not a touch and not a move', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.moved({ latitude: ERMOUPOLI.latitude + 0.000001, longitude: ERMOUPOLI.longitude }));
    expect(result.current.touched).toBe(false);
    expect(result.current.moves).toBe(0);
  });

  it('counts each move against where the pin was, so a move back to the start still counts', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.moved(DRAGGED));
    act(() => result.current.moved({ ...ERMOUPOLI }));
    expect(result.current.moves).toBe(2);
  });

  it('Yes, it was here counts as placing the pin', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.markTouched());
    expect(result.current.touched).toBe(true);
    act(() => result.current.offer(phoneAt(HERE, T)));
    expect(result.current.start).toBe(town);
  });
});

describe('Use where I am now', () => {
  it('makes a phone start there, even after a move, and the pin counts as not moved', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.moved(DRAGGED));
    const movesBefore = result.current.moves;
    act(() => result.current.found(HERE, T));
    expect(result.current.start).toEqual({ status: 'ready', coords: HERE, origin: 'phone', at: T });
    expect(result.current.pin).toEqual(HERE);
    expect(result.current.touched).toBe(false);
    expect(result.current.startKey).toBe(2);
    // Not the spotter's own move.
    expect(result.current.moves).toBe(movesBefore);
  });
});

describe('a new photo', () => {
  it('starts afresh', () => {
    const { result } = setup();
    act(() => result.current.offer(town));
    act(() => result.current.moved(DRAGGED));
    act(() => result.current.reset());
    expect(result.current.start).toBeNull();
    expect(result.current.pin).toBeNull();
    expect(result.current.touched).toBe(false);
    act(() => result.current.offer(phoneAt(HERE, T)));
    expect(result.current.pin).toEqual(HERE);
  });
});
