import { useCallback, useEffect, useRef, useState } from 'react';
import { shouldAskPlace, type ReadyMapStart } from '@/lib/mapStart';

interface Input {
  /** The photo on screen, by identity: a new photo is a new object. */
  photo: object | null;
  start: ReadyMapStart | null;
  /** The spotter has moved or confirmed the pin. */
  touched: boolean;
  /** What "Check for matches" does: sends, or saves for later. Single-flight. */
  send: () => void;
  /** The spotter placed the pin (Yes counts as that). */
  markTouched: () => void;
}

/**
 * SYC-871: the question before an untouched Ermoupoli pin is sent. `check` is
 * what the "Check for matches" button does: it asks, or sends. Nothing is sent,
 * saved or queued until the question is answered. `yes` marks the pin as
 * placed and sends once; `close` (Move the pin, the backdrop, Escape, the back
 * button) just closes it, and the next tap asks again if the pin hasn't moved.
 * The question closes by itself when it no longer fits: a late phone position
 * moved the pin, or the photo was replaced or discarded.
 */
export function usePlaceCheck({ photo, start, touched, send, markTouched }: Input) {
  const [askedFor, setAskedFor] = useState<object | null>(null);
  const open = askedFor !== null && askedFor === photo && shouldAskPlace(start, touched);
  const latest = useRef({ send, markTouched, open });
  latest.current = { send, markTouched, open };
  // Set by the first Yes of an ask, so a second tap in the same frame does nothing.
  const answeredRef = useRef(false);

  // Once it no longer fits it stays closed; it never comes back by itself.
  useEffect(() => {
    if (askedFor !== null && !open) setAskedFor(null);
  }, [askedFor, open]);

  const check = useCallback(() => {
    if (photo !== null && shouldAskPlace(start, touched)) {
      answeredRef.current = false;
      setAskedFor(photo);
      return;
    }
    latest.current.send();
  }, [photo, start, touched]);

  const yes = useCallback(() => {
    if (!latest.current.open || answeredRef.current) return;
    answeredRef.current = true;
    setAskedFor(null);
    latest.current.markTouched();
    latest.current.send();
  }, []);

  const close = useCallback(() => setAskedFor(null), []);

  return { open, check, yes, close };
}
