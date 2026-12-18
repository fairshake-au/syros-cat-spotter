// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { listReviewPhotos } = vi.hoisted(() => ({
  listReviewPhotos: vi.fn(async (_id: number) => [] as { role: string; uri: string }[]),
}));
vi.mock('@/lib/pendingPhotos', () => ({ listReviewPhotos }));

import type { PendingSighting } from '@/lib/offlineQueue';
import { useSpotPhotos } from '../useSpotPhotos';

const t = (k: string) => k;
const item: PendingSighting = { localId: 'q', photoUri: 'u1', extraPhotos: [{ role: 'face', photoUri: 'u2' }] } as unknown as PendingSighting;

afterEach(() => {
  cleanup();
  listReviewPhotos.mockReset();
  listReviewPhotos.mockImplementation(async () => []);
});

describe('useSpotPhotos', () => {
  it('shows a queued spot\'s own photos, cover first, without reading the store', () => {
    const { result } = renderHook(() => useSpotPhotos(7, item, undefined, t));
    expect(result.current.map((p) => p.key)).toEqual(['face', 'first']);
    expect(listReviewPhotos).not.toHaveBeenCalled();
  });

  it('reads the kept photos for a spot sent at once', async () => {
    listReviewPhotos.mockResolvedValue([
      { role: 'first', uri: 'file:///review-7' },
      { role: 'body', uri: 'file:///review-7-body' },
    ]);
    const { result } = renderHook(() => useSpotPhotos(7, undefined, 'file:///review-7', t));
    // Until they are read, the cover the route named is shown.
    expect(result.current.map((p) => p.uri)).toEqual(['file:///review-7']);
    await waitFor(() => expect(result.current.map((p) => p.key)).toEqual(['first', 'body']));
    expect(listReviewPhotos).toHaveBeenCalledWith(7);
  });

  it('switches to the kept copies once the queued item is gone, without a gap', async () => {
    listReviewPhotos.mockResolvedValue([{ role: 'face', uri: 'file:///review-7' }]);
    const { result, rerender } = renderHook(({ q }) => useSpotPhotos(7, q, undefined, t), {
      initialProps: { q: item as typeof item | undefined },
    });
    rerender({ q: undefined });
    expect(result.current.length).toBeGreaterThan(0);
    await waitFor(() => expect(result.current.map((p) => p.uri)).toEqual(['file:///review-7']));
  });

  it('shows nothing when no photo is stored, so no empty frame', async () => {
    const { result } = renderHook(() => useSpotPhotos(7, undefined, undefined, t));
    await waitFor(() => expect(listReviewPhotos).toHaveBeenCalled());
    expect(result.current).toEqual([]);
  });

  it('shows nothing when the kept photos are gone', async () => {
    const { result } = renderHook(() => useSpotPhotos(7, undefined, 'file:///review-7', t));
    await waitFor(() => expect(result.current).toEqual([]));
  });

  it('does not show another sighting\'s photos', async () => {
    listReviewPhotos.mockResolvedValue([{ role: 'first', uri: 'file:///review-7' }]);
    const { result, rerender } = renderHook(({ id }) => useSpotPhotos(id, undefined, undefined, t), {
      initialProps: { id: 7 },
    });
    await waitFor(() => expect(result.current.length).toBe(1));
    listReviewPhotos.mockResolvedValue([]);
    rerender({ id: 8 });
    expect(result.current).toEqual([]);
  });

  it('does not let an earlier empty read blank the photos when the queued item finishes', async () => {
    // Read once before the queue had loaded the item: nothing stored.
    const { result, rerender } = renderHook(({ q }) => useSpotPhotos(7, q, undefined, t), {
      initialProps: { q: undefined as typeof item | undefined },
    });
    await waitFor(() => expect(listReviewPhotos).toHaveBeenCalledTimes(1));
    rerender({ q: item });
    listReviewPhotos.mockImplementation(() => new Promise(() => {}));
    rerender({ q: undefined });
    expect(result.current.map((p) => p.key)).toEqual(['face', 'first']);
  });

  it('does not show another sighting\'s queued photos after moving on', () => {
    const { result, rerender } = renderHook(({ id, q }) => useSpotPhotos(id, q, undefined, t), {
      initialProps: { id: 7, q: item as typeof item | undefined },
    });
    listReviewPhotos.mockImplementation(() => new Promise(() => {}));
    rerender({ id: 8, q: undefined });
    expect(result.current).toEqual([]);
  });
});
