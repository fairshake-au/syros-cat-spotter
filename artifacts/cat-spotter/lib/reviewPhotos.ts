import { withTimeout } from './webPhotoStore';
import { coverOf, extrasOf, type PendingSighting } from './offlineQueue';
import { deleteReviewPhoto, keepReviewPhotos } from './pendingPhotos';

/** The most the copying may take before the queued item is removed regardless. */
export const KEEP_COPY_LIMIT_MS = 10_000;

/**
 * SYC-870: finishing a queued spot. Copy its photos under the sighting's
 * review keys so the result screens can show them, THEN remove the queued
 * item, so a finished spot can never come back. If a copy fails the item is
 * still removed and that photo is simply absent. The copying as a whole gets
 * about ten seconds: the copies are best-effort, and the item must go.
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
  await withTimeout(
    keepReviewPhotos(sightingId, [
      { uri: cover.uri, base64: cover.base64 },
      { role: 'first', uri: item.photoUri, base64: item.photoBase64 },
      ...extrasOf(item).map((e) => ({
        role: e.role,
        uri: e.photoUri,
        base64: e.photoBase64,
      })),
    ]),
    KEEP_COPY_LIMIT_MS,
    'Keeping the photos',
  ).catch(() => {});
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

/**
 * The keep step of a spot sent at once: its first, face and body photos, for
 * the result screens (the cover is saved separately). A spot kept in the
 * review list holds its own photos, and a photo that is not a cat is never
 * shown again, so neither is kept.
 */
export async function keepSentPhotos(args: {
  sightingId: number;
  isCatPhoto: boolean;
  keptInList: boolean;
  photo: { uri: string; base64: string };
  inUse: { role: 'face' | 'body'; photo: { uri: string; base64: string } }[];
  /** The uri of the photo saved as the cover. */
  coverUri: string;
}): Promise<void> {
  if (args.keptInList || args.isCatPhoto === false) return;
  await keepReviewPhotos(args.sightingId, onlineSpotPhotos(args.photo, args.inUse), args.coverUri);
}
