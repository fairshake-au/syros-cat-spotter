// @vitest-environment jsdom
/**
 * SYC-524: one shared LocationProvider. It never asks for location on mount,
 * reads the position only when permission is already granted, and
 * askAndLocate() is the single way the phone's/browser's location box comes
 * up. Every consumer sees the same permission and coordinates.
 */
import React from 'react';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  platform: 'ios' as string,
  storage: new Map<string, string>(),
  appStateListeners: [] as ((s: string) => void)[],
  deviceId: 'dev-a' as string | null,
  getForegroundPermissionsAsync: vi.fn(),
  requestForegroundPermissionsAsync: vi.fn(),
  getLastKnownPositionAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => h.storage.get(k) ?? null,
    setItem: async (k: string, v: string) => void h.storage.set(k, v),
    removeItem: async (k: string) => void h.storage.delete(k),
  },
}));
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return h.platform;
    },
  },
  AppState: {
    addEventListener: (_: string, cb: (s: string) => void) => {
      h.appStateListeners.push(cb);
      return { remove: () => undefined };
    },
  },
}));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4 },
  getForegroundPermissionsAsync: h.getForegroundPermissionsAsync,
  requestForegroundPermissionsAsync: h.requestForegroundPermissionsAsync,
  getLastKnownPositionAsync: h.getLastKnownPositionAsync,
  getCurrentPositionAsync: h.getCurrentPositionAsync,
}));

vi.mock('@/context/DeviceContext', () => ({
  useDevice: () => ({ deviceId: h.deviceId }),
}));

import { LocationProvider, useAppLocation } from '../../context/LocationContext';
import { LOCATION_CHOICE_KEY } from '@/lib/locationChoice';
import { locationAskView } from '@/lib/locationAsk';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <LocationProvider>{children}</LocationProvider>
);
const FIX = { coords: { latitude: 37.44, longitude: 24.94 } };
const UNDETERMINED = { status: 'undetermined', canAskAgain: true };
const GRANTED = { status: 'granted', canAskAgain: true };
const DENIED_FINAL = { status: 'denied', canAskAgain: false };

const settle = () => act(async () => {});

beforeEach(() => {
  h.platform = 'ios';
  h.storage.clear();
  h.deviceId = 'dev-a';
  h.appStateListeners.length = 0;
  h.getForegroundPermissionsAsync.mockReset().mockResolvedValue(UNDETERMINED);
  h.requestForegroundPermissionsAsync.mockReset().mockResolvedValue(GRANTED);
  h.getLastKnownPositionAsync.mockReset().mockResolvedValue(null);
  h.getCurrentPositionAsync.mockReset().mockResolvedValue(FIX);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('LocationProvider (native)', () => {
  it('never asks on mount', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(h.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(h.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.coords).toBeNull();
    expect(result.current.permission).toBe('not-asked');
    expect(result.current.denied).toBe(false);
  });

  it('treats a permission read that throws as not-asked', async () => {
    h.getForegroundPermissionsAsync.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(result.current.permission).toBe('not-asked');
    expect(result.current.loading).toBe(false);
  });

  it('reads the position on mount when already granted', async () => {
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    expect(result.current.permission).toBe('granted');
    expect(h.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });

  it('reads the remembered choice on mount', async () => {
    h.storage.set(LOCATION_CHOICE_KEY, 'map');
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.choice).toBe('map'));
  });

  it('askAndLocate grants and shares with every consumer', async () => {
    const seen: { a?: ReturnType<typeof useAppLocation>; b?: ReturnType<typeof useAppLocation> } = {};
    const A = () => {
      seen.a = useAppLocation();
      return null;
    };
    const B = () => {
      seen.b = useAppLocation();
      return null;
    };
    render(
      <LocationProvider>
        <A />
        <B />
      </LocationProvider>,
    );
    await settle();
    let returned: unknown;
    await act(async () => {
      returned = await seen.a!.askAndLocate();
    });
    expect(returned).toEqual(FIX.coords);
    for (const c of [seen.a!, seen.b!]) {
      expect(c.coords).toEqual(FIX.coords);
      expect(c.permission).toBe('granted');
      expect(c.choice).toBe('shared');
      expect(c.denied).toBe(false);
      expect(c.loading).toBe(false);
    }
    expect(h.storage.get(LOCATION_CHOICE_KEY)).toBe('shared');
    expect(h.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('askAndLocate refused', async () => {
    h.requestForegroundPermissionsAsync.mockResolvedValue(DENIED_FINAL);
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    let returned: unknown = 'unset';
    await act(async () => {
      returned = await result.current.askAndLocate();
    });
    expect(returned).toBeNull();
    expect(result.current.permission).toBe('denied-final');
    expect(result.current.denied).toBe(true);
    expect(result.current.coords).toBeNull();
    expect(h.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(h.storage.has(LOCATION_CHOICE_KEY)).toBe(false);
  });

  it('askAndLocate timeout', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    vi.useFakeTimers();
    let returned: unknown = 'unset';
    await act(async () => {
      const p = result.current.askAndLocate();
      await vi.advanceTimersByTimeAsync(15000);
      returned = await p;
    });
    expect(returned).toBeNull();
    expect(result.current.denied).toBe(true);
    expect(result.current.coords).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(h.storage.has(LOCATION_CHOICE_KEY)).toBe(false);
  });

  it('a cached fix within 5 minutes is shown while the fresh one is awaited', async () => {
    h.getLastKnownPositionAsync.mockResolvedValue({ coords: { latitude: 1, longitude: 2 } });
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    vi.useFakeTimers();
    await act(async () => {
      const p = result.current.askAndLocate();
      await vi.advanceTimersByTimeAsync(15000);
      await p;
    });
    expect(h.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: 5 * 60 * 1000 });
    expect(result.current.coords).toEqual({ latitude: 1, longitude: 2 });
    expect(result.current.denied).toBe(false);
  });

  it('forgets the choice when the device id changes after the stored choice was cleared (Delete my data)', async () => {
    h.storage.set(LOCATION_CHOICE_KEY, 'map');
    const { result, rerender } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.choice).toBe('map'));
    h.storage.delete(LOCATION_CHOICE_KEY);
    h.deviceId = 'dev-b';
    rerender();
    await waitFor(() => expect(result.current.choice).toBeNull());
  });

  it('keeps the choice when the device id changes and the stored choice is still there (restore)', async () => {
    h.storage.set(LOCATION_CHOICE_KEY, 'shared');
    const { result, rerender } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.choice).toBe('shared'));
    h.deviceId = 'dev-b';
    rerender();
    await settle();
    expect(result.current.choice).toBe('shared');
  });

  it('chooseMap remembers the map choice', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    act(() => result.current.chooseMap());
    await waitFor(() => expect(h.storage.get(LOCATION_CHOICE_KEY)).toBe('map'));
    expect(result.current.choice).toBe('map');
  });

  it('re-reads permission on return to the app', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(result.current.coords).toBeNull();
    // The spotter turned location on in Settings and came back.
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    await act(async () => {
      h.appStateListeners.forEach((cb) => cb('active'));
    });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    expect(result.current.permission).toBe('granted');
    expect(h.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('checked is false on first render and true once the mount read finishes', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    expect(result.current.checked).toBe(false);
    await waitFor(() => expect(result.current.checked).toBe(true));
    // And it stays true when the app is foregrounded again.
    await act(async () => {
      h.appStateListeners.forEach((cb) => cb('active'));
    });
    expect(result.current.checked).toBe(true);
  });

  it('a native position read that rejects (location services off) counts as denied', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    h.getCurrentPositionAsync.mockRejectedValue(new Error('location unavailable'));
    let returned: unknown = 'unset';
    await act(async () => {
      returned = await result.current.askAndLocate();
    });
    expect(returned).toBeNull();
    expect(result.current.permission).toBe('granted');
    expect(result.current.denied).toBe(true);
    expect(result.current.coords).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('a later read that gets a fix clears denied', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    h.getCurrentPositionAsync.mockRejectedValue(new Error('location unavailable'));
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.denied).toBe(true);
    // Location services come back on while the spotter is in Settings.
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    h.getCurrentPositionAsync.mockResolvedValue(FIX);
    await act(async () => {
      h.appStateListeners.forEach((cb) => cb('active'));
    });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    expect(result.current.denied).toBe(false);
  });

  it('permission revoked on return to the app clears coords', async () => {
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    h.getForegroundPermissionsAsync.mockResolvedValue(DENIED_FINAL);
    await act(async () => {
      h.appStateListeners.forEach((cb) => cb('active'));
    });
    await waitFor(() => expect(result.current.coords).toBeNull());
    expect(result.current.permission).toBe('denied-final');
    expect(result.current.denied).toBe(true);
  });

  it('a slow mount read that resolves after a completed ask does not overwrite it', async () => {
    let resolveStale!: (v: unknown) => void;
    h.getForegroundPermissionsAsync.mockReturnValue(
      new Promise((r) => {
        resolveStale = r;
      }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.coords).toEqual(FIX.coords);
    await act(async () => {
      resolveStale(UNDETERMINED);
    });
    await settle();
    expect(result.current.coords).toEqual(FIX.coords);
    expect(result.current.permission).toBe('granted');
    expect(result.current.checked).toBe(true);
  });

  it('loading stays true while an ask runs even if an overlapping read finishes', async () => {
    let resolveRead!: (v: unknown) => void;
    h.getForegroundPermissionsAsync.mockReturnValue(
      new Promise((r) => {
        resolveRead = r;
      }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    let resolveFix!: (v: unknown) => void;
    h.getCurrentPositionAsync.mockReturnValue(
      new Promise((r) => {
        resolveFix = r;
      }),
    );
    let ask!: Promise<unknown>;
    await act(async () => {
      ask = result.current.askAndLocate();
    });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      resolveRead(UNDETERMINED);
    });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      resolveFix(FIX);
      await ask;
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.coords).toEqual(FIX.coords);
  });

  it('checked turns true once permission is read, without waiting for the position', async () => {
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.checked).toBe(true));
    expect(result.current.permission).toBe('granted');
    expect(result.current.coords).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('a stale mount read still leaves checked true', async () => {
    let resolveStale!: (v: unknown) => void;
    h.getForegroundPermissionsAsync.mockReturnValue(
      new Promise((r) => {
        resolveStale = r;
      }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.checked).toBe(false);
    await act(async () => {
      resolveStale(UNDETERMINED);
    });
    await waitFor(() => expect(result.current.checked).toBe(true));
    expect(result.current.coords).toEqual(FIX.coords);
  });

  it('ignores app state changes other than active', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    h.getForegroundPermissionsAsync.mockClear();
    await act(async () => {
      h.appStateListeners.forEach((cb) => cb('background'));
    });
    expect(h.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(result.current.permission).toBe('not-asked');
  });
});

describe('LocationProvider (web)', () => {
  let getCurrentPosition: ReturnType<typeof vi.fn>;
  let permissionState: string;

  beforeEach(() => {
    h.platform = 'web';
    permissionState = 'prompt';
    getCurrentPosition = vi.fn((ok: (p: unknown) => void) => ok(FIX));
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition },
      configurable: true,
    });
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: permissionState }) },
      configurable: true,
    });
  });

  it('never prompts on mount', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(result.current.permission).toBe('not-asked');
    expect(result.current.loading).toBe(false);
  });

  it('reads the position on mount when the browser already allows it', async () => {
    permissionState = 'granted';
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    expect(result.current.permission).toBe('granted');
  });

  it('askAndLocate prompts through getCurrentPosition, then re-reads permission', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    permissionState = 'granted';
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(result.current.coords).toEqual(FIX.coords);
    expect(result.current.permission).toBe('granted');
    expect(h.storage.get(LOCATION_CHOICE_KEY)).toBe('shared');
  });

  it('askAndLocate refused: permission becomes denied-final', async () => {
    getCurrentPosition.mockImplementation((_ok: unknown, fail: (e: unknown) => void) =>
      fail({ code: 1 }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    permissionState = 'denied';
    let returned: unknown = 'unset';
    await act(async () => {
      returned = await result.current.askAndLocate();
    });
    expect(returned).toBeNull();
    expect(result.current.permission).toBe('denied-final');
    expect(result.current.denied).toBe(true);
    expect(result.current.coords).toBeNull();
  });

  it('askAndLocate timeout sets denied without changing the stored choice', async () => {
    getCurrentPosition.mockImplementation((_ok: unknown, fail: (e: unknown) => void) =>
      fail({ code: 3 }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.denied).toBe(true);
    expect(h.storage.has(LOCATION_CHOICE_KEY)).toBe(false);
  });

  it('a refusal (code 1) is denied-final even when the browser still says prompt', async () => {
    getCurrentPosition.mockImplementation((_ok: unknown, fail: (e: unknown) => void) =>
      fail({ code: 1 }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(permissionState).toBe('prompt');
    expect(result.current.permission).toBe('denied-final');
    expect(result.current.denied).toBe(true);
  });

  it('a fix means granted even when the browser still says prompt', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(permissionState).toBe('prompt');
    expect(result.current.permission).toBe('granted');
    expect(result.current.coords).toEqual(FIX.coords);
  });

  it('coming back to the page keeps a fix while the browser still says prompt', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    // A browser answering 'prompt' must still not drop the fix.
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
    expect(result.current.coords).toEqual(FIX.coords);
  });

  it('position unavailable (code 2) counts as denied', async () => {
    getCurrentPosition.mockImplementation((_ok: unknown, fail: (e: unknown) => void) =>
      fail({ code: 2 }),
    );
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.denied).toBe(true);
  });

  it('re-reads permission when the page becomes visible again', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(result.current.coords).toBeNull();
    permissionState = 'granted';
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    expect(result.current.permission).toBe('granted');
  });
});

describe('LocationProvider coordsAt (the position\'s own time)', () => {
  const T = 1_700_000_000_000;

  it('native: set with coords from the fresh position, asked for high accuracy', async () => {
    h.getCurrentPositionAsync.mockResolvedValue({ ...FIX, timestamp: T });
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(result.current.coordsAt).toBeNull();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.coords).toEqual(FIX.coords);
    expect(result.current.coordsAt).toBe(T);
    // askAndLocate is the spotter asking: Android may show its "turn on location" box.
    expect(h.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 4, mayShowUserSettingsDialog: true });
  });

  it('native: the read on mount (or coming back to the app) never shows the "turn on location" box', async () => {
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.coords).toEqual(FIX.coords));
    expect(h.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 4, mayShowUserSettingsDialog: false });
  });

  it('native: a cached fix carries its own time while the fresh one is awaited', async () => {
    h.getLastKnownPositionAsync.mockResolvedValue({
      coords: { latitude: 1, longitude: 2 },
      timestamp: T - 60_000,
    });
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    vi.useFakeTimers();
    await act(async () => {
      const p = result.current.askAndLocate();
      await vi.advanceTimersByTimeAsync(15000);
      await p;
    });
    expect(result.current.coords).toEqual({ latitude: 1, longitude: 2 });
    expect(result.current.coordsAt).toBe(T - 60_000);
  });

  it('a missing or non-numeric timestamp gives coordsAt null, a future one is now, far ahead is unknown', async () => {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.coords).toEqual(FIX.coords);
    expect(result.current.coordsAt).toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(T);
    h.getCurrentPositionAsync.mockResolvedValue({ ...FIX, timestamp: T + 5000 });
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.coordsAt).toBe(T);
    h.getCurrentPositionAsync.mockResolvedValue({ ...FIX, timestamp: T + 3_600_000 });
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.coordsAt).toBeNull();
  });

  it('coords and coordsAt keep their values while a fresh lookup runs', async () => {
    h.getCurrentPositionAsync.mockResolvedValue({ ...FIX, timestamp: T });
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    await act(async () => {
      void result.current.askAndLocate();
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.coords).toEqual(FIX.coords);
    expect(result.current.coordsAt).toBe(T);
  });

  it('web: coordsAt is the arrival time, and a new reading is forced', async () => {
    h.platform = 'web';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T);
    const getCurrentPosition = vi.fn((ok: (p: unknown) => void, _bad?: unknown, _opts?: unknown) =>
      ok({ ...FIX, timestamp: T - 999_999 }),
    );
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition },
      configurable: true,
    });
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: 'prompt' }) },
      configurable: true,
    });
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.askAndLocate();
    });
    expect(result.current.coordsAt).toBe(T);
    expect(getCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 10000,
    });
  });

  it('coordsAt clears with coords when permission is withdrawn', async () => {
    h.getForegroundPermissionsAsync.mockResolvedValue(GRANTED);
    h.getCurrentPositionAsync.mockResolvedValue({ ...FIX, timestamp: T });
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await waitFor(() => expect(result.current.coordsAt).toBe(T));
    h.getForegroundPermissionsAsync.mockResolvedValue(DENIED_FINAL);
    await act(async () => {
      h.appStateListeners.forEach((cb) => cb('active'));
    });
    await waitFor(() => expect(result.current.coords).toBeNull());
    expect(result.current.coordsAt).toBeNull();
  });
});

describe('askAndLocate reports how it ended (SYC-871: one ask and one read for Use where I am now)', () => {
  const T = 1_700_000_000_000;
  async function ask() {
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    const report = vi.fn();
    let returned: unknown;
    await act(async () => {
      returned = await result.current.askAndLocate(report);
    });
    expect(report).toHaveBeenCalledTimes(1);
    return { outcome: report.mock.calls[0][0], returned, result };
  }

  it('native: a new reading is fresh, with its own time', async () => {
    h.getCurrentPositionAsync.mockResolvedValue({ ...FIX, timestamp: T });
    const { outcome, returned } = await ask();
    expect(outcome).toEqual({ kind: 'fresh', coords: FIX.coords, at: T });
    expect(returned).toEqual(FIX.coords);
  });

  it('native: only the remembered position (the new reading timed out) is remembered', async () => {
    h.getLastKnownPositionAsync.mockResolvedValue({ coords: { latitude: 1, longitude: 2 }, timestamp: T });
    h.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    vi.useFakeTimers();
    const report = vi.fn();
    let done!: Promise<unknown>;
    act(() => {
      done = result.current.askAndLocate(report);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
      await done;
    });
    expect(report).toHaveBeenCalledWith({ kind: 'remembered' });
  });

  it('native: a refusal in the phone\'s box is refused', async () => {
    h.requestForegroundPermissionsAsync.mockResolvedValue(DENIED_FINAL);
    const { outcome, returned } = await ask();
    expect(outcome).toEqual({ kind: 'refused' });
    expect(returned).toBeNull();
  });

  it('native: Android\'s "turn on location" box refused is refused, not nothing', async () => {
    h.getCurrentPositionAsync.mockRejectedValue(Object.assign(new Error('x'), { code: 'ERR_LOCATION_SETTINGS_UNSATISFIED' }));
    const { outcome } = await ask();
    expect(outcome).toEqual({ kind: 'refused' });
  });

  it('native: a failed reading with location services on is nothing', async () => {
    h.getCurrentPositionAsync.mockRejectedValue(new Error('no fix'));
    const { outcome } = await ask();
    expect(outcome).toEqual({ kind: 'none' });
  });

  it('native: a tap may show the "turn on location" box', async () => {
    await ask();
    expect(h.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 4, mayShowUserSettingsDialog: true });
  });

  describe('web', () => {
    let getCurrentPosition: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      h.platform = 'web';
      getCurrentPosition = vi.fn((ok: (p: unknown) => void) => ok(FIX));
      Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
      Object.defineProperty(navigator, 'permissions', {
        value: { query: async () => ({ state: 'prompt' }) },
        configurable: true,
      });
    });

    it('an answer is a fresh reading (maximumAge 0), timed when it arrived', async () => {
      const { outcome } = await ask();
      expect(outcome).toMatchObject({ kind: 'fresh', coords: FIX.coords });
      expect(typeof outcome.at).toBe('number');
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    });

    it('a refusal (code 1) is refused; a timeout is nothing', async () => {
      getCurrentPosition.mockImplementation((_: unknown, bad: (e: unknown) => void) => bad({ code: 1 }));
      expect((await ask()).outcome).toEqual({ kind: 'refused' });
      getCurrentPosition.mockImplementation((_: unknown, bad: (e: unknown) => void) => bad({ code: 3 }));
      expect((await ask()).outcome).toEqual({ kind: 'none' });
    });
  });
});

describe('recheck (SYC-871: allowed in the address bar after a refusal)', () => {
  it('web: learns the browser now allows it, and takes the reading it is handed instead of reading again', async () => {
    h.platform = 'web';
    let state = 'denied';
    const getCurrentPosition = vi.fn((ok: (p: unknown) => void) => ok(FIX));
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state }) }, configurable: true });
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    expect(result.current.permission).toBe('denied-final');
    state = 'granted';
    const HERE = { latitude: 37.45, longitude: 24.93 };
    await act(async () => {
      await result.current.recheck({ coords: HERE, at: 123 });
    });
    expect(result.current.permission).toBe('granted');
    expect(result.current.coords).toEqual(HERE);
    expect(result.current.coordsAt).toBe(123);
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  // Re-review 1: Safari's aA menu set to Ask never hides the page, and Safari
  // keeps saying "prompt" after the spotter allows the box.
  it.each([null, 'shared', 'map'] as const)(
    'web: a reading while the browser still says prompt means granted, shared, and kept (stored choice %s)',
    async (stored) => {
      h.platform = 'web';
      if (stored) h.storage.set(LOCATION_CHOICE_KEY, stored);
      let state = 'denied';
      const getCurrentPosition = vi.fn();
      Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
      Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state }) }, configurable: true });
      const { result } = renderHook(() => useAppLocation(), { wrapper });
      await settle();
      expect(result.current.permission).toBe('denied-final');
      state = 'prompt';
      const HERE = { latitude: 37.45, longitude: 24.93 };
      await act(async () => {
        await result.current.recheck({ coords: HERE, at: 123 });
      });
      expect(result.current.permission).toBe('granted');
      expect(result.current.choice).toBe('shared');
      expect(h.storage.get(LOCATION_CHOICE_KEY)).toBe('shared');
      expect(result.current.coords).toEqual(HERE);
      // So the Spot screen shows neither the explain-first card nor an automatic ask.
      expect(
        locationAskView({
          source: 'camera',
          hasPhoto: true,
          permission: result.current.permission,
          choice: result.current.choice,
          platform: 'web',
          answeredThisPhoto: false,
          checked: true,
        }),
      ).toBe('none');
      expect(getCurrentPosition).not.toHaveBeenCalled();
    },
  );

  it('web: a browser that still says denied stays refused, and the reading is not kept', async () => {
    h.platform = 'web';
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: vi.fn() }, configurable: true });
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'denied' }) }, configurable: true });
    const { result } = renderHook(() => useAppLocation(), { wrapper });
    await settle();
    await act(async () => {
      await result.current.recheck({ coords: { latitude: 37.45, longitude: 24.93 }, at: 123 });
    });
    expect(result.current.permission).toBe('denied-final');
    expect(result.current.coords).toBeNull();
    expect(h.storage.has(LOCATION_CHOICE_KEY)).toBe(false);
  });
});
