// @vitest-environment jsdom
/**
 * SYC-869: a tab screen stays mounted and its link parameter sticks, so the
 * screen takes the value and clears it. On a cold load of the web build the
 * clear must wait a tick, or the router is not ready and ignores it.
 */
import { renderHook } from '@testing-library/react';
import { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUsedUpParam } from '../useUsedUpParam';

const GOOD = ['a', 'b'] as const;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useUsedUpParam', () => {
  it('applies a known value at once and clears it a tick later, not in the same tick', () => {
    const apply = vi.fn();
    const clear = vi.fn();
    renderHook(() => useUsedUpParam('a', GOOD, apply, clear));
    expect(apply).toHaveBeenCalledWith('a');
    expect(clear).not.toHaveBeenCalled();
    act(() => vi.runAllTimers());
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('ignores an unknown value and an empty one', () => {
    const apply = vi.fn();
    const clear = vi.fn();
    const { rerender } = renderHook(({ v }) => useUsedUpParam(v, GOOD, apply, clear), {
      initialProps: { v: 'bogus' as string | undefined },
    });
    rerender({ v: undefined });
    act(() => vi.runAllTimers());
    expect(apply).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });

  it('a new value arriving before the tick is applied, and the pending clear still runs once', () => {
    const apply = vi.fn();
    const clear = vi.fn();
    const { rerender } = renderHook(({ v }) => useUsedUpParam(v, GOOD, apply, clear), {
      initialProps: { v: 'a' as string | undefined },
    });
    rerender({ v: 'b' });
    act(() => vi.runAllTimers());
    expect(apply).toHaveBeenNthCalledWith(2, 'b');
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('the value going away before the tick does not cancel the clear', () => {
    const apply = vi.fn();
    const clear = vi.fn();
    const { rerender } = renderHook(({ v }) => useUsedUpParam(v, GOOD, apply, clear), {
      initialProps: { v: 'a' as string | undefined },
    });
    rerender({ v: undefined });
    act(() => vi.runAllTimers());
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('leaving the screen drops a pending clear', () => {
    const clear = vi.fn();
    const { unmount } = renderHook(() => useUsedUpParam('a', GOOD, vi.fn(), clear));
    unmount();
    act(() => vi.runAllTimers());
    expect(clear).not.toHaveBeenCalled();
  });

  it('the same value sent again after it was cleared is applied again', () => {
    const apply = vi.fn();
    const clear = vi.fn();
    const { rerender } = renderHook(({ v }) => useUsedUpParam(v, GOOD, apply, clear), {
      initialProps: { v: 'a' as string | undefined },
    });
    act(() => vi.runAllTimers());
    rerender({ v: undefined });
    rerender({ v: 'a' });
    act(() => vi.runAllTimers());
    expect(apply).toHaveBeenCalledTimes(2);
    expect(clear).toHaveBeenCalledTimes(2);
  });

  it('a re-render with the same value neither re-applies nor cancels the pending clear', () => {
    const apply = vi.fn();
    const clear = vi.fn();
    const { rerender } = renderHook(() => useUsedUpParam('a', GOOD, apply, clear));
    rerender();
    rerender();
    act(() => vi.runAllTimers());
    expect(apply).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('still clears once when React mounts it twice (StrictMode)', () => {
    const clear = vi.fn();
    renderHook(() => useUsedUpParam('spotted', ['spotted'], vi.fn(), clear), { wrapper: StrictMode });
    act(() => vi.runAllTimers());
    expect(clear).toHaveBeenCalledTimes(1);
  });
});
