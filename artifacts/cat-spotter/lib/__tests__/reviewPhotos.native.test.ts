/**
 * SYC-870 task 9: every photo of a spot is kept until the spotter leaves the
 * result screen. Phone side: photos are files in the app's photos folder.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { files, mtimes, failCopyTo, hangCopy, DOC_DIR } = vi.hoisted(() => ({
  hangCopy: { on: false },
  files: new Map<string, string>(),
  /** Modification time in seconds, as expo-file-system reports it. */
  mtimes: new Map<string, number>(),
  failCopyTo: { match: null as string | null },
  DOC_DIR: 'file:///doc/',
}));
const PHOTOS_DIR = `${DOC_DIR}pending-photos`;

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: DOC_DIR,
  EncodingType: { Base64: 'base64' },
  makeDirectoryAsync: vi.fn(async () => {}),
  copyAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    if (hangCopy.on) await new Promise(() => {});
    if (failCopyTo.match && to.includes(failCopyTo.match)) throw new Error('disk full');
    const content = files.get(from);
    if (content === undefined) throw new Error('source missing');
    files.set(to, content);
  }),
  writeAsStringAsync: vi.fn(async (uri: string, content: string) => {
    files.set(uri, content);
  }),
  readAsStringAsync: vi.fn(async (uri: string) => {
    const content = files.get(uri);
    if (content === undefined) throw new Error('file missing');
    return content;
  }),
  deleteAsync: vi.fn(async (uri: string) => {
    files.delete(uri);
  }),
  getInfoAsync: vi.fn(async (uri: string) =>
    files.has(uri)
      ? { exists: true, modificationTime: mtimes.get(uri) ?? Date.now() / 1000 }
      : { exists: false },
  ),
  readDirectoryAsync: vi.fn(async (dir: string) =>
    [...files.keys()]
      .filter((u) => u.startsWith(`${dir}/`))
      .map((u) => u.slice(dir.length + 1)),
  ),
}));

import {
  cleanupOrphanPhotos,
  deleteAllSightingPhotos,
  deleteReviewPhoto,
  keepReviewPhotos,
  listReviewPhotos,
  reviewPhotoKey,
} from '../pendingPhotos';
import { keepThenRemove } from '../reviewPhotos';

const path = (key: string) => `${PHOTOS_DIR}/${key}.jpg`;
const DAY_S = 24 * 60 * 60;

beforeEach(() => {
  files.clear();
  mtimes.clear();
  failCopyTo.match = null;
  hangCopy.on = false;
});

describe('reviewPhotoKey', () => {
  it('keeps review-<id> for the cover and adds the role for the rest', () => {
    expect(reviewPhotoKey(7)).toBe('review-7');
    expect(reviewPhotoKey(7, 'first')).toBe('review-7-first');
    expect(reviewPhotoKey(7, 'face')).toBe('review-7-face');
    expect(reviewPhotoKey(7, 'body')).toBe('review-7-body');
  });
});

describe('keepReviewPhotos and listReviewPhotos', () => {
  it('copies every photo once, leaves the originals, and lists cover, first, body', async () => {
    files.set(path('q-first'), 'F');
    files.set(path('q-face'), 'C');
    files.set(path('q-body'), 'B');
    await keepReviewPhotos(7, [
      { role: 'body', uri: path('q-body') },
      { uri: path('q-face') },
      { role: 'first', uri: path('q-first') },
      { role: 'face', uri: path('q-face') },
    ]);
    expect(files.get(path('q-first'))).toBe('F');
    expect(files.get(path('q-face'))).toBe('C');
    // The face photo is the cover, so it is saved once, as the cover.
    expect(files.has(path('review-7-face'))).toBe(false);
    expect(await listReviewPhotos(7)).toEqual([
      { role: 'face', uri: path('review-7') },
      { role: 'first', uri: path('review-7-first') },
      { role: 'body', uri: path('review-7-body') },
    ]);
    expect(files.get(path('review-7'))).toBe('C');
  });

  it('with no face photo the first photo is the cover and is saved once', async () => {
    files.set(path('q-first'), 'F');
    await keepReviewPhotos(7, [
      { uri: path('q-first') },
      { role: 'first', uri: path('q-first') },
    ]);
    expect(files.has(path('review-7-first'))).toBe(false);
    expect(await listReviewPhotos(7)).toEqual([{ role: 'first', uri: path('review-7') }]);
  });

  it('keeps the role copy when the cover copy failed, so the photo is not lost', async () => {
    files.set(path('q-face'), 'C');
    failCopyTo.match = 'review-7.jpg';
    await keepReviewPhotos(7, [
      { uri: path('q-face') },
      { role: 'face', uri: path('q-face') },
    ]);
    expect(files.get(path('review-7-face'))).toBe('C');
    expect((await listReviewPhotos(7)).map((p) => p.uri)).toEqual([path('review-7-face')]);
  });

  it('skips a role photo that is the named cover, even when the cover is saved elsewhere', async () => {
    files.set(path('q-face'), 'C');
    files.set(path('review-7'), 'C');
    await keepReviewPhotos(7, [{ role: 'face', uri: path('q-face') }], path('q-face'));
    expect(files.has(path('review-7-face'))).toBe(false);
  });

  it('lists only the photos that exist', async () => {
    files.set(path('review-7-first'), 'F');
    expect(await listReviewPhotos(7)).toEqual([
      { role: 'first', uri: path('review-7-first') },
    ]);
    expect(await listReviewPhotos(8)).toEqual([]);
  });

  it('falls back to the base64 when the source file has gone', async () => {
    await keepReviewPhotos(7, [{ role: 'first', uri: path('gone'), base64: 'AAAA' }]);
    expect(files.get(path('review-7-first'))).toBe('AAAA');
  });

  it('a failed copy leaves that photo absent and never throws', async () => {
    files.set(path('q-first'), 'F');
    files.set(path('q-body'), 'B');
    failCopyTo.match = 'review-7-first';
    await expect(
      keepReviewPhotos(7, [
        { role: 'first', uri: path('q-first') },
        { role: 'body', uri: path('q-body') },
      ]),
    ).resolves.toBeUndefined();
    expect((await listReviewPhotos(7)).map((p) => p.role)).toEqual(['body']);
  });

  it('refuses an id that is not a real sighting id', async () => {
    files.set(path('q'), 'F');
    await keepReviewPhotos(0, [{ uri: path('q') }]);
    expect([...files.keys()]).toEqual([path('q')]);
    expect(await listReviewPhotos(Number.NaN)).toEqual([]);
  });
});

describe('deleteReviewPhoto', () => {
  it('removes all four photos of that sighting and nothing else', async () => {
    for (const k of ['review-7', 'review-7-first', 'review-7-face', 'review-7-body', 'review-70', 'review-8-face']) {
      files.set(path(k), 'x');
    }
    await deleteReviewPhoto(7);
    expect([...files.keys()].sort()).toEqual([path('review-70'), path('review-8-face')]);
  });
});

describe('keepThenRemove (finishing a queued spot)', () => {
  it('keeps the copies and removes the queued item, so the spot cannot come back', async () => {
    files.set(path('q-first'), 'F');
    files.set(path('q-face'), 'C');
    const removed: string[] = [];
    await keepThenRemove(
      7,
      {
        localId: 'q',
        photoUri: path('q-first'),
        extraPhotos: [{ role: 'face', photoUri: path('q-face') }],
      } as never,
      async (id) => {
        removed.push(id);
      },
    );
    expect(removed).toEqual(['q']);
    expect((await listReviewPhotos(7)).map((p) => p.role)).toEqual(['face', 'first']);
    // The cover of a spot with a face photo is the face photo.
    expect(files.get(path('review-7'))).toBe('C');
  });

  it('still removes the item when a copy fails', async () => {
    files.set(path('q-first'), 'F');
    failCopyTo.match = 'review-7';
    const removed: string[] = [];
    await keepThenRemove(
      7,
      { localId: 'q', photoUri: path('q-first') } as never,
      async (id) => {
        removed.push(id);
      },
    );
    expect(removed).toEqual(['q']);
    expect(await listReviewPhotos(7)).toEqual([]);
  });
});

describe('keepThenRemove with a copy that never finishes', () => {
  it('carries on and removes the queued item after about ten seconds', async () => {
    vi.useFakeTimers();
    try {
      files.set(path('q-first'), 'F');
      hangCopy.on = true;
      const removed: string[] = [];
      const done = keepThenRemove(7, { localId: 'q', photoUri: path('q-first') } as never, async (id) => void removed.push(id));
      await vi.advanceTimersByTimeAsync(9_000);
      expect(removed).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_000);
      await done;
      expect(removed).toEqual(['q']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('keepThenRemove when the screen has already gone', () => {
  const item = (): never =>
    ({
      localId: 'q',
      photoUri: path('q-first'),
      extraPhotos: [{ role: 'face', photoUri: path('q-face') }],
    }) as never;

  it('deletes the copies it just wrote, so they do not wait for the seven-day sweep', async () => {
    files.set(path('q-first'), 'F');
    files.set(path('q-face'), 'C');
    const removed: string[] = [];
    await keepThenRemove(7, item(), async (id) => void removed.push(id), () => false);
    expect(removed).toEqual(['q']);
    expect([...files.keys()].filter((k) => k.includes('review-'))).toEqual([]);
  });

  it('keeps them while the screen is still there', async () => {
    files.set(path('q-first'), 'F');
    files.set(path('q-face'), 'C');
    await keepThenRemove(7, item(), async () => {}, () => true);
    expect((await listReviewPhotos(7)).length).toBe(2);
  });
});

describe('the sweep and "Delete my data" cover the new names', () => {
  it('keeps a review photo younger than seven days, deletes one older', async () => {
    const now = Date.now() / 1000;
    for (const k of ['review-7', 'review-7-first', 'review-7-face', 'review-7-body']) {
      files.set(path(k), 'x');
      mtimes.set(path(k), now - 6 * DAY_S);
    }
    await cleanupOrphanPhotos([]);
    expect(files.size).toBe(4);
    for (const k of files.keys()) mtimes.set(k, now - 8 * DAY_S);
    await cleanupOrphanPhotos([]);
    expect(files.size).toBe(0);
  });

  it('"Delete my data" removes them whatever their age', async () => {
    for (const k of ['review-7-first', 'review-7-face', 'review-7-body']) {
      files.set(path(k), 'x');
    }
    await deleteAllSightingPhotos();
    expect(files.size).toBe(0);
  });
});
