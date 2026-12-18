// @vitest-environment jsdom
/**
 * SYC-871: what "Use where I am now" does on the Spot screen. The tap is the
 * spotter asking, so a phone that was never asked is asked first; the pin comes
 * only from a fresh reading, never from what the ask hands back; and the answer
 * belongs to its photo.
 */
import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getFreshPosition = vi.hoisted(() => vi.fn());
vi.mock('@/lib/currentPosition', () => ({ getFreshPosition }));
const os = vi.hoisted(() => ({ current: 'web' }));
vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return { ...rn, Platform: { ...(rn.Platform as object), get OS() { return os.current; } } };
});

import { useUseHere } from '../useUseHere';

const HERE = { latitude: 37.4392, longitude: 24.9381 };
const REMEMBERED = { latitude: 37.5, longitude: 24.5 };
const photoA = { uri: 'a' };
const photoB = { uri: 'b' };

type Props = Parameters<typeof useUseHere>[0];

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Outcome =
  | { kind: 'fresh'; coords: typeof HERE; at: number }
  | { kind: 'remembered' }
  | { kind: 'refused' }
  | { kind: 'none' };
/** An ask that reports `outcome`, as the provider's askAndLocate does, when it ends. */
const asking = (outcome: Outcome, gate?: Promise<unknown>) =>
  async (report?: (o: Outcome) => void) => {
    await gate;
    report?.(outcome);
    return outcome.kind === 'fresh' ? outcome.coords : outcome.kind === 'remembered' ? REMEMBERED : null;
  };

function setup(over: Partial<Props> = {}) {
  const onFound = vi.fn();
  // By default the ask hands back only a remembered position.
  const askAndLocate = vi.fn<(report?: (o: Outcome) => void) => Promise<unknown>>(asking({ kind: 'remembered' }));
  const recheck = vi.fn().mockResolvedValue(undefined);
  const base: Props = { photo: photoA, sending: false, pinMoves: 0, dropped: 0, permission: 'granted', askAndLocate, recheck, onFound };
  const hook = renderHook((p: Props) => useUseHere(p), { initialProps: { ...base, ...over } });
  return { ...hook, onFound, askAndLocate, recheck, base };
}

beforeEach(() => {
  os.current = 'web';
  getFreshPosition.mockReset();
  getFreshPosition.mockResolvedValue({ kind: 'ok', coords: HERE, at: 1 });
});

describe('the lookup', () => {
  it('with permission granted, looks up a fresh position (the web may ask) and hands it over', async () => {
    const { result, onFound, askAndLocate } = setup();
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('ok');
    expect(askAndLocate).not.toHaveBeenCalled();
    expect(getFreshPosition).toHaveBeenCalledWith({ webMayAsk: true, tapped: true });
    expect(onFound).toHaveBeenCalledWith(HERE, 1);
  });

  it.each(['ios', 'android'])('on %s, denied for good answers off at once, with no ask and no lookup', async (platform) => {
    os.current = platform;
    const { result, onFound, askAndLocate } = setup({ permission: 'denied-final' });
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('off');
    expect(askAndLocate).not.toHaveBeenCalled();
    expect(getFreshPosition).not.toHaveBeenCalled();
    expect(onFound).not.toHaveBeenCalled();
  });

  it('on the web, denied for good still reads the live state: allowed in the address bar since, it finds the spotter, and the screen learns it is allowed', async () => {
    const { result, onFound, askAndLocate, recheck } = setup({ permission: 'denied-final' });
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('ok');
    expect(askAndLocate).not.toHaveBeenCalled();
    expect(getFreshPosition).toHaveBeenCalledTimes(1);
    expect(onFound.mock.calls[0][0]).toEqual(HERE);
    // The provider's own re-read, handed this reading so nothing is read twice.
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(recheck).toHaveBeenCalledWith({ coords: HERE, at: 1 });
  });

  it('on the web, denied for good and still blocked answers off, and the screen is not told otherwise', async () => {
    getFreshPosition.mockResolvedValue({ kind: 'off' });
    const { result, onFound, recheck } = setup({ permission: 'denied-final' });
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('off');
    expect(onFound).not.toHaveBeenCalled();
    expect(recheck).not.toHaveBeenCalled();
  });

  it('with permission already granted, the screen is not re-read', async () => {
    const { result, recheck } = setup();
    await act(async () => {
      await result.current();
    });
    expect(recheck).not.toHaveBeenCalled();
  });

  it.each(['not-asked', 'denied-can-ask'] as const)(
    'with permission %s, one ask and one read in all: a fresh position from the ask is used, nothing else is read',
    async (permission) => {
      const { result, onFound, askAndLocate } = setup({ permission });
      askAndLocate.mockImplementation(asking({ kind: 'fresh', coords: HERE, at: 5 }));
      let answer;
      await act(async () => {
        answer = await result.current();
      });
      expect(answer).toBe('ok');
      expect(askAndLocate).toHaveBeenCalledTimes(1);
      expect(getFreshPosition).not.toHaveBeenCalled();
      expect(onFound).toHaveBeenCalledTimes(1);
      // With the reading's time, so a newer reading can replace it later.
      expect(onFound).toHaveBeenCalledWith(HERE, 5);
    },
  );

  it('a fresh position from the ask with no known time is timed now', async () => {
    const { result, onFound, askAndLocate } = setup({ permission: 'not-asked' });
    askAndLocate.mockImplementation(async (report?: (o: Outcome) => void) => {
      report?.({ kind: 'fresh', coords: HERE, at: null } as unknown as Outcome);
      return HERE;
    });
    const before = Date.now();
    await act(async () => {
      await result.current();
    });
    expect(onFound.mock.calls[0][1]).toBeGreaterThanOrEqual(before);
  });

  it.each(['web', 'ios', 'android'])(
    'on %s, only a remembered position from the ask leads to one fresh read, and that is what is used',
    async (platform) => {
      os.current = platform;
      const order: string[] = [];
      const { result, onFound, askAndLocate } = setup({ permission: 'not-asked' });
      askAndLocate.mockImplementation(async (report?: (o: Outcome) => void) => {
        order.push('ask');
        report?.({ kind: 'remembered' });
        return REMEMBERED;
      });
      getFreshPosition.mockImplementation(async () => {
        order.push('fresh');
        return { kind: 'ok', coords: HERE, at: 1 };
      });
      await act(async () => {
        await result.current();
      });
      expect(order).toEqual(['ask', 'fresh']);
      expect(getFreshPosition).toHaveBeenCalledWith({ webMayAsk: true, tapped: true });
      expect(onFound).toHaveBeenCalledTimes(1);
      expect(onFound.mock.calls[0][0]).toEqual(HERE);
    },
  );

  it.each(['web', 'ios', 'android'])('on %s, a refusal in the ask answers off and reads nothing', async (platform) => {
    os.current = platform;
    const { result, onFound, askAndLocate } = setup({ permission: 'not-asked' });
    askAndLocate.mockImplementation(asking({ kind: 'refused' }));
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('off');
    expect(getFreshPosition).not.toHaveBeenCalled();
    expect(onFound).not.toHaveBeenCalled();
  });

  it.each(['web', 'ios', 'android'])('on %s, an ask that found nothing answers notFound and reads nothing', async (platform) => {
    os.current = platform;
    const { result, onFound, askAndLocate } = setup({ permission: 'not-asked' });
    askAndLocate.mockImplementation(asking({ kind: 'none' }));
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('notFound');
    expect(getFreshPosition).not.toHaveBeenCalled();
    expect(onFound).not.toHaveBeenCalled();
  });

  it('answers off when the fresh read finds location off, and moves nothing', async () => {
    getFreshPosition.mockResolvedValue({ kind: 'off' });
    const { result, onFound } = setup({ permission: 'not-asked' });
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('off');
    expect(onFound).not.toHaveBeenCalled();
  });

  it('answers notFound when no reading arrives, and moves nothing', async () => {
    getFreshPosition.mockResolvedValue({ kind: 'notFound' });
    const { result, onFound } = setup();
    let answer;
    await act(async () => {
      answer = await result.current();
    });
    expect(answer).toBe('notFound');
    expect(onFound).not.toHaveBeenCalled();
  });
});

describe('the answer belongs to its photo', () => {
  it('a photo replaced while it looks gets nothing', async () => {
    const lookup = deferred<unknown>();
    getFreshPosition.mockReturnValue(lookup.promise);
    const { result, rerender, onFound, base } = setup();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current();
    });
    rerender({ ...base, photo: photoB });
    await act(async () => {
      lookup.resolve({ kind: 'ok', coords: HERE, at: 1 });
      await pending;
    });
    expect(onFound).not.toHaveBeenCalled();
  });

  it('a photo discarded while it looks gets nothing', async () => {
    const lookup = deferred<unknown>();
    getFreshPosition.mockReturnValue(lookup.promise);
    const { result, rerender, onFound, base } = setup();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current();
    });
    rerender({ ...base, photo: null });
    await act(async () => {
      lookup.resolve({ kind: 'ok', coords: HERE, at: 1 });
      await pending;
    });
    expect(onFound).not.toHaveBeenCalled();
  });

  it('a spot being sent while it looks gets nothing', async () => {
    const lookup = deferred<unknown>();
    getFreshPosition.mockReturnValue(lookup.promise);
    const { result, rerender, onFound, base } = setup();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current();
    });
    rerender({ ...base, sending: true });
    await act(async () => {
      lookup.resolve({ kind: 'ok', coords: HERE, at: 1 });
      await pending;
    });
    expect(onFound).not.toHaveBeenCalled();
  });

  it('a photo replaced while the phone asks never goes on to look', async () => {
    const ask = deferred<unknown>();
    const { result, rerender, onFound, askAndLocate, base } = setup({ permission: 'not-asked' });
    askAndLocate.mockReturnValue(ask.promise);
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current();
    });
    rerender({ ...base, permission: 'not-asked', photo: photoB });
    await act(async () => {
      ask.resolve(null);
      await pending;
    });
    expect(getFreshPosition).not.toHaveBeenCalled();
    expect(onFound).not.toHaveBeenCalled();
  });
});

describe('an ask nobody answers', () => {
  afterEach(() => vi.useRealTimers());

  it('on the web gives up after 15 s with notFound, and never goes on to look', async () => {
    vi.useFakeTimers();
    const ask = deferred<unknown>();
    const { result, onFound, askAndLocate } = setup({ permission: 'not-asked' });
    askAndLocate.mockReturnValue(ask.promise);
    let answer: unknown = 'pending';
    act(() => {
      void result.current().then((a) => (answer = a));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_999);
    });
    expect(answer).toBe('pending');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(answer).toBe('notFound');
    // The prompt is answered at last: too late to move the pin.
    await act(async () => {
      ask.resolve(HERE);
    });
    expect(getFreshPosition).not.toHaveBeenCalled();
    expect(onFound).not.toHaveBeenCalled();
  });

  it('a phone never times out while its permission box is up', async () => {
    vi.useFakeTimers();
    os.current = 'ios';
    const ask = deferred<unknown>();
    const { result, onFound, askAndLocate } = setup({ permission: 'not-asked' });
    askAndLocate.mockImplementation(asking({ kind: 'remembered' }, ask.promise));
    let answer: unknown = 'pending';
    act(() => {
      void result.current().then((a) => (answer = a));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(answer).toBe('pending');
    await act(async () => {
      ask.resolve(null);
    });
    expect(answer).toBe('ok');
    expect(onFound.mock.calls[0][0]).toEqual(HERE);
  });

  it('an ask answered in time is not cut short, and the lookup keeps its own limit', async () => {
    vi.useFakeTimers();
    const { result, onFound } = setup({ permission: 'not-asked' });
    await act(async () => {
      await result.current();
    });
    expect(onFound.mock.calls[0][0]).toEqual(HERE);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(onFound).toHaveBeenCalledTimes(1);
  });
});

describe('the spotter moves the pin while it looks', () => {
  it('their move wins: the answer is dropped, with no message', async () => {
    const lookup = deferred<unknown>();
    getFreshPosition.mockReturnValue(lookup.promise);
    const { result, rerender, onFound, base } = setup();
    let answer: unknown;
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current().then((a) => (answer = a));
    });
    rerender({ ...base, pinMoves: 1 });
    await act(async () => {
      lookup.resolve({ kind: 'ok', coords: HERE, at: 1 });
      await pending;
    });
    expect(onFound).not.toHaveBeenCalled();
    expect(answer).toBe('ok');
  });

  it('a move while the phone asks also stops it, and an off answer says nothing', async () => {
    const ask = deferred<unknown>();
    getFreshPosition.mockResolvedValue({ kind: 'off' });
    const { result, rerender, askAndLocate, base } = setup({ permission: 'not-asked' });
    askAndLocate.mockReturnValue(ask.promise);
    let answer: unknown;
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current().then((a) => (answer = a));
    });
    rerender({ ...base, permission: 'not-asked', pinMoves: 1 });
    await act(async () => {
      ask.resolve(null);
      await pending;
    });
    expect(answer).toBe('ok');
  });

  it('a pin moved before the tap is still replaced', async () => {
    const { result, onFound } = setup({ pinMoves: 3 });
    await act(async () => {
      await result.current();
    });
    expect(onFound.mock.calls[0][0]).toEqual(HERE);
  });
});

describe('the spotter closes the question while it looks (SYC-871)', () => {
  it('a lookup the screen dropped moves nothing and says nothing', async () => {
    const lookup = deferred<unknown>();
    getFreshPosition.mockReturnValue(lookup.promise);
    const { result, rerender, onFound, base } = setup();
    let answer: unknown;
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current().then((a) => (answer = a));
    });
    rerender({ ...base, dropped: 1 });
    await act(async () => {
      lookup.resolve({ kind: 'ok', coords: HERE, at: 1 });
      await pending;
    });
    expect(onFound).not.toHaveBeenCalled();
    expect(answer).toBe('ok');
  });

  it('a dropped lookup does not stop the next one', async () => {
    const { result, rerender, onFound, base } = setup({ dropped: 2 });
    rerender({ ...base, dropped: 2 });
    await act(async () => {
      await result.current();
    });
    expect(onFound.mock.calls[0][0]).toEqual(HERE);
  });
});
