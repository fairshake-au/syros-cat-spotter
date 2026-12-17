import { useEffect, useRef } from 'react';

/**
 * SYC-869: a tab screen stays mounted and its link parameter sticks, so the
 * screen takes the value once (`apply`) and then clears it (`clear`); without
 * the clear a second link with the same value would change nothing.
 *
 * The clear waits a tick: on a cold load of the web build the router is not
 * ready yet and a clear made in the same tick does nothing, so the parameter
 * stays. A pending clear is not cancelled when the value changes or the
 * effect runs again (it clears whatever is there, and the new value has been
 * applied by then); only leaving the screen drops it.
 */
export function useUsedUpParam(
  value: string | undefined,
  accepted: readonly string[],
  apply: (value: string) => void,
  clear: () => void,
): void {
  const latest = useRef({ accepted, apply, clear });
  latest.current = { accepted, apply, clear };
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (value === undefined || !latest.current.accepted.includes(value)) return;
    latest.current.apply(value);
    if (pending.current !== null) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      latest.current.clear();
    }, 0);
  }, [value]);
  useEffect(
    () => () => {
      if (pending.current === null) return;
      clearTimeout(pending.current);
      // Forgotten too, or StrictMode's second mount would think a clear is still due.
      pending.current = null;
    },
    [],
  );
}
