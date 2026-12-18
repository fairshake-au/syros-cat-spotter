// @vitest-environment jsdom
/**
 * SYC-870 task 9, web side: photos are records in IndexedDB (here, the
 * in-memory fake of its adapter), referred to as `idb:<key>`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: null,
  EncodingType: { Base64: 'base64' },
}));

import {
  cleanupOrphanPhotos,
  deleteAllSightingPhotos,
  deleteReviewPhoto,
  keepReviewPhotos,
  listReviewPhotos,
  setPhotoStoreAdapterForTests,
} from '../pendingPhotos';
import { keepThenRemove } from '../reviewPhotos';
import {
  b64,
  createFakePhotoStore,
  memoryLocalStorage,
  type FakePhotoStore,
} from './fakePhotoStore';

const DAY = 24 * 60 * 60 * 1000;
let fake: FakePhotoStore;

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryLocalStorage());
  fake = createFakePhotoStore();
  setPhotoStoreAdapterForTests(fake.adapter);
});
afterEach(() => {
  setPhotoStoreAdapterForTests(undefined);
  vi.unstubAllGlobals();
});

describe('keepReviewPhotos and listReviewPhotos on the web', () => {
  it('copies stored photos (idb: refs), leaves the originals, lists them in order', async () => {
    fake.seed('q-first', 'F');
    fake.seed('q-face', 'C');
    await keepReviewPhotos(7, [
      { uri: 'idb:q-face' },
      { role: 'first', uri: 'idb:q-first' },
      { role: 'face', uri: 'idb:q-face' },
    ]);
    expect(fake.text('q-first')).toBe('F');
    expect(fake.text('q-face')).toBe('C');
    expect(fake.text('review-7')).toBe('C');
    expect(await listReviewPhotos(7)).toEqual([
      { role: 'face', uri: 'idb:review-7' },
      { role: 'first', uri: 'idb:review-7-first' },
    ]);
  });

  it('copies an idb: photo from store to store, with no base64 round trip or read-back', async () => {
    fake.seed('q-first', 'F');
    const get = vi.spyOn(fake.adapter, 'getPhoto');
    await keepReviewPhotos(7, [{ role: 'first', uri: 'idb:q-first' }]);
    expect(fake.text('review-7-first')).toBe('F');
    expect(get.mock.calls.map((c) => c[0])).toEqual(['q-first']);
  });

  it('keeps an inline photo from its base64', async () => {
    await keepReviewPhotos(7, [{ role: 'body', uri: 'blob:x', base64: b64('B') }]);
    expect(fake.text('review-7-body')).toBe('B');
  });

  it('a photo that cannot be read or stored is absent, and nothing throws', async () => {
    fake.seed('q-first', 'F');
    fake.faults.failPut = (id) => id === 'review-7-first';
    await expect(
      keepReviewPhotos(7, [
        { role: 'first', uri: 'idb:q-first' },
        { role: 'face', uri: 'idb:never-there' },
        { role: 'body', uri: 'blob:x', base64: b64('B') },
      ]),
    ).resolves.toBeUndefined();
    expect((await listReviewPhotos(7)).map((p) => p.role)).toEqual(['body']);
  });
});

describe('deleteReviewPhoto on the web', () => {
  it('removes all four photos of that sighting and nothing else', async () => {
    for (const k of ['review-7', 'review-7-first', 'review-7-face', 'review-7-body', 'review-70']) {
      fake.seed(k, 'x');
    }
    await deleteReviewPhoto(7);
    expect([...fake.photos.keys()]).toEqual(['review-70']);
  });
});

describe('keepThenRemove on the web', () => {
  it('keeps the copies and removes the queued item', async () => {
    fake.seed('q-first', 'F');
    const removed: string[] = [];
    await keepThenRemove(7, { localId: 'q', photoUri: 'idb:q-first' } as never, async (id) => {
      removed.push(id);
    });
    expect(removed).toEqual(['q']);
    expect(fake.text('review-7')).toBe('F');
    // The first photo is the cover here, so it is kept once.
    expect(await listReviewPhotos(7)).toEqual([{ role: 'first', uri: 'idb:review-7' }]);
  });

  it('still removes the item when the copy fails', async () => {
    fake.seed('q-first', 'F');
    fake.faults.failPut = () => true;
    const removed: string[] = [];
    await keepThenRemove(7, { localId: 'q', photoUri: 'idb:q-first' } as never, async (id) => {
      removed.push(id);
    });
    expect(removed).toEqual(['q']);
    expect(await listReviewPhotos(7)).toEqual([]);
  });
});

describe('the sweep and "Delete my data" cover the new names on the web', () => {
  it('keeps a review photo younger than seven days, deletes one older', async () => {
    const now = Date.now();
    for (const k of ['review-7', 'review-7-first', 'review-7-face', 'review-7-body']) {
      fake.seed(k, 'x', now - 6 * DAY);
    }
    await cleanupOrphanPhotos([]);
    expect(fake.photos.size).toBe(4);
    for (const k of fake.photos.keys()) fake.seed(k, 'x', now - 8 * DAY);
    await cleanupOrphanPhotos([]);
    expect(fake.photos.size).toBe(0);
  });

  it('"Delete my data" removes them whatever their age', async () => {
    for (const k of ['review-7-first', 'review-7-face', 'review-7-body']) fake.seed(k, 'x');
    await deleteAllSightingPhotos();
    expect(fake.photos.size).toBe(0);
  });
});
