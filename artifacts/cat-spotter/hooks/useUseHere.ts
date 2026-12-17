import { useCallback, useRef } from 'react';
import { Platform } from 'react-native';
import { getFreshPosition, type Coords } from '@/lib/currentPosition';
import type { LocationPermission } from '@/lib/locationPermission';
import type { AskOutcome } from '@/context/LocationContext';

// How long a browser's permission prompt may sit unanswered before we give up.
// The fresh lookup that follows has its own 15 s.
const WEB_ASK_LIMIT_MS = 15_000;

export type UseHereAnswer = 'ok' | 'off' | 'notFound';

interface Input {
  /** The photo on screen, by identity: a new photo is a new object. */
  photo: object | null;
  /** The spot is being sent. */
  sending: boolean;
  /** Counts the spotter's own moves of the pin (never this lookup's). */
  pinMoves: number;
  /** Counts lookups the screen dropped (the spotter closed the question that started one). */
  dropped?: number;
  permission: LocationPermission;
  /** The provider's ask; `report` hears how it ended (context/LocationContext.tsx). */
  askAndLocate: (report?: (outcome: AskOutcome) => void) => Promise<unknown>;
  /** The provider's re-read of the permission, handed the reading just made
   * (context/LocationContext.tsx `recheck`). */
  recheck: (known: { coords: Coords; at: number | null }) => Promise<void>;
  /** A fresh position and when it was read, for the photo that asked. */
  onFound: (coords: Coords, at: number) => void;
}

/**
 * SYC-871: what "Use where I am now" does on the Spot screen. On a phone,
 * permission denied for good answers `off` at once; on the web the live state
 * is read instead, and a good reading tells the provider (`recheck`) so the
 * screen's "location is off" help goes. If the phone was never asked, or can
 * be asked again, the tap is the spotter asking, so it asks first. One ask and
 * one reading in all: a fresh position from the ask is used, a refusal is
 * `off`, nothing is `notFound`, and only a remembered position from the ask
 * leads to one fresh reading (getFreshPosition). An answer belongs
 * to the photo it was asked for: if the photo was replaced or discarded, or the
 * spot is being sent, nothing changes (the answer is `ok`, so no message shows).
 */
export function useUseHere({ photo, sending, pinMoves, dropped = 0, permission, askAndLocate, recheck, onFound }: Input) {
  const latest = useRef({ photo, sending, pinMoves, dropped, permission, askAndLocate, recheck, onFound });
  latest.current = { photo, sending, pinMoves, dropped, permission, askAndLocate, recheck, onFound };

  return useCallback(async (): Promise<UseHereAnswer> => {
    const forPhoto = latest.current.photo;
    const movesAtTap = latest.current.pinMoves;
    const droppedAtTap = latest.current.dropped;
    let gaveUp = false;
    // Nothing changes if the photo was replaced, the spot is being sent, we gave
    // up, or the spotter moved the pin since the tap (their move wins), or the lookup was dropped.
    const stale = () =>
      gaveUp ||
      latest.current.photo !== forPhoto ||
      latest.current.sending ||
      latest.current.pinMoves !== movesAtTap ||
      latest.current.dropped !== droppedAtTap;
    if (forPhoto === null || stale()) return 'ok';
    const { permission: before, askAndLocate: ask } = latest.current;
    const web = Platform.OS === 'web';
    // On a phone, denied for good changes only in Settings. A browser's can be
    // changed in the address bar without the page hearing of it, so on the web
    // the fresh reading below reads the live state instead (and asks nothing).
    if (before === 'denied-final' && !web) return 'off';
    let found: { coords: Coords; at: number | null } | null = null;
    if (before !== 'granted' && before !== 'denied-final') {
      let outcome: AskOutcome = { kind: 'none' };
      const asked = ask((o) => {
        outcome = o;
      });
      if (web) {
        // A browser's prompt can go unanswered for good; a phone's box is
        // never timed out while it is up.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timedOut = await Promise.race([
          asked.then(
            () => false,
            () => false,
          ),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(true), WEB_ASK_LIMIT_MS);
          }),
        ]);
        clearTimeout(timer);
        if (timedOut) {
          gaveUp = true;
          return 'notFound';
        }
      } else {
        await asked.catch(() => null);
      }
      if (stale()) return 'ok';
      const ended = outcome as AskOutcome;
      if (ended.kind === 'refused') return 'off';
      if (ended.kind === 'none') return 'notFound';
      if (ended.kind === 'fresh') found = { coords: ended.coords, at: ended.at };
    }
    if (!found) {
      const answer = await getFreshPosition({ webMayAsk: true, tapped: true });
      if (stale()) return 'ok';
      if (answer.kind !== 'ok') return answer.kind;
      found = { coords: answer.coords, at: answer.at };
      // The browser allowed it although the screen thought it hadn't: the
      // provider re-reads, so the screen's "location is off" help goes.
      if (web && before !== 'granted') void latest.current.recheck(found).catch(() => {});
    }
    latest.current.onFound(found.coords, found.at ?? Date.now());
    return 'ok';
  }, []);
}
