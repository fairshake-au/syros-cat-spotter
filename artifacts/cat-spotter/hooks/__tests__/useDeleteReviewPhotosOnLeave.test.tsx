// @vitest-environment jsdom
import React, { StrictMode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { deleteReviewPhoto } = vi.hoisted(() => ({
  deleteReviewPhoto: vi.fn(async (_id: number) => {}),
}));
vi.mock('@/lib/pendingPhotos', () => ({ deleteReviewPhoto }));

import { useDeleteReviewPhotosOnLeave } from '../useDeleteReviewPhotosOnLeave';

afterEach(() => {
  cleanup();
  deleteReviewPhoto.mockClear();
});

describe('useDeleteReviewPhotosOnLeave', () => {
  it('keeps the photos while the result is on screen and deletes them on leaving', () => {
    const { rerender, unmount } = renderHook(
      ({ active }) => useDeleteReviewPhotosOnLeave(7, active),
      { initialProps: { active: false } },
    );
    rerender({ active: true });
    expect(deleteReviewPhoto).not.toHaveBeenCalled();
    unmount();
    expect(deleteReviewPhoto).toHaveBeenCalledTimes(1);
    expect(deleteReviewPhoto).toHaveBeenCalledWith(7);
  });

  it('deletes nothing when there was no result', () => {
    const { unmount } = renderHook(() => useDeleteReviewPhotosOnLeave(7, false));
    unmount();
    expect(deleteReviewPhoto).not.toHaveBeenCalled();
  });

  it('is not fooled by the StrictMode double mount', () => {
    const { rerender, unmount } = renderHook(
      ({ active }) => useDeleteReviewPhotosOnLeave(7, active),
      { initialProps: { active: false }, wrapper: StrictMode },
    );
    expect(deleteReviewPhoto).not.toHaveBeenCalled();
    rerender({ active: true });
    expect(deleteReviewPhoto).not.toHaveBeenCalled();
    unmount();
    expect(deleteReviewPhoto).toHaveBeenCalledTimes(1);
  });

  it('deletes the old sighting\'s photos when the screen moves to another sighting', () => {
    const { rerender } = renderHook(
      ({ id }) => useDeleteReviewPhotosOnLeave(id, true),
      { initialProps: { id: 7 } },
    );
    rerender({ id: 8 });
    expect(deleteReviewPhoto).toHaveBeenCalledWith(7);
  });
});
