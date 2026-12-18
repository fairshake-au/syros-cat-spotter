import { extrasOf, type PendingSighting } from './offlineQueue';
import type { ViewerPhoto } from '@/components/PhotoViewer';

const LABEL = { first: 'yourPhoto', face: 'extraPhotoFaceLabel', body: 'extraPhotoBodyLabel' } as const;

/**
 * A spot's own photos (first, face, body) as the full-screen view wants them,
 * each named in the reader's language. A photo with nothing to show is left out.
 */
export function spotViewerPhotos(
  photos: { role: 'first' | 'face' | 'body'; uri?: string; base64?: string }[],
  t: (key: string) => string,
): ViewerPhoto[] {
  return photos
    .filter((p) => !!p.uri || !!p.base64)
    // One photo for each role, so React never sees two with the same key.
    .filter((p, i, all) => all.findIndex((q) => q.role === p.role && (!!q.uri || !!q.base64)) === i)
    .map((p) => ({ key: p.role, label: t(LABEL[p.role]), uri: p.uri, base64: p.base64 }));
}

/**
 * A queued spot's photos, cover first (the face photo when there is one, as
 * `coverOf` says), then the first, then the body, each shown once.
 */
export function queuedViewerPhotos(item: PendingSighting, t: (key: string) => string): ViewerPhoto[] {
  const extras = extrasOf(item);
  const face = extras.find((e) => e.role === 'face');
  const body = extras.find((e) => e.role === 'body');
  const first = { role: 'first' as const, uri: item.photoUri, base64: item.photoBase64 };
  return spotViewerPhotos(
    [
      ...(face ? [{ role: 'face' as const, uri: face.photoUri, base64: face.photoBase64 }] : []),
      first,
      ...(body ? [{ role: 'body' as const, uri: body.photoUri, base64: body.photoBase64 }] : []),
    ],
    t,
  );
}
