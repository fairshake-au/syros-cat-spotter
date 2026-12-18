// @vitest-environment jsdom
/**
 * SYC-871: "Check for matches" asks "Did you see the cat here?" before an
 * untouched Ermoupoli pin is sent or saved. Nothing is sent, saved or queued
 * until it is answered; Yes sends once and counts as the spotter placing the
 * pin. The Spot screen's wiring is read in spotMapStart.test.ts.
 */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ERMOUPOLI } from '@/lib/island';
import type { ReadyMapStart } from '@/lib/mapStart';
import { usePlaceCheck } from '../usePlaceCheck';

const TOWN: ReadyMapStart = { status: 'ready', coords: { ...ERMOUPOLI }, origin: 'town' };
const PHONE: ReadyMapStart = { status: 'ready', coords: { latitude: 37.4392, longitude: 24.9381 }, origin: 'phone', at: 1 };
const LAST: ReadyMapStart = { status: 'ready', coords: { latitude: 37.4392, longitude: 24.9381 }, origin: 'last' };
const photoA = { uri: 'a' };
const photoB = { uri: 'b' };

type Props = Parameters<typeof usePlaceCheck>[0];

function setup(initial: Partial<Props> = {}) {
  const send = vi.fn();
  const markTouched = vi.fn();
  const base: Props = { photo: photoA, start: TOWN, touched: false, send, markTouched };
  const hook = renderHook((p: Props) => usePlaceCheck(p), { initialProps: { ...base, ...initial } });
  return { ...hook, send, markTouched, base: { ...base, ...initial } };
}

describe('Check for matches', () => {
  it('asks, and sends nothing, for an untouched town start', () => {
    const { result, send } = setup();
    act(() => result.current.check());
    expect(result.current.open).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['a start from the phone', { start: PHONE }],
    ['a start from the last position', { start: LAST }],
    ['a town start the spotter has touched', { touched: true }],
  ])('sends at once for %s', (_name, over) => {
    const { result, send } = setup(over);
    act(() => result.current.check());
    expect(result.current.open).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('Yes, it was here', () => {
  it('counts as the spotter placing the pin, closes the question and sends what Check would have sent', () => {
    const { result, send, markTouched } = setup();
    act(() => result.current.check());
    act(() => result.current.yes());
    expect(markTouched).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith();
    expect(result.current.open).toBe(false);
  });

  it('sends once however fast it is tapped', () => {
    const { result, send } = setup();
    act(() => result.current.check());
    act(() => {
      result.current.yes();
      result.current.yes();
      result.current.yes();
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('after it, Check for matches sends without asking (sending failed, the spotter is back on the screen)', () => {
    const { result, send, rerender, base } = setup();
    act(() => result.current.check());
    act(() => result.current.yes());
    send.mockClear();
    rerender({ ...base, touched: true });
    act(() => result.current.check());
    expect(result.current.open).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('Move the pin (close)', () => {
  it('sends nothing, and the next tap asks again if the pin has not moved', () => {
    const { result, send } = setup();
    act(() => result.current.check());
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
    expect(send).not.toHaveBeenCalled();
    act(() => result.current.check());
    expect(result.current.open).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it('a Yes after closing and asking again still sends only once', () => {
    const { result, send } = setup();
    act(() => result.current.check());
    act(() => result.current.close());
    act(() => result.current.check());
    act(() => result.current.yes());
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('while it is open', () => {
  it('closes if a late phone position moves the pin: the question no longer fits', () => {
    const { result, rerender, base, send } = setup();
    act(() => result.current.check());
    expect(result.current.open).toBe(true);
    rerender({ ...base, start: PHONE });
    expect(result.current.open).toBe(false);
    // and it stays closed: it does not come back by itself
    rerender({ ...base, start: TOWN });
    expect(result.current.open).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('closes if the photo is replaced or discarded', () => {
    const { result, rerender, base } = setup();
    act(() => result.current.check());
    rerender({ ...base, photo: photoB });
    expect(result.current.open).toBe(false);
    act(() => result.current.check());
    expect(result.current.open).toBe(true);
    rerender({ ...base, photo: null });
    expect(result.current.open).toBe(false);
  });

  it('a Yes tapped just after the photo was replaced sends nothing', () => {
    const { result, rerender, base, send, markTouched } = setup();
    act(() => result.current.check());
    rerender({ ...base, photo: photoB });
    act(() => result.current.yes());
    expect(send).not.toHaveBeenCalled();
    expect(markTouched).not.toHaveBeenCalled();
  });
});
