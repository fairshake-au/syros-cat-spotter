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
const WEB_DENIED_CODE = 1;

/** The position's own time, made safe: missing or far in the future is unknown (null). */
function positionTime(timestamp: unknown): number | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null;
  const now = Date.now();
  if (timestamp > now + FUTURE_SLACK_MS) return null;
  return Math.min(timestamp, now);
}

function toFresh(coords: Coords, timestamp: unknown): FreshPosition {
  const at = positionTime(timestamp);
  if (at === null || Date.now() - at > FRESH_MAX_AGE_MS) return { kind: 'notFound' };
  return { kind: 'ok', coords, at };
}

/**
 * A new reading of where the phone is now, never a remembered one. It never
 * shows the system's location box: where permission isn't already granted the
 * answer is `off`. On the web, where the Permissions API is missing, it has to
 * ask the browser directly (which may show the box on very old browsers) and a
 * refusal means `off`. A reading older than a minute counts as `notFound`.
 */
export async function getFreshPosition(): Promise<FreshPosition> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        return { kind: 'notFound' };
      }
      try {
        const status = await navigator.permissions.query({ name: 'geolocation' });
        if (status.state !== 'granted') return { kind: 'off' };
      } catch {
        // No Permissions API (older Safari): ask directly below.
      }
      return await new Promise<FreshPosition>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve(
              toFresh(
                { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
                pos.timestamp,
              ),
            ),
          (err) => resolve(err?.code === WEB_DENIED_CODE ? { kind: 'off' } : { kind: 'notFound' }),
          { enableHighAccuracy: true, maximumAge: 0, timeout: FRESH_TIMEOUT_MS },
        );
      });
    }
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') return { kind: 'off' };
    // getCurrentPositionAsync has no timeout on iOS; cap it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), FRESH_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(timer);
    if (!pos) return { kind: 'notFound' };
    return toFresh(
      { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
      pos.timestamp,
    );
  } catch {
    return { kind: 'notFound' };
  }
}
