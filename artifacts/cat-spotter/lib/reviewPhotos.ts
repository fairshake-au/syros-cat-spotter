import { coverOf, extrasOf, type PendingSighting } from './offlineQueue';
import { deleteReviewPhoto, keepReviewPhotos } from './pendingPhotos';

/**
 * SYC-870: finishing a queued spot. Copy its photos under the sighting's
 * review keys so the result screens can show them, THEN remove the queued
 * item, so a finished spot can never come back. If a copy fails the item is
 * still removed and that photo is simply absent.
 *
 * `stillShown` says whether the result screen is still up once the copies are
 * written. If it has gone in the meantime nothing will ever delete them, so
 * they are deleted here instead of waiting for the seven-day sweep.
 */
export async function keepThenRemove(
  sightingId: number,
  item: PendingSighting,
  remove: (localId: string) => Promise<void>,
  stillShown: () => boolean = () => true,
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
  if (!stillShown()) await deleteReviewPhoto(sightingId).catch(() => {});
}

/**
 * The photos of a spot sent at once, by role: the first photo and each extra
 * in use. (The cover is saved separately, under review-<id>.)
 */
export function onlineSpotPhotos(
  photo: { uri: string; base64: string },
  inUse: { role: 'face' | 'body'; photo: { uri: string; base64: string } }[],
): { role: 'first' | 'face' | 'body'; uri: string; base64: string }[] {
  return [
    { role: 'first', uri: photo.uri, base64: photo.base64 },
    ...inUse.map((e) => ({ role: e.role, uri: e.photo.uri, base64: e.photo.base64 })),
  ];
}
