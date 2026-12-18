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
    .map((p) => ({ key: p.role, label: t(LABEL[p.role]), uri: p.uri, base64: p.base64 }));
}
