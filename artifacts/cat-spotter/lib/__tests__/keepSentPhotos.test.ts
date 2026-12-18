/**
 * SYC-870: what is kept when a spot is sent at once. Nothing for a spot kept
 * in the review list (its item holds the photos) and nothing for a photo that
 * is not a cat, which the spotter never sees again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { keepReviewPhotos } = vi.hoisted(() => ({ keepReviewPhotos: vi.fn(async () => {}) }));
vi.mock('../pendingPhotos', () => ({ keepReviewPhotos, deleteReviewPhoto: vi.fn() }));

import { keepSentPhotos } from '../reviewPhotos';

const photo = { uri: 'u1', base64: 'b1' };
const face = { role: 'face' as const, photo: { uri: 'u2', base64: 'b2' } };
const base = { sightingId: 7, isCatPhoto: true, keptInList: false, photo, inUse: [face], coverUri: 'u2' };

beforeEach(() => keepReviewPhotos.mockClear());

describe('keepSentPhotos', () => {
  it('keeps the first photo and the extras, naming the cover', async () => {
    await keepSentPhotos(base);
    expect(keepReviewPhotos).toHaveBeenCalledWith(
      7,
      [
        { role: 'first', uri: 'u1', base64: 'b1' },
        { role: 'face', uri: 'u2', base64: 'b2' },
      ],
      'u2',
    );
  });

  it('keeps nothing for a spot kept in the review list', async () => {
    await keepSentPhotos({ ...base, keptInList: true });
    expect(keepReviewPhotos).not.toHaveBeenCalled();
  });

  it('keeps nothing when the photo is not a cat', async () => {
    await keepSentPhotos({ ...base, isCatPhoto: false });
    expect(keepReviewPhotos).not.toHaveBeenCalled();
  });
});
