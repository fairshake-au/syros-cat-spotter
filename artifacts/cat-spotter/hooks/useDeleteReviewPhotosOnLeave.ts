import { useEffect } from 'react';
import { deleteReviewPhoto } from '@/lib/pendingPhotos';

/**
 * SYC-870: a spot's photos are kept for the result screens, and go when the
 * spotter leaves the result screen (or it moves to another sighting).
 * `active` is true once there is a result. Before that nothing is registered,
 * so StrictMode's mount-unmount-mount in development deletes nothing.
 */
export function useDeleteReviewPhotosOnLeave(
  sightingId: number | undefined,
  active: boolean,
): void {
  useEffect(() => {
    if (!active || sightingId === undefined) return;
    return () => {
      deleteReviewPhoto(sightingId).catch(() => {});
    };
  }, [active, sightingId]);
}
