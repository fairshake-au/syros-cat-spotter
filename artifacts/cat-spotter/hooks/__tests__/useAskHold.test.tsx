// @vitest-environment jsdom
/**
 * SYC-871 (S5): an ask from the card, or the automatic one, holds the map back
 * for at most MAP_START_WAIT_MS. Each new ask gets its own time.
 */
import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_START_WAIT_MS } from '@/lib/mapStart';
import type { AskFrom } from '@/lib/locationAsk';
import { useAskHold } from '../useAskHold';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useAskHold', () => {
  it('is not over while nothing is asked', () => {
    const { result } = renderHook(() => useAskHold(null, 0));
    expect(result.current).toBe(false);
  });

  it.each(['card', 'auto'] as const)('an ask from %s is over after MAP_START_WAIT_MS, not before', (from) => {
    const { result } = renderHook(() => useAskHold(from, 1));
    act(() => vi.advanceTimersByTime(MAP_START_WAIT_MS - 1));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('a new ask starts its own time', () => {
    const { result, rerender } = renderHook(({ from, seq }: { from: AskFrom; seq: number }) => useAskHold(from, seq), {
      initialProps: { from: 'auto' as AskFrom, seq: 1 },
    });
    act(() => vi.advanceTimersByTime(MAP_START_WAIT_MS));
    expect(result.current).toBe(true);
    rerender({ from: null, seq: 1 });
    expect(result.current).toBe(false);
    rerender({ from: 'card', seq: 2 });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(MAP_START_WAIT_MS));
    expect(result.current).toBe(true);
  });

  it('two asks in a row from the same place each get their own time (re-review 4)', () => {
    const { result, rerender } = renderHook(({ from, seq }: { from: AskFrom; seq: number }) => useAskHold(from, seq), {
      initialProps: { from: 'auto' as AskFrom, seq: 1 },
    });
    act(() => vi.advanceTimersByTime(MAP_START_WAIT_MS - 1000));
    rerender({ from: 'auto', seq: 2 });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(MAP_START_WAIT_MS - 1001));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });
});
