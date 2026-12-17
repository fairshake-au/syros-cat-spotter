import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { nativeLocationIsOff, positionTime } from '@/lib/currentPosition';
import { useDevice } from '@/context/DeviceContext';
import {
  getLocationPermission,
  mapNativePermission,
  type LocationPermission,
} from '@/lib/locationPermission';
import {
  readLocationChoice,
  writeLocationChoice,
  type LocationChoice,
} from '@/lib/locationChoice';

export interface Coords {
  latitude: number;
  longitude: number;
}

/**
 * How an ask ended, for a caller that needs more than the coordinates:
 * `fresh` = a new reading (with its time, null if unknown), `remembered` = only
 * the phone's remembered position, `refused` = permission refused, or location
 * services off (Android's "turn on location" box refused), `none` = nothing.
 */
export type AskOutcome =
  | { kind: 'fresh'; coords: Coords; at: number | null }
  | { kind: 'remembered' }
  | { kind: 'refused' }
  | { kind: 'none' };

interface LocationContextValue {
  permission: LocationPermission;
  coords: Coords | null;
  /** When `coords` was taken: the position's own time (ms), not when it arrived. Null if unknown. */
  coordsAt: number | null;
  /** True only while a read or an ask is running. */
  loading: boolean;
  /** Refused, declined, or the last ask ended without a fix. */
  denied: boolean;
  choice: LocationChoice;
  /** False until the first permission read has finished; never goes back. */
  checked: boolean;
  /** The single way to bring up the phone's / browser's location box.
   * `report` hears how it ended; the answer is the same either way. */
  askAndLocate(report?: (outcome: AskOutcome) => void): Promise<Coords | null>;
  /** Re-reads the permission now, as coming back to the app does (no prompt).
   * `known`: a reading the caller has just made, used instead of reading again. */
  recheck(known?: { coords: Coords; at: number | null }): Promise<void>;
  chooseMap(): void;
}

const LocationContext = createContext<LocationContextValue | null>(null);

const WEB_TIMEOUT_MS = 10000;
const NATIVE_TIMEOUT_MS = 15000;
const CACHED_FIX_MAX_AGE_MS = 5 * 60 * 1000;
// The browser's PositionError code for "permission denied".
const WEB_DENIED_CODE = 1;

/** A position with its own time (null when the phone gave none). */
interface Fix {
  coords: Coords;
  at: number | null;
}

function toFix(pos: { coords: Coords; timestamp?: unknown }): Fix {
  return {
    coords: { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
    at: positionTime(pos.timestamp),
  };
}

async function getWebPosition(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('unsupported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      // The web time is when the answer arrives: maximumAge 0 forces a new
      // reading, and browser timestamps aren't dependable across Safari versions.
      (pos) => resolve({ ...toFix(pos), at: Date.now() }),
      (err) => reject(err),
      { enableHighAccuracy: true, maximumAge: 0, timeout: WEB_TIMEOUT_MS },
    );
  });
}

/**
 * Reads the position on a phone whose permission is already granted.
 * getCurrentPositionAsync has no timeout on iOS and can hang indefinitely, so
 * a cached fix is shown at once when there is one (`onCached`) and the fresh
 * GPS read is capped with a hard timeout. Null = timed out with no cached fix.
 * `tapped`: the spotter asked, so Android may show its "turn on location" box;
 * an automatic read never shows it.
 */
async function readNativePosition(
  onCached: (f: Fix) => void,
  tapped: boolean,
): Promise<(Fix & { fresh: boolean }) | null> {
  const lastKnown = await Location.getLastKnownPositionAsync({
    maxAge: CACHED_FIX_MAX_AGE_MS,
  });
  if (lastKnown) onCached(toFix(lastKnown));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pos = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: tapped }),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), NATIVE_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (pos) return { ...toFix(pos), fresh: true };
  return lastKnown ? { ...toFix(lastKnown), fresh: false } : null;
}

/**
 * SYC-524: one place that knows where location permission stands. It never
 * asks on mount; it reads the position only when permission is already
 * granted. askAndLocate() is the only thing that shows the system prompt.
 */
export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [permission, setPermission] = useState<LocationPermission>('not-asked');
  const [coords, setCoords] = useState<Coords | null>(null);
  const [coordsAt, setCoordsAt] = useState<number | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [choice, setChoice] = useState<LocationChoice>(null);
  const [lastAskFailed, setLastAskFailed] = useState(false);
  const [checked, setChecked] = useState(false);
  const { deviceId } = useDevice();

  const mounted = useRef(true);
  const choiceRef = useRef<LocationChoice>(null);
  const coordsRef = useRef<Coords | null>(null);
  // Bumped by every sync and every ask: a sync is stale once anything newer
  // has started. Asks are only made stale by a newer ask, so a permission
  // re-read that happens mid-ask can't throw the ask's answer away.
  const genRef = useRef(0);
  const askGenRef = useRef(0);

  const applyCoords = useCallback((f: Fix | null) => {
    coordsRef.current = f ? f.coords : null;
    if (!mounted.current) return;
    setCoords(f ? f.coords : null);
    setCoordsAt(f ? f.at : null);
    // A valid fix and "the last ask failed" never show together.
    if (f) setLastAskFailed(false);
  }, []);

  const applyChoice = useCallback((c: LocationChoice) => {
    choiceRef.current = c;
    if (mounted.current) setChoice(c);
  }, []);

  const track = useCallback((delta: 1 | -1) => {
    if (mounted.current) setInFlight((n) => n + delta);
  }, []);

  const readPermission = useCallback(async (c: LocationChoice): Promise<LocationPermission> => {
    try {
      return await getLocationPermission(c);
    } catch {
      // A permission we can't read is treated as never asked.
      return 'not-asked';
    }
  }, []);

  /** Re-reads the permission; when granted and there is no fix yet, reads one
   * (or takes `known`, a reading just made elsewhere). No prompt. */
  const sync = useCallback(async (onPermissionRead?: () => void, known?: Fix) => {
    const gen = ++genRef.current;
    const current = () => mounted.current && gen === genRef.current;
    track(1);
    try {
      let perm = await readPermission(choiceRef.current);
      // The mount read reports in as soon as the permission is known, even if
      // a newer ask has made this sync stale, and before any GPS wait.
      onPermissionRead?.();
      if (!current()) return;
      // A reading just made means it was allowed, whatever an older browser's
      // query still says ("prompt" on Safari), as after askAndLocate's web fix.
      // Only a browser that says denied is believed over it.
      if (known && perm !== 'denied-final' && perm !== 'denied-can-ask') {
        perm = 'granted';
        applyChoice('shared');
        void writeLocationChoice(AsyncStorage, 'shared');
      }
      setPermission(perm);
      if (perm !== 'granted') {
        // 'not-asked' keeps a fix: a browser can still say "prompt" after a
        // successful ask. Only a refusal drops it.
        if (perm !== 'not-asked') applyCoords(null);
        return;
      }
      if (known) {
        applyCoords(known);
        return;
      }
      if (coordsRef.current) return;
      try {
        const pos =
          Platform.OS === 'web'
            ? await getWebPosition()
            : await readNativePosition((f) => {
                if (current()) applyCoords(f);
              }, false);
        if (pos && current()) applyCoords(pos);
      } catch {
        // Allowed but no fix right now: coords stay null, nothing is asked.
      }
    } finally {
      track(-1);
    }
  }, [applyCoords, readPermission, track]);

  useEffect(() => {
    mounted.current = true;
    (async () => {
      applyChoice(await readLocationChoice(AsyncStorage));
      await sync(() => {
        if (mounted.current) setChecked(true);
      });
    })();
    return () => {
      mounted.current = false;
    };
  }, [applyChoice, sync]);

  // SYC-524: "Delete my data" clears the stored choice and a restore keeps it;
  // either way a new deviceId means the stored value may differ from what this
  // provider holds, so read it again (the mount read covers the first value).
  const lastDeviceId = useRef(deviceId);
  useEffect(() => {
    if (lastDeviceId.current === deviceId) return;
    lastDeviceId.current = deviceId;
    void (async () => {
      const stored = await readLocationChoice(AsyncStorage);
      if (!mounted.current) return;
      applyChoice(stored);
      await sync();
    })();
  }, [deviceId, applyChoice, sync]);

  // Coming back from the phone's Settings (or the browser's site settings)
  // the spotter may have changed the permission; pick that up without asking.
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const onVisible = () => {
        if (document.visibilityState === 'visible') void sync();
      };
      document.addEventListener('visibilitychange', onVisible);
      return () => document.removeEventListener('visibilitychange', onVisible);
    }
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void sync();
    });
    return () => sub.remove();
  }, [sync]);

  const askAndLocate = useCallback(async (report?: (outcome: AskOutcome) => void): Promise<Coords | null> => {
    ++genRef.current;
    const askGen = ++askGenRef.current;
    const current = () => mounted.current && askGen === askGenRef.current;
    track(1);
    setLastAskFailed(false);
    let pos: Fix | null = null;
    let outcome: AskOutcome = { kind: 'none' };
    try {
      if (Platform.OS === 'web') {
        // getCurrentPosition is what brings up the browser's box.
        let refused = false;
        try {
          pos = await getWebPosition();
        } catch (e) {
          refused = (e as { code?: number } | null)?.code === WEB_DENIED_CODE;
        }
        // maximumAge 0: a browser's answer is always a new reading.
        if (pos) outcome = { kind: 'fresh', coords: pos.coords, at: pos.at };
        else if (refused) outcome = { kind: 'refused' };
        if (pos) {
          await writeLocationChoice(AsyncStorage, 'shared');
          if (current()) {
            applyChoice('shared');
            applyCoords(pos);
          }
        }
        const perm = await readPermission(choiceRef.current);
        // Older browsers can say "prompt" or nothing after a refusal, or after
        // a fix; a fix means it was granted whatever the query answers.
        if (current()) setPermission(pos ? 'granted' : refused ? 'denied-final' : perm);
      } else {
        const request = await Location.requestForegroundPermissionsAsync();
        const perm = mapNativePermission(request);
        if (current()) setPermission(perm);
        if (perm !== 'granted') outcome = { kind: 'refused' };
        else {
          let read: (Fix & { fresh: boolean }) | null = null;
          try {
            read = await readNativePosition((f) => {
              if (current()) applyCoords(f);
            }, true);
          } catch (e) {
            // Location services off, or Android's "turn on location" box refused.
            if (await nativeLocationIsOff(e)) outcome = { kind: 'refused' };
          }
          pos = read ? { coords: read.coords, at: read.at } : null;
          if (read) outcome = read.fresh ? { kind: 'fresh', coords: read.coords, at: read.at } : { kind: 'remembered' };
          if (pos) {
            await writeLocationChoice(AsyncStorage, 'shared');
            if (current()) {
              applyCoords(pos);
              applyChoice('shared');
            }
          }
        }
      }
    } catch {
      pos = null;
      outcome = { kind: 'none' };
    } finally {
      track(-1);
    }
    // Any ask that ends without a fix counts as a failure (timeout, location
    // services off, refusal), as the old hook's `denied` did.
    if (current() && !pos) setLastAskFailed(true);
    report?.(outcome);
    return pos ? pos.coords : null;
  }, [applyChoice, applyCoords, readPermission, track]);

  const recheck = useCallback((known?: Fix) => sync(undefined, known), [sync]);

  const chooseMap = useCallback(() => {
    applyChoice('map');
    void writeLocationChoice(AsyncStorage, 'map');
  }, [applyChoice]);

  const denied =
    permission === 'denied-final' || permission === 'denied-can-ask' || lastAskFailed;
  const loading = inFlight > 0;

  const value = useMemo(
    () => ({ permission, coords, coordsAt, loading, denied, choice, checked, askAndLocate, recheck, chooseMap }),
    [permission, coords, coordsAt, loading, denied, choice, checked, askAndLocate, recheck, chooseMap],
  );

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}

export function useAppLocation(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useAppLocation must be used inside <LocationProvider>');
  return ctx;
}
