/**
 * SYC-166 slice 4: where the "New spot" map starts (spec
 * photo-location-from-library.md §3.2 and Decision 6; plan "Slice 4").
 *
 * The map always has a start. A library photo whose phone has no usable
 * position (location refused, still searching after a few seconds, or the
 * phone is not on Syros) starts in Ermoupoli, so "Check for matches" is never
 * stuck. SYC-308: the camera and live view do the same when location is
 * refused or no position arrives in time; a current phone fix off Syros stays
 * the phone. SYC-871: a position counts as current for a minute; after the
 * wait, one under 5 minutes old on Syros is "last", anything else the town.
 *
 * Pure. Slice 5 adds the photo's own position as a first branch
 * (`photoPosition`), so the input carries the field already.
 */
import { ERMOUPOLI, isOnSyros } from './island';
import type { LocationAskView } from './locationAsk';
import type { LocationPermission } from './locationPermission';

/** How long a library pick waits for the phone's position (plan Decision E1). */
export const MAP_START_WAIT_MS = 4000;
/** SYC-871: a position up to this old counts as where the phone is now. */
export const PHONE_CURRENT_MS = 60_000;
/** SYC-871: after the wait, a position under this old (and on Syros) is "last". */
export const LAST_POSITION_MAX_MS = 5 * 60_000;

export type PickSource = 'library' | 'camera' | 'live';

export interface MapStartCoords {
  latitude: number;
  longitude: number;
}

export interface MapStartInput {
  source: PickSource;
  /** The newest position with a known time (hooks/useFreshMapPosition.ts).
   * `at` is when it was read; null means unknown, and a position with an
   * unknown time is neither current nor "last". `loading` is not read: still
   * searching and "nothing yet" both wait out MAP_START_WAIT_MS. */
  phone: { coords: MapStartCoords | null; at: number | null; denied: boolean; loading: boolean };
  /** Time since the photo was picked. */
  waitedMs: number;
  /** The time of this decision. The age is worked out from it, so the caller
   * passes the clock at the moment it decides, never one from an earlier render. */
  now: number;
  /** Slice 5's. Nothing reads a photo's position yet. */
  photoPosition?: undefined;
  /** SYC-524: what the Spot screen shows about location. Optional, treated as
   * 'none', so a caller that doesn't pass it behaves as before. */
  ask?: LocationAskView;
}

export type ReadyMapStart =
  /** `at`: when the phone's reading was taken, so a newer one can replace it. */
  | { status: 'ready'; coords: MapStartCoords; origin: 'phone'; at: number }
  | { status: 'ready'; coords: MapStartCoords; origin: 'last' | 'town' };
export type MapStart = { status: 'waiting' } | ReadyMapStart;

function town(): ReadyMapStart {
  return { status: 'ready', coords: { ...ERMOUPOLI }, origin: 'town' };
}

/** The last position if it is under 5 minutes old and on Syros, else the town. */
function lastOrTown(reading: { coords: MapStartCoords; ageMs: number } | null): ReadyMapStart {
  if (
    reading &&
    reading.ageMs < LAST_POSITION_MAX_MS &&
    isOnSyros(reading.coords.latitude, reading.coords.longitude)
  ) {
    return { status: 'ready', coords: reading.coords, origin: 'last' };
  }
  return town();
}

/** Whether a position is current: a known time, 60,000 ms old or less. */
export function positionIsCurrent(position: { at: number | null } | null, now: number): boolean {
  return position !== null && position.at !== null && now - position.at <= PHONE_CURRENT_MS;
}

export function resolveMapStart({ source, phone, waitedMs, now, ask = 'none' }: MapStartInput): MapStart {
  // SYC-524: no pin while the explain-first card shows, however long it takes.
  if (ask === 'card') return { status: 'waiting' };
  // Location is off, so there is nothing to wait for: the town, at once.
  if (ask === 'off-native' || ask === 'off-web') return town();
  // A position with an unknown time is neither current nor "last". A time a
  // little ahead of ours counts as now.
  const reading =
    phone.coords && phone.at !== null
      ? { coords: phone.coords, at: phone.at, ageMs: Math.max(0, now - phone.at) }
      : null;
  if (reading && reading.ageMs <= PHONE_CURRENT_MS) {
    // The library only trusts a phone that is on Syros; the camera takes it anywhere.
    if (source !== 'library' || isOnSyros(reading.coords.latitude, reading.coords.longitude)) {
      return { status: 'ready', coords: reading.coords, origin: 'phone', at: reading.at };
    }
    return town();
  }
  // Not current. The spotter placing the pin themselves ('link') never waits,
  // and neither does a refusal or the end of the wait.
  if (ask === 'link' || phone.denied || waitedMs >= MAP_START_WAIT_MS) return lastOrTown(reading);
  return { status: 'waiting' };
}

/**
 * What the map's start becomes, given the one it has and the latest answer.
 * Until the spotter first moves the map, a phone answer replaces a start from
 * the last position or the town, and a newer phone reading replaces one from
 * the phone (SYC-871: a remembered position shown first must not lock the
 * start). Once the map is touched nothing replaces it, so the pin never jumps
 * under a finger. Neither the last position nor the town replaces the phone or
 * the other.
 */
export function nextMapStart(
  current: ReadyMapStart | null,
  resolved: MapStart,
  touched: boolean,
): ReadyMapStart | null {
  if (!current) return resolved.status === 'ready' ? resolved : null;
  if (touched || resolved.status !== 'ready' || resolved.origin !== 'phone') return current;
  if (current.origin !== 'phone' || resolved.at > current.at) return resolved;
  return current;
}

// About a metre. The native map reports its own first region when it settles,
// which is the start give or take rounding: that is not the spotter moving it.
const MOVE_EPSILON_DEG = 0.00001;

/** Whether the map's reported centre means the spotter moved the map. */
export function isSpotterMove(start: MapStartCoords, reported: MapStartCoords): boolean {
  return (
    Math.abs(reported.latitude - start.latitude) > MOVE_EPSILON_DEG ||
    Math.abs(reported.longitude - start.longitude) > MOVE_EPSILON_DEG
  );
}

/** The line under the map: the Ermoupoli line replaces the usual hint for a town start only. */
export function mapStartHintKey(start: ReadyMapStart | null): 'mapStartedInTown' | 'confirmLocationHint' {
  return start?.origin === 'town' ? 'mapStartedInTown' : 'confirmLocationHint';
}

/**
 * "Check for matches" needs a start (the other conditions stay on the screen).
 * SYC-524: never while the location view is held at 'card' (the card, or the
 * automatic ask): the map and its pin are hidden then, so nothing unseen is sent.
 */
export function canCheckForMatches(
  start: MapStart | null,
  ask: LocationAskView = 'none',
  /** SYC-871: "Use where I am now" is looking, so the pin may be about to move. */
  lookingHere = false,
): boolean {
  return !lookingHere && ask !== 'card' && start?.status === 'ready';
}

/**
 * The place handed to "This cat needs help": none while the map still sits on
 * an Ermoupoli start the spotter hasn't moved, because that is our guess, not
 * where the cat is (review M1). Otherwise the pin.
 */
export function needsHelpCoords(
  start: ReadyMapStart | null,
  pin: MapStartCoords | null,
  touched: boolean,
): MapStartCoords | undefined {
  if (!pin) return undefined;
  if (start?.origin === 'town' && !touched) return undefined;
  return pin;
}

/**
 * SYC-871: whether "Check for matches" first asks "Did you see the cat here?".
 * Only for a pin we put in the middle of Ermoupoli ourselves that the spotter
 * hasn't moved or confirmed. A start from the phone or the last position
 * is a real place and never asks.
 */
export function shouldAskPlace(start: ReadyMapStart | null, touched: boolean): boolean {
  return start?.origin === 'town' && !touched;
}

export interface PlaceWordingInput {
  source: PickSource;
  /** Location permission now. Allowed means the phone was read for this photo
   * (the provider's position, or the photo's own lookup). */
  permission: LocationPermission;
  /** An ask, or "Use where I am now", ran for this photo. */
  lookedThisPhoto: boolean;
  /** A lookup or ask for this photo came back off: refused, or location
   * services off (Android) while permission is granted. */
  offThisPhoto: boolean;
  /** The spotter chose to put the pin on the map themselves, for this photo. */
  choseMap: boolean;
  /** The newest position the phone gave, of any age, if any. */
  position: { coords: MapStartCoords } | null;
}

/**
 * SYC-871: what "Did you see the cat here?" says about the Ermoupoli pin.
 * `notFound` ("We couldn't find where you are") only when the app actually
 * tried to find the spotter for this photo and failed; otherwise `started`
 * ("We started the pin in the middle of Ermoupoli"): a library photo, a phone
 * position off Syros, the spotter choosing the map, location refused, or
 * nothing looked for at all.
 */
export function placeCheckWording({
  source,
  permission,
  lookedThisPhoto,
  offThisPhoto,
  choseMap,
  position,
}: PlaceWordingInput): 'notFound' | 'started' {
  const refused = permission === 'denied-final' || permission === 'denied-can-ask';
  const looked = permission === 'granted' || lookedThisPhoto;
  if (source === 'library' || choseMap || refused || offThisPhoto || !looked) return 'started';
  if (position && !isOnSyros(position.coords.latitude, position.coords.longitude)) return 'started';
  return 'notFound';
}
