/**
 * SYC-524: what the Spot screen shows about location after a photo.
 */
import { describe, expect, it } from 'vitest';
import {
  effectiveLocationAsk,
  locationAskView,
  shouldAutoAsk,
  type LocationAskView,
} from '../locationAsk';
import { canCheckForMatches, resolveMapStart } from '../mapStart';
import type { LocationChoice } from '../locationChoice';
import type { LocationPermission } from '../locationPermission';
import type { PickSource } from '../mapStart';

type Row = [
  PickSource | null,
  boolean,
  LocationPermission,
  LocationChoice,
  'web' | 'native',
  boolean,
  LocationAskView,
];

const rows: Row[] = [
  [null, false, 'not-asked', null, 'native', false, 'none'],
  ['library', true, 'not-asked', null, 'native', false, 'none'],
  ['camera', true, 'granted', null, 'native', false, 'none'],
  ['camera', true, 'granted', 'map', 'native', false, 'none'],
  ['camera', true, 'granted', 'shared', 'native', false, 'none'],
  ['camera', true, 'not-asked', null, 'native', false, 'card'],
  ['live', true, 'not-asked', null, 'web', false, 'card'],
  ['camera', true, 'not-asked', 'shared', 'native', false, 'auto-ask'],
  ['camera', true, 'not-asked', 'map', 'native', false, 'link'],
  ['camera', true, 'denied-can-ask', 'map', 'native', false, 'link'],
  ['camera', true, 'denied-can-ask', null, 'native', false, 'link'],
  ['camera', true, 'denied-can-ask', 'shared', 'native', false, 'link'],
  ['camera', true, 'denied-final', null, 'native', false, 'off-native'],
  ['camera', true, 'denied-final', 'map', 'native', false, 'off-native'],
  ['camera', true, 'denied-final', 'shared', 'native', false, 'off-native'],
  ['camera', true, 'denied-final', null, 'web', false, 'off-web'],
  ['camera', true, 'denied-final', 'map', 'web', false, 'off-web'],
  ['camera', true, 'denied-final', 'shared', 'web', false, 'off-web'],
  ['camera', true, 'not-asked', null, 'native', true, 'link'],
  ['camera', true, 'denied-final', null, 'native', true, 'off-native'],
  ['camera', true, 'granted', null, 'native', true, 'none'],
];

describe('locationAskView', () => {
  it.each(rows)('%s hasPhoto=%s %s choice=%s %s answered=%s -> %s', (source, hasPhoto, permission, choice, platform, answeredThisPhoto, expected) => {
    expect(
      locationAskView({ source, hasPhoto, permission, choice, platform, answeredThisPhoto, checked: true }),
    ).toBe(expected);
  });

  it('shows nothing until the first permission read has finished', () => {
    const input = {
      source: 'camera' as const,
      hasPhoto: true,
      permission: 'not-asked' as const,
      choice: null,
      platform: 'native' as const,
      answeredThisPhoto: false,
    };
    expect(locationAskView({ ...input, checked: false })).toBe('none');
    expect(locationAskView({ ...input, checked: true })).toBe('card');
  });
});

// SYC-524 Task 5 fix F1/F4: while an ask from the card (or the automatic one)
// waits for the phone, the screen holds at 'card': no pin, no Ermoupoli start.
describe('effectiveLocationAsk', () => {
  type A = 'card' | 'auto' | null;
  const rows: [LocationAskView, A, boolean, LocationAskView][] = [
    ['link', 'card', false, 'card'],
    ['none', 'card', false, 'card'],
    ['link', 'card', true, 'link'],
    ['none', 'card', true, 'none'],
    ['link', null, false, 'link'],
    ['none', null, false, 'none'],
    // A refusal beats the hold.
    ['off-native', 'card', false, 'off-native'],
    ['off-web', 'card', false, 'off-web'],
    ['auto-ask', 'card', false, 'auto-ask'],
    ['card', null, false, 'card'],
    ['card', 'card', false, 'card'],
    // The automatic ask holds the same way (the phone's box is the UI).
    ['link', 'auto', false, 'card'],
    ['none', 'auto', false, 'card'],
    ['link', 'auto', true, 'link'],
    ['off-web', 'auto', false, 'off-web'],
  ];
  it.each(rows)('raw %s, askFrom %s, coords %s -> %s', (raw, askFrom, hasCoords, expected) => {
    expect(effectiveLocationAsk({ raw, askFrom, hasCoords })).toBe(expected);
  });

  it('a held ask places no pin while it holds', () => {
    const ask = effectiveLocationAsk({ raw: 'link', askFrom: 'card', hasCoords: false });
    expect(
      resolveMapStart({
        source: 'camera',
        phone: { coords: null, at: null, denied: false, loading: true },
        waitedMs: 60_000,
        now: 1_000_000,
        ask,
      }),
    ).toEqual({ status: 'waiting' });
  });

  // SYC-871 (S5): on Safari, coming back to the tab can start an automatic ask
  // for a photo whose map is already showing. The hold must never hide it.
  it.each(['card', 'auto'] as const)('askFrom %s: once the map has a start, nothing is held', (askFrom) => {
    for (const raw of ['link', 'none'] as const) {
      expect(effectiveLocationAsk({ raw, askFrom, hasCoords: false, hasStart: true })).toBe(raw);
    }
  });

  it.each(['card', 'auto'] as const)('askFrom %s: the hold ends when its time is up, so the map shows', (askFrom) => {
    expect(effectiveLocationAsk({ raw: 'link', askFrom, hasCoords: false, hasStart: false, holdOver: false })).toBe('card');
    expect(effectiveLocationAsk({ raw: 'link', askFrom, hasCoords: false, hasStart: false, holdOver: true })).toBe('link');
    expect(effectiveLocationAsk({ raw: 'none', askFrom, hasCoords: false, hasStart: false, holdOver: true })).toBe('none');
  });
});

// Re-review 1: a map that has a start never hides, whatever the raw view says.
// On a phone: Settings, "Ask next time", back to the app gives not-asked, so
// the raw view is the card again (or 'auto-ask' for a spotter who shared).
describe('effectiveLocationAsk once the map has a start', () => {
  it.each(['card', 'auto-ask'] as const)('raw %s shows the map, not the card, and Check for matches works', (raw) => {
    for (const askFrom of [null, 'card', 'auto'] as const) {
      const view = effectiveLocationAsk({ raw, askFrom, hasCoords: false, hasStart: true });
      expect(view, String(askFrom)).toBe('none');
      expect(canCheckForMatches({ status: 'ready', coords: { latitude: 37.44, longitude: 24.94 }, origin: 'town' }, view)).toBe(true);
    }
  });

  it('before the first start the card still shows', () => {
    expect(effectiveLocationAsk({ raw: 'card', askFrom: null, hasCoords: false, hasStart: false })).toBe('card');
    expect(effectiveLocationAsk({ raw: 'auto-ask', askFrom: null, hasCoords: false, hasStart: false })).toBe('auto-ask');
  });

  it('the phone path: permission back to not-asked for a photo whose map has a start', () => {
    for (const choice of [null, 'shared'] as const) {
      const raw = locationAskView({ source: 'camera', hasPhoto: true, permission: 'not-asked', choice, platform: 'native', answeredThisPhoto: false, checked: true });
      expect(effectiveLocationAsk({ raw, askFrom: null, hasCoords: false, hasStart: true })).toBe('none');
    }
  });
});

describe('shouldAutoAsk', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  it.each<[LocationAskView, unknown, unknown, boolean]>([
    ['auto-ask', b, a, true],
    ['auto-ask', a, null, true],
    ['auto-ask', a, a, false],
    ['link', b, a, false],
    ['card', b, a, false],
    ['none', b, a, false],
    ['auto-ask', null, a, false],
  ])('raw %s -> %s', (raw, photo, last, expected) => {
    expect(shouldAutoAsk(raw, photo, last)).toBe(expected);
  });
});
