import { coverOf, extrasOf, type PendingSighting } from './offlineQueue';
import { keepReviewPhotos } from './pendingPhotos';

/**
 * SYC-870: finishing a queued spot. Copy its photos under the sighting's
 * review keys so the result screens can show them, THEN remove the queued
 * item, so a finished spot can never come back. If a copy fails the item is
 * still removed and that photo is simply absent.
 */
export async function keepThenRemove(
  sightingId: number,
  item: PendingSighting,
  remove: (localId: string) => Promise<void>,
): Promise<void> {
  const cover = coverOf(item);
  await keepReviewPhotos(sightingId, [
    { uri: cover.uri, base64: cover.base64 },
    { role: 'first', uri: item.photoUri, base64: item.photoBase64 },
    ...extrasOf(item).map((e) => ({
      role: e.role,
      uri: e.photoUri,
      base64: e.photoBase64,
    })),
  ]).catch(() => {});
  await remove(item.localId);
}
