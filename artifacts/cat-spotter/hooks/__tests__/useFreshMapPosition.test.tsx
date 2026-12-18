// @vitest-environment jsdom
/**
 * SYC-871: a new photo gets a fresh position when the newest one is over a
 * minute old or missing, once per photo, and an answer belongs to the photo it
 * was asked for. The Spot screen reads its source in spotMapStart.test.ts; the
 * timing is tested here without the screen.
 */
import { renderHook } from '@testing-library/react';
import React, { act, StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getFreshPosition = vi.hoisted(() => vi.fn());
vi.mock('@/lib/currentPosition', () => ({ getFreshPosition }));

import { useFreshMapPosition } from '../useFreshMapPosition';

const NOW = 1_800_000_000_000;
const HERE = { latitude: 37.4392, longitude: 24.9381 };
const ELSEWHERE = { latitude: 37.4468, longitude: 24.9402 };
const photoA = { uri: 'a' };
const photoB = { uri: 'b' };

type Props = Parameters<typeof useFreshMapPosition>[0];
const base: Props = { photo: photoA, permission: 'granted', coords: null, coordsAt: null };

/** A lookup the test settles by hand. */
function pending() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

function setup(initial: Partial<Props> = {}) {
  return renderHook((p: Props) => useFreshMapPosition(p), { initialProps: { ...base, ...initial } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  getFreshPosition.mockReset();
  getFreshPosition.mockResolvedValue({ kind: 'ok', coords: HERE, at: NOW });
});
afterEach(() => vi.useRealTimers());

describe('when it looks', () => {
  it('looks once when a photo arrives with no position, allowing the web to read it', async () => {
    const { result } = setup();
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    expect(getFreshPosition).toHaveBeenCalledWith({ webMayAsk: true });
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });

  it('does not look with no photo', async () => {
    setup({ photo: null });
    await act(async () => {});
    expect(getFreshPosition).not.toHaveBeenCalled();
  });

  it.each(['not-asked', 'denied-can-ask', 'denied-final'] as const)(
    'does not look for a spotter who has not shared (%s)',
    async (permission) => {
      const { result } = setup({ permission });
      await act(async () => {});
      expect(getFreshPosition).not.toHaveBeenCalled();
      expect(result.current).toBeNull();
    },
  );

  it('does not look when the position is 59 seconds old, or exactly 60,000 ms old', async () => {
    setup({ coords: HERE, coordsAt: NOW - 59_000 });
    setup({ coords: HERE, coordsAt: NOW - 60_000 });
    await act(async () => {});
    expect(getFreshPosition).not.toHaveBeenCalled();
  });

  it('looks when the position is 60,001 ms old', async () => {
    setup({ coords: HERE, coordsAt: NOW - 60_001 });
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
  });

  it('looks when the position has no known time, and does not call it current', async () => {
    const p = pending();
    getFreshPosition.mockReturnValue(p.promise);
    const { result } = setup({ coords: HERE, coordsAt: null });
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();
  });

  it('works the age out when the photo arrives, not from an earlier render', async () => {
    const { rerender } = setup({ photo: null, coords: HERE, coordsAt: NOW });
    vi.setSystemTime(NOW + 90_000);
    rerender({ ...base, photo: photoA, coords: HERE, coordsAt: NOW });
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
  });

  it('looks once per photo however often it renders, and again for the next photo', async () => {
    const { rerender } = setup();
    await act(async () => {});
    rerender({ ...base });
    rerender({ ...base, coords: HERE, coordsAt: NOW - 120_000 });
    rerender({ ...base, permission: 'granted' });
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    rerender({ ...base, photo: photoB });
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(2);
  });

  it('looks once under StrictMode', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
    renderHook((p: Props) => useFreshMapPosition(p), { initialProps: base, wrapper });
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
  });

  it('a fresh position at photo time means no look, even once it grows old during the same photo', async () => {
    const { rerender } = setup({ coords: HERE, coordsAt: NOW - 10_000 });
    vi.setSystemTime(NOW + 200_000);
    rerender({ ...base, coords: HERE, coordsAt: NOW - 10_000 });
    await act(async () => {});
    expect(getFreshPosition).not.toHaveBeenCalled();
  });
});

describe('permission granted part-way through', () => {
  it('the first photo waits behind the explain card, then looks once the answer is yes', async () => {
    const { result, rerender } = setup({ permission: 'not-asked' });
    await act(async () => {});
    expect(getFreshPosition).not.toHaveBeenCalled();
    rerender({ ...base, permission: 'granted' });
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });

  it('does not look when the answer to the card is no', async () => {
    const { rerender } = setup({ permission: 'not-asked' });
    rerender({ ...base, permission: 'denied-final' });
    await act(async () => {});
    expect(getFreshPosition).not.toHaveBeenCalled();
  });

  it('does not look when the answer arrives with a fresh position of its own', async () => {
    const { rerender } = setup({ permission: 'not-asked' });
    rerender({ ...base, permission: 'granted', coords: HERE, coordsAt: NOW - 2000 });
    await act(async () => {});
    expect(getFreshPosition).not.toHaveBeenCalled();
  });
});

describe('an answer belongs to its photo', () => {
  it('drops an answer that arrives after the photo was replaced, and does not hand it to the new photo', async () => {
    const first = pending();
    const second = pending();
    getFreshPosition.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, rerender } = setup();
    rerender({ ...base, photo: photoB });
    expect(getFreshPosition).toHaveBeenCalledTimes(2);
    await act(async () => first.resolve({ kind: 'ok', coords: ELSEWHERE, at: NOW }));
    expect(result.current).toBeNull();
    await act(async () => second.resolve({ kind: 'ok', coords: HERE, at: NOW }));
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });

  it('drops an answer that arrives after the photo was discarded', async () => {
    const p = pending();
    getFreshPosition.mockReturnValue(p.promise);
    const { result, rerender } = setup();
    rerender({ ...base, photo: null });
    await act(async () => p.resolve({ kind: 'ok', coords: HERE, at: NOW }));
    expect(result.current).toBeNull();
    // ...and a later photo does not pick it up either.
    getFreshPosition.mockReturnValue(pending().promise);
    rerender({ ...base, photo: photoB });
    expect(result.current).toBeNull();
  });

  it('keeps the answer for the photo it was asked for', async () => {
    const p = pending();
    getFreshPosition.mockReturnValue(p.promise);
    const { result } = setup();
    expect(result.current).toBeNull();
    await act(async () => p.resolve({ kind: 'ok', coords: HERE, at: NOW }));
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });

  it('goes away with the photo: the next photo starts with the provider alone', async () => {
    const { result, rerender } = setup();
    await act(async () => {});
    expect(result.current).not.toBeNull();
    getFreshPosition.mockReturnValue(pending().promise);
    rerender({ ...base, photo: photoB });
    expect(result.current).toBeNull();
  });
});

describe('the answers that find nothing', () => {
  it.each([{ kind: 'off' }, { kind: 'notFound' }])('%o leaves the position as the provider has it', async (answer) => {
    getFreshPosition.mockResolvedValue(answer);
    const old = { coords: ELSEWHERE, coordsAt: NOW - 120_000 };
    const { result } = setup(old);
    await act(async () => {});
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ coords: ELSEWHERE, at: NOW - 120_000 });
  });

  it('a position with no known time is not handed on', async () => {
    getFreshPosition.mockResolvedValue({ kind: 'notFound' });
    const { result } = setup({ coords: HERE, coordsAt: null });
    await act(async () => {});
    expect(result.current).toBeNull();
  });
});

describe('the newest reading with a known time wins', () => {
  it('a lookup newer than the provider wins', async () => {
    const { result } = setup({ coords: ELSEWHERE, coordsAt: NOW - 120_000 });
    await act(async () => {});
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });

  it('a provider position that arrives after the lookup wins when it is newer', async () => {
    const { result, rerender } = setup();
    await act(async () => {});
    rerender({ ...base, coords: ELSEWHERE, coordsAt: NOW + 5000 });
    expect(result.current).toEqual({ coords: ELSEWHERE, at: NOW + 5000 });
  });

  it('a provider position older than the lookup loses', async () => {
    const { result, rerender } = setup();
    await act(async () => {});
    rerender({ ...base, coords: ELSEWHERE, coordsAt: NOW - 1000 });
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });

  it('a provider position with no time never beats a lookup', async () => {
    const { result, rerender } = setup();
    await act(async () => {});
    rerender({ ...base, coords: ELSEWHERE, coordsAt: null });
    expect(result.current).toEqual({ coords: HERE, at: NOW });
  });
});

describe('the screen going to the background and back during a lookup', () => {
  it('does not look again and still uses the answer when it comes', async () => {
    const p = pending();
    getFreshPosition.mockReturnValue(p.promise);
    const { result, rerender } = setup();
    // On return the provider re-reads the permission: it can dip and come back.
    rerender({ ...base, permission: 'not-asked' });
    rerender({ ...base, permission: 'granted' });
    rerender({ ...base, permission: 'granted', coords: ELSEWHERE, coordsAt: NOW - 100_000 });
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    await act(async () => p.resolve({ kind: 'ok', coords: HERE, at: NOW + 20_000 }));
    expect(result.current).toEqual({ coords: HERE, at: NOW + 20_000 });
  });

  it('an answer that comes back after the photo changed meanwhile is still dropped', async () => {
    const p = pending();
    getFreshPosition.mockReturnValueOnce(p.promise).mockReturnValue(pending().promise);
    const { result, rerender } = setup();
    rerender({ ...base, permission: 'not-asked' });
    rerender({ ...base, permission: 'granted', photo: photoB });
    await act(async () => p.resolve({ kind: 'ok', coords: ELSEWHERE, at: NOW }));
    expect(result.current).toBeNull();
  });
});

describe('a lookup that finds location off (re-review 3: Android with location services off)', () => {
  it('says so for its photo', async () => {
    getFreshPosition.mockResolvedValue({ kind: 'off' });
    const onOff = vi.fn();
    const { result } = setup({ onOff });
    await act(async () => {});
    expect(onOff).toHaveBeenCalledTimes(1);
    expect(onOff).toHaveBeenCalledWith(photoA);
    expect(result.current).toBeNull();
  });

  it('says nothing for notFound, or for a photo that was replaced meanwhile', async () => {
    const onOff = vi.fn();
    getFreshPosition.mockResolvedValue({ kind: 'notFound' });
    setup({ onOff });
    await act(async () => {});
    expect(onOff).not.toHaveBeenCalled();
    const lookup = pending();
    getFreshPosition.mockReturnValue(lookup.promise);
    const { rerender } = setup({ onOff });
    rerender({ ...base, onOff, photo: photoB });
    await act(async () => {
      lookup.resolve({ kind: 'off' });
    });
    expect(onOff).not.toHaveBeenCalledWith(photoA);
  });
});
