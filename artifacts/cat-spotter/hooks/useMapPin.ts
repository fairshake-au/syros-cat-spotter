import { useCallback, useRef, useState } from 'react';
import {
  isSpotterMove,
  nextMapStart,
  type MapStart,
  type MapStartCoords,
  type ReadyMapStart,
} from '@/lib/mapStart';

interface PinState {
  /** Where the map started (lib/mapStart.ts). */
  start: ReadyMapStart | null;
  /** Bumped with every new start, so the map remounts there: it positions
   * itself from its first coordinates only (SpotMap's picker). */
  startKey: number;
  /** The spotter has moved the map since it started, or said the pin is right.
   * Until then a late phone position can replace the start. */
  touched: boolean;
  /** How many times the spotter has moved the pin (never a lookup's move). A
   * move after "Use where I am now" was tapped wins over its answer. */
  moves: number;
  /** Where the pin is now. */
  pin: MapStartCoords | null;
}

const EMPTY: PinState = { start: null, startKey: 0, touched: false, moves: 0, pin: null };

/**
 * SYC-871: the New spot map's pin. `offer` takes the latest answer for where
 * the map starts and keeps or replaces the start (nextMapStart); `moved` is the
 * map reporting where its centre is; `found` is "Use where I am now" finding
 * the phone; `markTouched` is "Yes, it was here"; `reset` is a new photo.
 */
export function useMapPin() {
  const [state, setState] = useState<PinState>(EMPTY);
  // Read and written at once, so two calls before the next render see each other.
  const latest = useRef(state);
  const update = useCallback((change: (s: PinState) => PinState) => {
    const next = change(latest.current);
    if (next === latest.current) return;
    latest.current = next;
    setState(next);
  }, []);

  const offer = useCallback(
    (resolved: MapStart) =>
      update((s) => {
        const next = nextMapStart(s.start, resolved, s.touched);
        if (!next || next === s.start) return s;
        return {
          ...s,
          start: next,
          startKey: s.startKey + 1,
          pin: { latitude: next.coords.latitude, longitude: next.coords.longitude },
        };
      }),
    [update],
  );

  const moved = useCallback(
    (next: MapStartCoords) =>
      update((s) => ({
        ...s,
        touched: s.touched || (s.start !== null && isSpotterMove(s.start.coords, next)),
        // Counted against where the pin was, so a map re-reporting its own start isn't a move.
        moves: s.pin && isSpotterMove(s.pin, next) ? s.moves + 1 : s.moves,
        pin: next,
      })),
    [update],
  );

  // A new start from the phone, even if the pin had been moved, and even off
  // Syros: the pin is where the phone is, not moved by the spotter.
  const found = useCallback(
    (here: MapStartCoords, at: number) =>
      update((s) => ({
        ...s,
        start: { status: 'ready', coords: here, origin: 'phone', at },
        startKey: s.startKey + 1,
        pin: here,
        touched: false,
      })),
    [update],
  );

  const markTouched = useCallback(() => update((s) => (s.touched ? s : { ...s, touched: true })), [update]);

  const reset = useCallback(
    () => update((s) => ({ ...s, start: null, touched: false, pin: null })),
    [update],
  );

  return { ...state, offer, moved, found, markTouched, reset };
}
