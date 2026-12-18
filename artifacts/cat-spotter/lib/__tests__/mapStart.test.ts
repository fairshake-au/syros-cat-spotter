/**
 * SYC-166 slice 4 (spec photo-location-from-library.md §9 test 5, plan
 * "Slice 4"): the map always has a start. A library photo with no usable phone
 * position starts in Ermoupoli; SYC-308 gives the camera the same fallback.
 */
import { describe, expect, it } from 'vitest';
import { ERMOUPOLI } from '../island';
import type { LocationPermission } from '../locationPermission';
import {
  MAP_START_WAIT_MS,
  canCheckForMatches,
  isSpotterMove,
  mapStartHintKey,
  needsHelpCoords,
  nextMapStart,
  positionIsCurrent,
  resolveMapStart,
  shouldAskPlace,
  placeCheckWording,
  PHONE_CURRENT_MS,
  LAST_POSITION_MAX_MS,
  type MapStartInput,
  type ReadyMapStart,
} from '../mapStart';

const SYROS_FIX = { latitude: 37.4392, longitude: 24.9381 };
const MUNICH = { latitude: 48.137, longitude: 11.575 };

// A fixed "now": nothing here reads the wall clock.
const NOW = 1_000_000_000;

function phone(over: Partial<MapStartInput['phone']> = {}): MapStartInput['phone'] {
  return { coords: null, at: null, denied: false, loading: true, ...over };
}

function resolve(input: Omit<MapStartInput, 'now'> & { now?: number }) {
  return resolveMapStart({ now: NOW, ...input });
}

describe('resolveMapStart: a library photo', () => {
  it('starts at the phone when the phone is on Syros', () => {
    expect(
      resolve({ source: 'library', phone: phone({ coords: SYROS_FIX, at: NOW, loading: false }), waitedMs: 0 }),
    ).toEqual({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW });
  });

  it('starts in Ermoupoli when the phone is in Munich', () => {
    expect(
      resolve({ source: 'library', phone: phone({ coords: MUNICH, at: NOW, loading: false }), waitedMs: 0 }),
    ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
  });

  it('starts in Ermoupoli when location is refused', () => {
    expect(
      resolve({ source: 'library', phone: phone({ denied: true, loading: false }), waitedMs: 0 }),
    ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
  });

  it('waits up to 4 seconds for a phone still searching, then starts in Ermoupoli', () => {
    expect(MAP_START_WAIT_MS).toBe(4000);
    expect(resolve({ source: 'library', phone: phone(), waitedMs: 3999 })).toEqual({
      status: 'waiting',
    });
    expect(resolve({ source: 'library', phone: phone(), waitedMs: 4000 })).toEqual({
      status: 'ready',
      coords: ERMOUPOLI,
      origin: 'town',
    });
  });

  it('gives a copy of Ermoupoli, so the screen cannot move the town itself', () => {
    const start = resolve({ source: 'library', phone: phone({ denied: true }), waitedMs: 0 });
    expect(start.status === 'ready' && start.coords).not.toBe(ERMOUPOLI);
  });
});

describe('resolveMapStart: the camera and live view (SYC-308)', () => {
  for (const source of ['camera', 'live'] as const) {
    it(`${source}: starts at the phone, wherever it is`, () => {
      expect(
        resolve({ source, phone: phone({ coords: SYROS_FIX, at: NOW, loading: false }), waitedMs: 0 }),
      ).toEqual({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW });
      expect(
        resolve({ source, phone: phone({ coords: MUNICH, at: NOW, loading: false }), waitedMs: 0 }),
      ).toEqual({ status: 'ready', coords: MUNICH, origin: 'phone', at: NOW });
    });

    it(`${source}: refused location starts in Ermoupoli`, () => {
      expect(
        resolve({ source, phone: { coords: null, at: null, denied: true, loading: false }, waitedMs: 0 }),
      ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
    });

    it(`${source}: still searching after the wait starts in Ermoupoli`, () => {
      expect(
        resolve({ source, phone: phone(), waitedMs: MAP_START_WAIT_MS }),
      ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
    });

    it(`${source}: still searching before the wait waits`, () => {
      expect(
        resolve({ source, phone: phone({ denied: false }), waitedMs: 0 }),
      ).toEqual({ status: 'waiting' });
    });
  }
});

describe('nextMapStart: what replaces a start', () => {
  const town: ReadyMapStart = { status: 'ready', coords: { ...ERMOUPOLI }, origin: 'town' };
  const atPhone: ReadyMapStart = { status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW };

  it('takes the first ready start, and stays empty while waiting', () => {
    expect(nextMapStart(null, { status: 'waiting' }, false)).toBeNull();
    expect(nextMapStart(null, town, false)).toBe(town);
  });

  it('moves an Ermoupoli start to a late phone fix on Syros before the spotter touches the map', () => {
    expect(nextMapStart(town, atPhone, false)).toBe(atPhone);
  });

  it('does not move an Ermoupoli start once the spotter has touched the map', () => {
    expect(nextMapStart(town, atPhone, true)).toBe(town);
  });

  it('replaces an untouched start from the phone with a newer phone reading only (SYC-871)', () => {
    // A remembered position shown first must not lock the start.
    const later: ReadyMapStart = { status: 'ready', coords: { latitude: 37.45, longitude: 24.92 }, origin: 'phone', at: NOW + 1 };
    const older: ReadyMapStart = { status: 'ready', coords: { latitude: 37.45, longitude: 24.92 }, origin: 'phone', at: NOW - 1 };
    expect(nextMapStart(atPhone, later, false)).toBe(later);
    expect(nextMapStart(atPhone, older, false)).toBe(atPhone);
    expect(nextMapStart(atPhone, { ...atPhone }, false)).toBe(atPhone);
    expect(nextMapStart(atPhone, town, false)).toBe(atPhone);
  });

  it('never replaces a touched start from the phone, however new the reading', () => {
    const later: ReadyMapStart = { status: 'ready', coords: { latitude: 37.45, longitude: 24.92 }, origin: 'phone', at: NOW + 60_000 };
    expect(nextMapStart(atPhone, later, true)).toBe(atPhone);
  });

  it('a cached position seconds old, then a precise one: the precise one becomes the start', () => {
    const cached = resolve({ source: 'camera', phone: phone({ coords: SYROS_FIX, at: NOW - 50_000 }), waitedMs: 0 });
    const precise = resolve({ source: 'camera', phone: phone({ coords: { latitude: 37.45, longitude: 24.92 }, at: NOW, loading: false }), waitedMs: 0 });
    const first = nextMapStart(null, cached, false);
    expect(first).toMatchObject({ origin: 'phone', coords: SYROS_FIX });
    expect(nextMapStart(first, precise, false)).toBe(precise);
    expect(nextMapStart(first, precise, true)).toBe(first);
  });

  it('keeps the current start when the answer is still Ermoupoli or waiting', () => {
    expect(nextMapStart(town, { ...town, coords: { ...ERMOUPOLI } }, false)).toBe(town);
    expect(nextMapStart(town, { status: 'waiting' }, false)).toBe(town);
  });
});

describe('isSpotterMove: the map reporting its own start is not a touch', () => {
  it('ignores the echo of the start (the native map reports its first region)', () => {
    expect(isSpotterMove(ERMOUPOLI, { ...ERMOUPOLI })).toBe(false);
    expect(
      isSpotterMove(ERMOUPOLI, { latitude: ERMOUPOLI.latitude + 0.000001, longitude: ERMOUPOLI.longitude }),
    ).toBe(false);
  });

  it('counts a drag of a few metres as a touch', () => {
    expect(
      isSpotterMove(ERMOUPOLI, { latitude: ERMOUPOLI.latitude + 0.00005, longitude: ERMOUPOLI.longitude }),
    ).toBe(true);
    expect(
      isSpotterMove(ERMOUPOLI, { latitude: ERMOUPOLI.latitude, longitude: ERMOUPOLI.longitude - 0.00005 }),
    ).toBe(true);
  });
});

describe('the line under the map, and the button', () => {
  it('says "started in Ermoupoli" only for a town start', () => {
    expect(mapStartHintKey({ status: 'ready', coords: ERMOUPOLI, origin: 'town' })).toBe('mapStartedInTown');
    expect(mapStartHintKey({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW })).toBe(
      'confirmLocationHint',
    );
    expect(mapStartHintKey(null)).toBe('confirmLocationHint');
  });

  it('enables "Check for matches" once the start is ready, not while waiting', () => {
    expect(canCheckForMatches({ status: 'waiting' })).toBe(false);
    expect(canCheckForMatches(null)).toBe(false);
    expect(canCheckForMatches({ status: 'ready', coords: ERMOUPOLI, origin: 'town' })).toBe(true);
    expect(canCheckForMatches({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW })).toBe(true);
    // SYC-524: never while the location card (or the automatic ask) holds the
    // view, even with a ready start: the pin is hidden then, so it can't be sent.
    expect(canCheckForMatches({ status: 'ready', coords: ERMOUPOLI, origin: 'town' }, 'card')).toBe(false);
    expect(canCheckForMatches({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW }, 'card')).toBe(false);
    for (const ask of ['none', 'link', 'off-native', 'off-web', 'auto-ask'] as const) {
      expect(canCheckForMatches({ status: 'ready', coords: ERMOUPOLI, origin: 'town' }, ask), ask).toBe(true);
    }
    expect(canCheckForMatches({ status: 'waiting' }, 'link')).toBe(false);
  });

  it('SYC-871: never while "Use where I am now" is looking: the pin may be about to move', () => {
    const town: ReadyMapStart = { status: 'ready', coords: ERMOUPOLI, origin: 'town' };
    expect(canCheckForMatches(town, 'none', true)).toBe(false);
    expect(canCheckForMatches(town, 'none', false)).toBe(true);
  });
});

describe('needsHelpCoords: the place handed to "This cat needs help" (review M1)', () => {
  const town: ReadyMapStart = { status: 'ready', coords: { ...ERMOUPOLI }, origin: 'town' };
  const atPhone: ReadyMapStart = { status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW };
  const dragged = { latitude: 37.4401, longitude: 24.9412 };

  it('is nothing while the map sits on an Ermoupoli start the spotter has not moved', () => {
    expect(needsHelpCoords(town, { ...ERMOUPOLI }, false)).toBeUndefined();
  });

  it('is the pin once the spotter has moved the map', () => {
    expect(needsHelpCoords(town, dragged, true)).toEqual(dragged);
  });

  it('is the pin for a start from the phone, moved or not', () => {
    expect(needsHelpCoords(atPhone, SYROS_FIX, false)).toEqual(SYROS_FIX);
  });

  it('is nothing with no pin', () => {
    expect(needsHelpCoords(null, null, false)).toBeUndefined();
  });
});

describe('resolveMapStart: the location ask (SYC-524)', () => {
  it('waits while the explain-first card shows, even past the wait', () => {
    expect(
      resolve({ source: 'camera', phone: phone(), waitedMs: MAP_START_WAIT_MS + 1000, ask: 'card' }),
    ).toEqual({ status: 'waiting' });
  });

  it('starts in Ermoupoli at once when location is off on the phone', () => {
    expect(
      resolve({ source: 'camera', phone: phone({ denied: true, loading: false }), waitedMs: 0, ask: 'off-native' }),
    ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
  });

  it('starts in Ermoupoli at once when location is off in the browser', () => {
    expect(resolve({ source: 'live', phone: phone(), waitedMs: 0, ask: 'off-web' })).toEqual({
      status: 'ready',
      coords: ERMOUPOLI,
      origin: 'town',
    });
  });

  it('starts in Ermoupoli at once for the link when there is no phone position', () => {
    expect(resolve({ source: 'camera', phone: phone(), waitedMs: 0, ask: 'link' })).toEqual({
      status: 'ready',
      coords: ERMOUPOLI,
      origin: 'town',
    });
  });

  it('keeps the phone for the link when a position exists', () => {
    expect(
      resolve({ source: 'camera', phone: phone({ coords: SYROS_FIX, at: NOW, loading: false }), waitedMs: 0, ask: 'link' }),
    ).toEqual({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW });
  });

  it('uses the phone with ask none and granted coords', () => {
    expect(
      resolve({ source: 'camera', phone: phone({ coords: SYROS_FIX, at: NOW, loading: false }), waitedMs: 0, ask: 'none' }),
    ).toEqual({ status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW });
  });

  it('leaves auto-ask as today: waits for the position', () => {
    expect(resolve({ source: 'camera', phone: phone(), waitedMs: 0, ask: 'auto-ask' })).toEqual({
      status: 'waiting',
    });
  });

  it('leaves a library photo unchanged by ask none', () => {
    expect(resolve({ source: 'library', phone: phone(), waitedMs: 0, ask: 'none' })).toEqual({
      status: 'waiting',
    });
  });
});

// SYC-871: how old the position is decides what the map starts from.
describe('resolveMapStart: the age of the position (SYC-871)', () => {
  const secs = (n: number) => n * 1000;
  const read = (coords: typeof SYROS_FIX, ageMs: number) =>
    phone({ coords, at: NOW - ageMs, loading: false });

  it('names the two limits: a minute is current, five minutes is the last position', () => {
    expect(PHONE_CURRENT_MS).toBe(60_000);
    expect(LAST_POSITION_MAX_MS).toBe(300_000);
  });

  for (const source of ['camera', 'live', 'library'] as const) {
    describe(source, () => {
      it('59 seconds old is the phone at once', () => {
        expect(resolve({ source, phone: read(SYROS_FIX, secs(59)), waitedMs: 0 })).toEqual({
          status: 'ready',
          coords: SYROS_FIX,
          origin: 'phone',
          at: NOW - secs(59),
        });
      });

      it('exactly 60,000 ms old is still the phone', () => {
        expect(resolve({ source, phone: read(SYROS_FIX, 60_000), waitedMs: 0 })).toMatchObject({
          origin: 'phone',
        });
      });

      it('61 seconds old waits for a new position, then is the last position', () => {
        expect(resolve({ source, phone: read(SYROS_FIX, secs(61)), waitedMs: 0 })).toEqual({
          status: 'waiting',
        });
        expect(resolve({ source, phone: read(SYROS_FIX, secs(61)), waitedMs: MAP_START_WAIT_MS - 1 })).toEqual({
          status: 'waiting',
        });
        expect(resolve({ source, phone: read(SYROS_FIX, secs(61)), waitedMs: MAP_START_WAIT_MS })).toEqual({
          status: 'ready',
          coords: SYROS_FIX,
          origin: 'last',
        });
      });

      it('299 seconds old, after the wait, is the last position', () => {
        expect(
          resolve({ source, phone: read(SYROS_FIX, secs(299)), waitedMs: MAP_START_WAIT_MS }),
        ).toMatchObject({ origin: 'last', coords: SYROS_FIX });
      });

      it('exactly 5 minutes old, after the wait, is the town', () => {
        expect(
          resolve({ source, phone: read(SYROS_FIX, 300_000), waitedMs: MAP_START_WAIT_MS }),
        ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
      });

      it('301 seconds old, after the wait, is the town', () => {
        expect(
          resolve({ source, phone: read(SYROS_FIX, secs(301)), waitedMs: MAP_START_WAIT_MS }),
        ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
      });

      it('an old position off Syros is the town, never the last position', () => {
        expect(
          resolve({ source, phone: read(MUNICH, secs(120)), waitedMs: MAP_START_WAIT_MS }),
        ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
      });

      it('a position whose time is unknown is neither current nor last', () => {
        expect(resolve({ source, phone: phone({ coords: SYROS_FIX, at: null, loading: false }), waitedMs: 0 })).toEqual({
          status: 'waiting',
        });
        expect(
          resolve({ source, phone: phone({ coords: SYROS_FIX, at: null, loading: false }), waitedMs: MAP_START_WAIT_MS }),
        ).toEqual({ status: 'ready', coords: ERMOUPOLI, origin: 'town' });
      });

      it('a time a little in the future counts as now', () => {
        expect(resolve({ source, phone: read(SYROS_FIX, -5000), waitedMs: 0 })).toMatchObject({
          origin: 'phone'
        });
      });

      it('refused location with an old position on Syros is the last position at once', () => {
        expect(
          resolve({ source, phone: { ...read(SYROS_FIX, secs(120)), denied: true }, waitedMs: 0 }),
        ).toMatchObject({ origin: 'last' });
      });
    });
  }

  it('a current position off Syros is still the phone for a camera photo, the town for a library photo', () => {
    expect(resolve({ source: 'camera', phone: read(MUNICH, secs(10)), waitedMs: 0 })).toMatchObject({
      origin: 'phone',
      coords: MUNICH,
    });
    expect(resolve({ source: 'library', phone: read(MUNICH, secs(10)), waitedMs: 0 })).toEqual({
      status: 'ready',
      coords: ERMOUPOLI,
      origin: 'town',
    });
  });

  it('the age is worked out from the time given, so the same reading gets older', () => {
    const p = read(SYROS_FIX, 0);
    expect(resolve({ source: 'camera', phone: p, waitedMs: 0, now: NOW + 60_000 })).toMatchObject({
      origin: 'phone',
    });
    expect(resolve({ source: 'camera', phone: p, waitedMs: 0, now: NOW + 60_001 })).toEqual({
      status: 'waiting',
    });
    expect(
      resolve({ source: 'camera', phone: p, waitedMs: MAP_START_WAIT_MS, now: NOW + 60_001 }),
    ).toMatchObject({ origin: 'last' });
  });

  describe('the spotter placing the pin (link): never waits', () => {
    for (const source of ['camera', 'library'] as const) {
      it(`${source}: no position is the town`, () => {
        expect(resolve({ source, phone: phone(), waitedMs: 0, ask: 'link' })).toEqual({
          status: 'ready',
          coords: ERMOUPOLI,
          origin: 'town',
        });
      });

      it(`${source}: a current position on Syros is the phone`, () => {
        expect(resolve({ source, phone: read(SYROS_FIX, secs(30)), waitedMs: 0, ask: 'link' })).toMatchObject({
          origin: 'phone',
        });
      });

      it(`${source}: a position between one and five minutes old on Syros is the last position`, () => {
        expect(resolve({ source, phone: read(SYROS_FIX, secs(90)), waitedMs: 0, ask: 'link' })).toEqual({
          status: 'ready',
          coords: SYROS_FIX,
          origin: 'last',
        });
      });

      it(`${source}: 5 minutes old, or old and off Syros, is the town`, () => {
        for (const reading of [read(SYROS_FIX, 300_000), read(MUNICH, secs(90))]) {
          expect(resolve({ source, phone: reading, waitedMs: 0, ask: 'link' })).toEqual({
            status: 'ready',
            coords: ERMOUPOLI,
            origin: 'town',
          });
        }
      });
    }
  });

  it('the card, off-native, off-web and auto-ask are as before', () => {
    expect(resolve({ source: 'camera', phone: read(SYROS_FIX, 0), waitedMs: 99999, ask: 'card' })).toEqual({
      status: 'waiting',
    });
    for (const ask of ['off-native', 'off-web'] as const) {
      expect(resolve({ source: 'camera', phone: read(SYROS_FIX, 0), waitedMs: 0, ask })).toMatchObject({
        origin: 'town',
      });
    }
    expect(resolve({ source: 'camera', phone: phone(), waitedMs: 0, ask: 'auto-ask' })).toEqual({
      status: 'waiting',
    });
  });
});

describe('nextMapStart: the last position (SYC-871)', () => {
  const town: ReadyMapStart = { status: 'ready', coords: { ...ERMOUPOLI }, origin: 'town' };
  const last: ReadyMapStart = { status: 'ready', coords: SYROS_FIX, origin: 'last' };
  const otherLast: ReadyMapStart = { status: 'ready', coords: { latitude: 37.45, longitude: 24.92 }, origin: 'last' };
  const atPhone: ReadyMapStart = { status: 'ready', coords: SYROS_FIX, origin: 'phone', at: NOW };

  it('a phone answer replaces the last position until the pin is touched', () => {
    expect(nextMapStart(last, atPhone, false)).toBe(atPhone);
    expect(nextMapStart(last, atPhone, true)).toBe(last);
  });

  it('neither the last position nor the town replaces the phone', () => {
    expect(nextMapStart(atPhone, last, false)).toBe(atPhone);
    expect(nextMapStart(atPhone, town, false)).toBe(atPhone);
    expect(nextMapStart(atPhone, { ...atPhone }, false)).toBe(atPhone);
  });

  it('the last position does not replace the town, and the town does not replace the last position', () => {
    expect(nextMapStart(town, last, false)).toBe(town);
    expect(nextMapStart(last, town, false)).toBe(last);
    expect(nextMapStart(last, otherLast, false)).toBe(last);
  });

  it('a first answer of any kind is taken', () => {
    expect(nextMapStart(null, last, false)).toBe(last);
  });
});

describe('the line under the map for the last position', () => {
  it('uses the same line as the phone', () => {
    expect(mapStartHintKey({ status: 'ready', coords: SYROS_FIX, origin: 'last' })).toBe('confirmLocationHint');
  });

  it('is not held back from "This cat needs help", unlike an untouched town start', () => {
    const last: ReadyMapStart = { status: 'ready', coords: SYROS_FIX, origin: 'last' };
    expect(needsHelpCoords(last, SYROS_FIX, false)).toEqual(SYROS_FIX);
  });
});

describe('positionIsCurrent (the hold on the location view)', () => {
  const at = (ageMs: number) => ({ at: NOW - ageMs });
  it('is true for a position with a known time of 60,000 ms or less', () => {
    expect(positionIsCurrent(at(0), NOW)).toBe(true);
    expect(positionIsCurrent(at(60_000), NOW)).toBe(true);
    expect(positionIsCurrent(at(-5000), NOW)).toBe(true);
  });
  it('is false for an older one, for none, and for an unknown time', () => {
    expect(positionIsCurrent(at(60_001), NOW)).toBe(false);
    expect(positionIsCurrent(null, NOW)).toBe(false);
    expect(positionIsCurrent({ at: null }, NOW)).toBe(false);
  });
});

describe('shouldAskPlace (SYC-871: "Did you see the cat here?")', () => {
  const ready = (origin: 'phone' | 'last' | 'town'): ReadyMapStart =>
    origin === 'phone'
      ? { status: 'ready', coords: SYROS_FIX, origin, at: NOW }
      : { status: 'ready', coords: origin === 'town' ? { ...ERMOUPOLI } : SYROS_FIX, origin };
  it('asks for an untouched town start', () => {
    expect(shouldAskPlace(ready('town'), false)).toBe(true);
  });
  it('does not ask once the pin has been touched, moved or confirmed', () => {
    expect(shouldAskPlace(ready('town'), true)).toBe(false);
  });
  it('never asks for a start from the phone or the last position', () => {
    expect(shouldAskPlace(ready('phone'), false)).toBe(false);
    expect(shouldAskPlace(ready('last'), false)).toBe(false);
  });
  it('does not ask while there is no start yet', () => {
    expect(shouldAskPlace(null, false)).toBe(false);
  });
});

describe('placeCheckWording (SYC-871: what "Did you see the cat here?" says, by real state)', () => {
  // The question only shows for an untouched Ermoupoli start; this is what its
  // line says. "We couldn't find where you are" only when the app looked for
  // the spotter for this photo and failed.
  const base = {
    source: 'camera' as const,
    permission: 'granted' as LocationPermission,
    lookedThisPhoto: false,
    offThisPhoto: false,
    choseMap: false,
    position: null as { coords: { latitude: number; longitude: number } } | null,
  };

  it('location allowed (so the phone was read) and nothing found: could not find you', () => {
    expect(placeCheckWording(base)).toBe('notFound');
  });

  it('only a position too old to use, on Syros: could not find you', () => {
    expect(placeCheckWording({ ...base, position: { coords: SYROS_FIX } })).toBe('notFound');
  });

  it('never allowed, but an ask or Use where I am now ran for this photo and found nothing: could not find you', () => {
    expect(placeCheckWording({ ...base, permission: 'not-asked', lookedThisPhoto: true })).toBe('notFound');
  });

  it('never allowed and nothing looked for this photo: we started the pin', () => {
    expect(placeCheckWording({ ...base, permission: 'not-asked', lookedThisPhoto: false })).toBe('started');
  });

  it('a library photo: we started the pin, whatever the phone did', () => {
    expect(placeCheckWording({ ...base, source: 'library' })).toBe('started');
    expect(placeCheckWording({ ...base, source: 'library', position: { coords: SYROS_FIX } })).toBe('started');
  });

  it('a phone position off Syros: we started the pin (we did find the phone)', () => {
    expect(placeCheckWording({ ...base, position: { coords: MUNICH } })).toBe('started');
  });

  it('the spotter chose to put the pin on the map: we started the pin', () => {
    expect(placeCheckWording({ ...base, choseMap: true })).toBe('started');
  });

  it.each(['denied-final', 'denied-can-ask'] as const)('location refused (%s): we started the pin', (permission) => {
    expect(placeCheckWording({ ...base, permission, lookedThisPhoto: true })).toBe('started');
  });

  it('allowed, but a lookup for this photo came back off (Android with location services off): we started the pin', () => {
    expect(placeCheckWording({ ...base, offThisPhoto: true })).toBe('started');
    expect(placeCheckWording({ ...base, permission: 'not-asked', lookedThisPhoto: true, offThisPhoto: true })).toBe('started');
  });

  it('the live view counts like the camera', () => {
    expect(placeCheckWording({ ...base, source: 'live' })).toBe('notFound');
  });
});
