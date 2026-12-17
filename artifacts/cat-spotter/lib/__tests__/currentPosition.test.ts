import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  platform: 'ios' as string,
  getForegroundPermissionsAsync: vi.fn(),
  requestForegroundPermissionsAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  hasServicesEnabledAsync: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return h.platform;
    },
  },
}));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4 },
  getForegroundPermissionsAsync: h.getForegroundPermissionsAsync,
  requestForegroundPermissionsAsync: h.requestForegroundPermissionsAsync,
  getCurrentPositionAsync: h.getCurrentPositionAsync,
  hasServicesEnabledAsync: h.hasServicesEnabledAsync,
}));

import { getFreshPosition, positionTime } from '../currentPosition';

const NOW = 1_800_000_000_000;
const COORDS = { latitude: 37.44, longitude: 24.94 };
const GRANTED = { status: 'granted', canAskAgain: true };
const nativeFix = (timestamp: number | undefined) => ({ coords: COORDS, timestamp });

let getCurrentPosition: ReturnType<typeof vi.fn>;
let permissionsQuery: ReturnType<typeof vi.fn> | undefined;

function stubNavigator(withPermissions: boolean) {
  getCurrentPosition = vi.fn();
  permissionsQuery = withPermissions ? vi.fn() : undefined;
  vi.stubGlobal('navigator', {
    geolocation: { getCurrentPosition },
    ...(withPermissions ? { permissions: { query: permissionsQuery } } : {}),
  });
}
const webAnswers = (timestamp: number | undefined) =>
  getCurrentPosition.mockImplementation((ok: (p: unknown) => void) =>
    ok({ coords: COORDS, timestamp }),
  );
const webFails = (code: number) =>
  getCurrentPosition.mockImplementation((_: unknown, bad: (e: unknown) => void) =>
    bad({ code }),
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  h.platform = 'ios';
  h.getForegroundPermissionsAsync.mockReset().mockResolvedValue(GRANTED);
  h.requestForegroundPermissionsAsync.mockReset();
  h.getCurrentPositionAsync.mockReset().mockResolvedValue(nativeFix(NOW - 2000));
  h.hasServicesEnabledAsync.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('getFreshPosition (native)', () => {
  it('returns the position with its own time', async () => {
    await expect(getFreshPosition()).resolves.toEqual({
      kind: 'ok',
      coords: COORDS,
      at: NOW - 2000,
    });
    // An automatic read never shows Android's "turn on location" box.
    expect(h.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 4, mayShowUserSettingsDialog: false });
  });

  it('a tap may show the "turn on location" box', async () => {
    await getFreshPosition({ webMayAsk: true, tapped: true });
    expect(h.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 4, mayShowUserSettingsDialog: true });
  });

  it.each(['ERR_LOCATION_SETTINGS_UNSATISFIED', 'ERR_LOCATION_SERVICES_DISABLED'])(
    'is off, not notFound, when location services are off or their box is refused (%s)',
    async (code) => {
      h.getCurrentPositionAsync.mockRejectedValue(Object.assign(new Error('x'), { code }));
      await expect(getFreshPosition({ tapped: true })).resolves.toEqual({ kind: 'off' });
      await expect(getFreshPosition()).resolves.toEqual({ kind: 'off' });
    },
  );

  it('is off when a reading fails and location services turn out to be off', async () => {
    h.getCurrentPositionAsync.mockRejectedValue(Object.assign(new Error('x'), { code: 'ERR_CURRENT_LOCATION_IS_UNAVAILABLE' }));
    h.hasServicesEnabledAsync.mockResolvedValue(false);
    await expect(getFreshPosition({ tapped: true })).resolves.toEqual({ kind: 'off' });
  });

  it('is off when permission is not granted, and never shows the box', async () => {
    for (const status of ['denied', 'undetermined']) {
      h.getForegroundPermissionsAsync.mockResolvedValue({ status, canAskAgain: true });
      await expect(getFreshPosition()).resolves.toEqual({ kind: 'off' });
    }
    expect(h.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(h.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('is notFound after 15 seconds with no answer', async () => {
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
    const p = getFreshPosition();
    await vi.advanceTimersByTimeAsync(14_999);
    let settled = false;
    void p.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual({ kind: 'notFound' });
  });

  it('is notFound when the lookup throws and location services are on', async () => {
    h.getCurrentPositionAsync.mockRejectedValue(new Error('no fix'));
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
  });

  it('is notFound when the position is older than a minute, ok at a minute', async () => {
    h.getCurrentPositionAsync.mockResolvedValue(nativeFix(NOW - 60_001));
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
    h.getCurrentPositionAsync.mockResolvedValue(nativeFix(NOW - 60_000));
    await expect(getFreshPosition()).resolves.toMatchObject({ kind: 'ok' });
  });

  it('treats a missing timestamp as unknown, so not fresh', async () => {
    h.getCurrentPositionAsync.mockResolvedValue(nativeFix(undefined));
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
  });

  it('treats a slightly future timestamp as now, a far future one as unknown', async () => {
    h.getCurrentPositionAsync.mockResolvedValue(nativeFix(NOW + 5000));
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'ok', coords: COORDS, at: NOW });
    h.getCurrentPositionAsync.mockResolvedValue(nativeFix(NOW + 3_600_000));
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
  });
});

describe('getFreshPosition (web)', () => {
  beforeEach(() => {
    h.platform = 'web';
  });
  const granted = () => {
    stubNavigator(true);
    permissionsQuery!.mockResolvedValue({ state: 'granted' });
  };

  it('granted: reads a new reading and uses the arrival time, not the browser timestamp', async () => {
    granted();
    webAnswers(NOW - 3000);
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'ok', coords: COORDS, at: NOW });
    expect(getCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000,
    });
  });

  it('granted: a missing, stale or odd browser timestamp does not make it stale', async () => {
    granted();
    for (const ts of [undefined, NOW - 600_000, NOW + 3_600_000]) {
      webAnswers(ts);
      await expect(getFreshPosition()).resolves.toEqual({ kind: 'ok', coords: COORDS, at: NOW });
    }
  });

  it('denied: off whatever the option says, without calling getCurrentPosition', async () => {
    for (const opts of [undefined, { webMayAsk: false }, { webMayAsk: true }]) {
      stubNavigator(true);
      permissionsQuery!.mockResolvedValue({ state: 'denied' });
      await expect(getFreshPosition(opts)).resolves.toEqual({ kind: 'off' });
      expect(getCurrentPosition).not.toHaveBeenCalled();
    }
  });

  it('prompt: off without webMayAsk and never calls getCurrentPosition', async () => {
    for (const opts of [undefined, { webMayAsk: false }]) {
      stubNavigator(true);
      permissionsQuery!.mockResolvedValue({ state: 'prompt' });
      await expect(getFreshPosition(opts)).resolves.toEqual({ kind: 'off' });
      expect(getCurrentPosition).not.toHaveBeenCalled();
    }
  });

  it('prompt: reads when webMayAsk is true (Safari can say prompt after a share)', async () => {
    stubNavigator(true);
    permissionsQuery!.mockResolvedValue({ state: 'prompt' });
    webAnswers(NOW - 1000);
    await expect(getFreshPosition({ webMayAsk: true })).resolves.toEqual({
      kind: 'ok',
      coords: COORDS,
      at: NOW,
    });
  });

  it('no Permissions API: off without webMayAsk, never calling getCurrentPosition', async () => {
    stubNavigator(false);
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'off' });
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('Permissions API throws: off without webMayAsk, reads with it', async () => {
    stubNavigator(true);
    permissionsQuery!.mockRejectedValue(new TypeError('unsupported'));
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'off' });
    expect(getCurrentPosition).not.toHaveBeenCalled();
    webAnswers(NOW - 1000);
    await expect(getFreshPosition({ webMayAsk: true })).resolves.toMatchObject({ kind: 'ok' });
  });

  it('a refusal while reading maps to off', async () => {
    stubNavigator(false);
    webFails(1);
    await expect(getFreshPosition({ webMayAsk: true })).resolves.toEqual({ kind: 'off' });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('is notFound on a timeout or unavailable error', async () => {
    for (const code of [2, 3]) {
      granted();
      webFails(code);
      await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
    }
  });

  it('is notFound when there is no geolocation at all', async () => {
    vi.stubGlobal('navigator', {});
    await expect(getFreshPosition({ webMayAsk: true })).resolves.toEqual({ kind: 'notFound' });
  });
});

describe('positionTime', () => {
  it('is the time, clamped to now, null when missing or far ahead', () => {
    expect(positionTime(NOW - 5)).toBe(NOW - 5);
    expect(positionTime(NOW + 5000)).toBe(NOW);
    expect(positionTime(NOW + 60_001)).toBeNull();
    expect(positionTime(undefined)).toBeNull();
    expect(positionTime(Number.NaN)).toBeNull();
  });
});
