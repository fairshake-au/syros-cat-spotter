import { describe, expect, it } from 'vitest';
import { spotViewerPhotos } from '../spotViewerPhotos';

const t = (k: string) => k;

describe('spotViewerPhotos', () => {
  it('names each photo by its role and keeps their order', () => {
    expect(
      spotViewerPhotos(
        [
          { role: 'first', uri: 'u1', base64: 'b1' },
          { role: 'face', uri: 'u2' },
          { role: 'body', uri: 'u3' },
        ],
        t,
      ),
    ).toEqual([
      { key: 'first', label: 'yourPhoto', uri: 'u1', base64: 'b1' },
      { key: 'face', label: 'extraPhotoFaceLabel', uri: 'u2', base64: undefined },
      { key: 'body', label: 'extraPhotoBodyLabel', uri: 'u3', base64: undefined },
    ]);
  });

  it('leaves out a photo with neither a uri nor bytes', () => {
    expect(spotViewerPhotos([{ role: 'first', uri: '' }], t)).toEqual([]);
  });

  it('is empty with no photos', () => {
    expect(spotViewerPhotos([], t)).toEqual([]);
  });
});
