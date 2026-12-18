import { Platform } from 'react-native';
import * as Location from 'expo-location';

export interface Coords {
  latitude: number;
  longitude: number;
}

/**
 * The phone's position, asked for only when the person taps "Use where I am
 * now" (claiming-a-cat.md §4.2). Null if they say no, or it can't be found.
 * Nothing is kept: the caller puts the pin there and the position is gone.
 */
export async function getCurrentCoords(): Promise<Coords | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
      return await new Promise<Coords | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 10000 },
        );
      });
    }
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    // getCurrentPositionAsync has no timeout on iOS; cap it.
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 15000)),
    ]);
    return pos
      ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude }
      : null;
  } catch {
    return null;
  }
}

export type FreshPosition =
  | { kind: 'ok'; coords: Coords; at: number }
  | { kind: 'off' }
  | { kind: 'notFound' };

const FRESH_TIMEOUT_MS = 15000;
const FRESH_MAX_AGE_MS = 60 * 1000;
// A clock a little ahead of ours counts as "now"; further ahead is unknown.
const FUTURE_SLACK_MS = 60 * 1000;
// The browser's PositionError code for "permission denied".
export const WEB_DENIED_CODE = 1;

/**
 * A native position's own time, made safe: missing or more than a minute in
 * the future is unknown (null); a little ahead counts as now.
 */
export function positionTime(timestamp: unknown): number | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null;
  const now = Date.now();
  if (timestamp > now + FUTURE_SLACK_MS) return null;
  return Math.min(timestamp, now);
}

// expo-location 19's error codes (named after its exception classes) for
// "location services are off": Android's "turn on location" box was refused,
// or iOS's services are off.
const SERVICES_OFF_CODES = ['ERR_LOCATION_SETTINGS_UNSATISFIED', 'ERR_LOCATION_SERVICES_DISABLED'];

/**
 * Whether a failed native reading means location is off (services off, or
 * Android's "turn on location" box refused) rather than "no position yet".
 */
export async function nativeLocationIsOff(err: unknown): Promise<boolean> {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && SERVICES_OFF_CODES.includes(code)) return true;
  try {
    return !(await Location.hasServicesEnabledAsync());
  } catch {
    return false;
  }
}

function toFresh(coords: Coords, timestamp: unknown): FreshPosition {
  const at = positionTime(timestamp);
  if (at === null || Date.now() - at > FRESH_MAX_AGE_MS) return { kind: 'notFound' };
  return { kind: 'ok', coords, at };
}

/**
 * A new reading of where the phone is now, never a remembered one. It never
 * shows the system's location box: where permission isn't granted the answer
 * is `off`. A native reading older than a minute counts as `notFound`.
 *
 * On the web a browser can still say "prompt" after a successful share
 * (Safari), or have no Permissions API. `webMayAsk` says whether to read the
 * position anyway in those cases: the Spot screen's lookup for a new photo
 * (hooks/useFreshMapPosition.ts) passes true when the provider's permission is
 * `granted`, and the "Use where I am now" button passes true. A
 * browser that says "denied" is always `off`. The web reading's time is when
 * the answer arrives: maximumAge 0 forces a new reading, and browser
 * timestamps can't be trusted across Safari versions. Native ignores `webMayAsk`.
 *
 * `tapped` (native, Android): the spotter asked, so Android may show its "turn
 * on location" box. An automatic read never shows it. Location services off,
 * or that box refused, is `off`.
 */
export async function getFreshPosition(
  opts: { webMayAsk?: boolean; tapped?: boolean } = {},
): Promise<FreshPosition> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        return { kind: 'notFound' };
      }
      let state: string | null = null;
      try {
        state = (await navigator.permissions.query({ name: 'geolocation' })).state;
      } catch {
        // No Permissions API (older Safari): the state stays unknown.
      }
      if (state === 'denied') return { kind: 'off' };
      if (state !== 'granted' && !opts.webMayAsk) return { kind: 'off' };
      return await new Promise<FreshPosition>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              kind: 'ok',
              coords: { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
              at: Date.now(),
            }),
          (err) => resolve(err?.code === WEB_DENIED_CODE ? { kind: 'off' } : { kind: 'notFound' }),
          { enableHighAccuracy: true, maximumAge: 0, timeout: FRESH_TIMEOUT_MS },
        );
      });
    }
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') return { kind: 'off' };
    // getCurrentPositionAsync has no timeout on iOS; cap it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pos;
    try {
      pos = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
          mayShowUserSettingsDialog: !!opts.tapped,
        }),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), FRESH_TIMEOUT_MS);
        }),
      ]);
    } catch (err) {
      return (await nativeLocationIsOff(err)) ? { kind: 'off' } : { kind: 'notFound' };
    } finally {
      clearTimeout(timer);
    }
    if (!pos) return { kind: 'notFound' };
    return toFresh(
      { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
      pos.timestamp,
    );
  } catch {
    return { kind: 'notFound' };
  }
}
