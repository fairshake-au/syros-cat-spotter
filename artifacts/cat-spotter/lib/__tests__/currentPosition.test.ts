import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  platform: 'ios' as string,
  getForegroundPermissionsAsync: vi.fn(),
  requestForegroundPermissionsAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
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
}));

import { getFreshPosition } from '../currentPosition';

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
    expect(h.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 4 });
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

  it('is notFound when the lookup throws', async () => {
    h.getCurrentPositionAsync.mockRejectedValue(new Error('services off'));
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

  it('returns the position with its own time, asking for a new reading', async () => {
    stubNavigator(true);
    permissionsQuery!.mockResolvedValue({ state: 'granted' });
    webAnswers(NOW - 3000);
    await expect(getFreshPosition()).resolves.toEqual({
      kind: 'ok',
      coords: COORDS,
      at: NOW - 3000,
    });
    expect(getCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000,
    });
  });

  it('is off unless the Permissions API says granted, without asking', async () => {
    for (const state of ['prompt', 'denied']) {
      stubNavigator(true);
      permissionsQuery!.mockResolvedValue({ state });
      await expect(getFreshPosition()).resolves.toEqual({ kind: 'off' });
      expect(getCurrentPosition).not.toHaveBeenCalled();
    }
  });

  it('asks directly where the Permissions API is missing, and maps a refusal to off', async () => {
    stubNavigator(false);
    webFails(1);
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'off' });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('asks directly where the Permissions API throws', async () => {
    stubNavigator(true);
    permissionsQuery!.mockRejectedValue(new TypeError('unsupported'));
    webAnswers(NOW - 1000);
    await expect(getFreshPosition()).resolves.toMatchObject({ kind: 'ok' });
  });

  it('is notFound on a timeout or unavailable error', async () => {
    for (const code of [2, 3]) {
      stubNavigator(true);
      permissionsQuery!.mockResolvedValue({ state: 'granted' });
      webFails(code);
      await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
    }
  });

  it('is notFound when there is no geolocation at all', async () => {
    vi.stubGlobal('navigator', {});
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
  });

  it('is notFound when the position is stale or has no timestamp', async () => {
    stubNavigator(true);
    permissionsQuery!.mockResolvedValue({ state: 'granted' });
    webAnswers(NOW - 120_000);
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
    webAnswers(undefined);
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'notFound' });
  });

  it('clamps a slightly future timestamp to now', async () => {
    stubNavigator(true);
    permissionsQuery!.mockResolvedValue({ state: 'granted' });
    webAnswers(NOW + 2000);
    await expect(getFreshPosition()).resolves.toEqual({ kind: 'ok', coords: COORDS, at: NOW });
  });
});
