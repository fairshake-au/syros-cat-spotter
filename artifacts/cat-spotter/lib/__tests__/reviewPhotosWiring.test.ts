/**
 * SYC-870 task 9 wiring. `app/` is outside vitest's render paths, so these
 * scan the source, like reviewRoutes.test.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///doc/' }));


import { onlineSpotPhotos } from '../reviewPhotos';

const read = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');

describe('onlineSpotPhotos', () => {
  const photo = { uri: 'u1', base64: 'b1', fingerprint: 'f', takenAtMs: null };
  const face = { uri: 'u2', base64: 'b2', fingerprint: 'g', takenAtMs: null };
  const body = { uri: 'u3', base64: 'b3', fingerprint: 'h', takenAtMs: null };

  it('is the first photo, then each extra in use, under their roles', () => {
    expect(
      onlineSpotPhotos(photo, [
        { role: 'face', photo: face },
        { role: 'body', photo: body },
      ]),
    ).toEqual([
      { role: 'first', uri: 'u1', base64: 'b1' },
      { role: 'face', uri: 'u2', base64: 'b2' },
      { role: 'body', uri: 'u3', base64: 'b3' },
    ]);
  });

  it('is just the first photo when there are no extras', () => {
    expect(onlineSpotPhotos(photo, [])).toEqual([{ role: 'first', uri: 'u1', base64: 'b1' }]);
  });
});

describe('the result screen', () => {
  const review = read('app/review.tsx');
  const finish = review.slice(
    review.indexOf('const finishAndInvalidate'),
    review.indexOf('// Sending any choice needs signal'),
  );

  it('copies a queued spot\'s photos, then removes the item, when finishing', () => {
    expect(finish).toMatch(/keepThenRemove\(\s*data\.sightingId,\s*queuedItem,\s*remove,\s*\(\) => shownSighting\.current === data\.sightingId,?\s*\)/);
  });

  it('deletes the copies itself if the screen has gone before they are written', () => {
    expect(review).toMatch(/shownSighting = useRef/);
  });

  it('refreshes the app\'s data before the copying, which can take a while', () => {
    expect(finish.indexOf('queryClient.invalidateQueries()')).toBeGreaterThan(-1);
    expect(finish.indexOf('queryClient.invalidateQueries()')).toBeLessThan(finish.indexOf('keepThenRemove('));
  });

  it('does not delete the review photos on finishing (they stay until it closes)', () => {
    expect(finish).not.toMatch(/deleteReviewPhoto/);
  });

  it('deletes them when the screen is left after a result', () => {
    expect(review).toMatch(/useDeleteReviewPhotosOnLeave\(\s*sightingId,\s*!!result\s*\)/);
  });

  it('still deletes straight away when it is not a cat', () => {
    expect(review).toMatch(/deleteReviewPhoto\(\s*data\.sightingId\s*\)/);
  });
});

describe('sending a spot online', () => {
  it('keeps the first, face and body photos beside the cover, through keepSentPhotos', () => {
    const spot = read('app/(tabs)/spot.tsx');
    expect(spot).toMatch(/await keepSentPhotos\(\{[^}]*sightingId: result\.sightingId[^}]*coverUri: cover\.uri/s);
    expect(spot).toMatch(/isCatPhoto: result\.isCatPhoto/);
  });

  it('on "Take another photo" deletes the review photos whenever there is no queued item', () => {
    expect(read('app/review.tsx')).toMatch(/if \(!data\.localId\) deleteReviewPhoto\(data\.sightingId\)/);
  });
});
