import { useEffect, useMemo, useRef, useState } from 'react';
import { getFreshPosition, type Coords } from '@/lib/currentPosition';
import type { LocationPermission } from '@/lib/locationPermission';
import { PHONE_CURRENT_MS } from '@/lib/mapStart';

export interface MapPosition {
  coords: Coords;
  /** When it was read. */
  at: number;
}

interface Input {
  /** The photo on screen, by identity: a new photo is a new object. */
  photo: object | null;
  permission: LocationPermission;
  /** The shared provider's position and its own time (null = unknown). */
  coords: Coords | null;
  coordsAt: number | null;
  /** Hears that this photo's lookup found location off (e.g. Android's
   * location services off while permission is granted). */
  onOff?: (photo: object) => void;
}

/**
 * SYC-871: the position the New spot map starts from. When a photo arrives,
 * permission is granted and the newest position is over a minute old (or has
 * no known time, or doesn't exist), it looks up a fresh one, once for that
 * photo. An answer belongs to the photo it was asked for: one that arrives
 * after the photo was replaced or discarded is dropped. A spotter who hasn't
 * shared location is never looked up. The provider's `coords` are not touched.
 *
 * Returns the newest reading with a known time, from the provider or from this
 * lookup; a reading with an unknown time is not returned.
 */
export function useFreshMapPosition({ photo, permission, coords, coordsAt, onOff }: Input): MapPosition | null {
  const onOffRef = useRef(onOff);
  onOffRef.current = onOff;
  const [lookup, setLookup] = useState<(MapPosition & { photo: object }) | null>(null);
  const photoRef = useRef(photo);
  photoRef.current = photo;
  // Read inside the effect, so the age is worked out when the photo arrives
  // and a changing position doesn't start another look.
  const providerRef = useRef({ coords, coordsAt });
  providerRef.current = { coords, coordsAt };
  const lookedUpFor = useRef<object | null>(null);

  useEffect(() => {
    if (!photo || permission !== 'granted' || lookedUpFor.current === photo) return;
    lookedUpFor.current = photo;
    const { coords: have, coordsAt: haveAt } = providerRef.current;
    if (have && haveAt !== null && Date.now() - haveAt <= PHONE_CURRENT_MS) return;
    void getFreshPosition({ webMayAsk: true }).then((answer) => {
      if (photoRef.current !== photo) return;
      if (answer.kind === 'ok') setLookup({ photo, coords: answer.coords, at: answer.at });
      else if (answer.kind === 'off') onOffRef.current?.(photo);
    });
  }, [photo, permission]);

  const mine = lookup && lookup.photo === photo ? lookup : null;
  return useMemo(() => {
    const provider = coords && coordsAt !== null ? { coords, at: coordsAt } : null;
    if (mine && provider) return provider.at > mine.at ? provider : { coords: mine.coords, at: mine.at };
    if (mine) return { coords: mine.coords, at: mine.at };
    return provider;
  }, [mine, coords, coordsAt]);
}
