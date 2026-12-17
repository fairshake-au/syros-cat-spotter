// @vitest-environment jsdom
/**
 * SYC-871: what "Use where I am now" does on the Spot screen. The tap is the
 * spotter asking, so a phone that was never asked is asked first; the pin comes
 * only from a fresh reading, never from what the ask hands back; and the answer
 * belongs to its photo.
 */
import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getFreshPosition = vi.hoisted(() => vi.fn());
vi.mock('@/lib/currentPosition', () => ({ getFreshPosition }));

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

function setup(over: Partial<Props> = {}) {
  const onFound = vi.fn();
  const askAndLocate = vi.fn().mockResolvedValue(REMEMBERED);
  const base: Props = { photo: photoA, sending: false, permission: 'granted', askAndLocate, onFound };
  const hook = renderHook((p: Props) => useUseHere(p), { initialProps: { ...base, ...over } });
  return { ...hook, onFound, askAndLocate, base };
}

beforeEach(() => {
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
    expect(getFreshPosition).toHaveBeenCalledWith({ webMayAsk: true });
    expect(onFound).toHaveBeenCalledWith(HERE);
  });

  it('denied for good answers off at once, with no ask and no lookup', async () => {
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

  it.each(['not-asked', 'denied-can-ask'] as const)(
    'with permission %s, asks first, then looks up, and never uses what the ask returned',
    async (permission) => {
      const order: string[] = [];
      const { result, onFound, askAndLocate } = setup({ permission });
      askAndLocate.mockImplementation(async () => {
        order.push('ask');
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
      expect(onFound).toHaveBeenCalledTimes(1);
      expect(onFound).toHaveBeenCalledWith(HERE);
    },
  );

  it('answers off when the ask ended in a refusal, and moves nothing', async () => {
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
