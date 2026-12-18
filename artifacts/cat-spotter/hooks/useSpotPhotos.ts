import { useEffect, useMemo, useRef, useState } from 'react';
import type { ViewerPhoto } from '@/components/PhotoViewer';
import type { PendingSighting } from '@/lib/offlineQueue';
import { listReviewPhotos } from '@/lib/pendingPhotos';
import { queuedViewerPhotos, spotViewerPhotos } from '@/lib/spotViewerPhotos';

/**
 * SYC-870: this spot's own photos for the review screens, cover first. A
 * queued spot shows its own; once finished (the queued item is gone) or for a
 * spot sent at once, the copies kept under its review keys. Until they are
 * read, the cover the route named is shown. Nothing stored means no photos,
 * and so no empty frame.
 */
export function useSpotPhotos(
  sightingId: number | undefined,
  queuedItem: PendingSighting | undefined,
  photoRef: string | undefined,
  t: (key: string) => string,
): ViewerPhoto[] {
  const [kept, setKept] = useState<{ id: number; photos: ViewerPhoto[] } | null>(null);
  const hasItem = !!queuedItem;
  const fromItem = useMemo(() => (queuedItem ? queuedViewerPhotos(queuedItem, t) : []), [queuedItem, t]);
  // The last queued photos, shown for the moment between the item going and the copies being read.
  const lastFromItem = useRef<{ id: number | undefined; photos: ViewerPhoto[] }>({ id: undefined, photos: [] });
  if (hasItem) lastFromItem.current = { id: sightingId, photos: fromItem };

  useEffect(() => {
    if (hasItem) {
      // An earlier read may have found nothing; the item's photos win until a new read lands.
      setKept(null);
      return;
    }
    if (sightingId === undefined) return;
    let live = true;
    listReviewPhotos(sightingId)
      .then((list) => {
        if (live) setKept({ id: sightingId, photos: spotViewerPhotos(list, t) });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // `t` only changes with the language; the photos do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasItem, sightingId]);

  if (hasItem) return fromItem;
  if (kept && kept.id === sightingId) return kept.photos;
  if (lastFromItem.current.id === sightingId && lastFromItem.current.photos.length > 0) {
    return lastFromItem.current.photos;
  }
  return photoRef ? [{ key: 'first', label: t('yourPhoto'), uri: photoRef }] : [];
}
