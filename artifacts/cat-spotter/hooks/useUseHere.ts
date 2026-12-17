import { useCallback, useRef } from 'react';
import { getFreshPosition, type Coords } from '@/lib/currentPosition';
import type { LocationPermission } from '@/lib/locationPermission';

export type UseHereAnswer = 'ok' | 'off' | 'notFound';

interface Input {
  /** The photo on screen, by identity: a new photo is a new object. */
  photo: object | null;
  /** The spot is being sent. */
  sending: boolean;
  permission: LocationPermission;
  askAndLocate: () => Promise<unknown>;
  /** A fresh position, for the photo that asked. */
  onFound: (coords: Coords) => void;
}

/**
 * SYC-871: what "Use where I am now" does on the Spot screen. Permission
 * denied for good answers `off` at once. If the phone was never asked, or can
 * be asked again, the tap is the spotter asking, so it asks first. Either way
 * the pin comes only from a fresh reading (getFreshPosition): what the ask
 * hands back can be a remembered position and is never used. An answer belongs
 * to the photo it was asked for: if the photo was replaced or discarded, or the
 * spot is being sent, nothing changes (the answer is `ok`, so no message shows).
 */
export function useUseHere({ photo, sending, permission, askAndLocate, onFound }: Input) {
  const latest = useRef({ photo, sending, permission, askAndLocate, onFound });
  latest.current = { photo, sending, permission, askAndLocate, onFound };

  return useCallback(async (): Promise<UseHereAnswer> => {
    const forPhoto = latest.current.photo;
    const stale = () => latest.current.photo !== forPhoto || latest.current.sending;
    if (forPhoto === null || stale()) return 'ok';
    const { permission: before, askAndLocate: ask } = latest.current;
    if (before === 'denied-final') return 'off';
    if (before !== 'granted') {
      await ask();
      if (stale()) return 'ok';
    }
    const answer = await getFreshPosition({ webMayAsk: true });
    if (stale()) return 'ok';
    if (answer.kind !== 'ok') return answer.kind;
    latest.current.onFound(answer.coords);
    return 'ok';
  }, []);
}
