import { describe, expect, it } from 'vitest';
import { queuedViewerPhotos, spotViewerPhotos } from '../spotViewerPhotos';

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

  it('keeps only the first photo of a role, so no two share a key', () => {
    expect(
      spotViewerPhotos(
        [
          { role: 'face', uri: 'u1' },
          { role: 'face', uri: 'u2' },
          { role: 'body', uri: 'u3' },
        ],
        t,
      ).map((p) => [p.key, p.uri]),
    ).toEqual([
      ['face', 'u1'],
      ['body', 'u3'],
    ]);
  });

  it('leaves out a photo with neither a uri nor bytes', () => {
    expect(spotViewerPhotos([{ role: 'first', uri: '' }], t)).toEqual([]);
  });

  it('is empty with no photos', () => {
    expect(spotViewerPhotos([], t)).toEqual([]);
  });
});

describe('queuedViewerPhotos', () => {
  it('puts the cover first: the face photo when there is one, then the first, then the body', () => {
    const item = {
      photoUri: 'u1',
      photoBase64: 'b1',
      extraPhotos: [
        { role: 'body', photoUri: 'u3' },
        { role: 'face', photoUri: 'u2', photoBase64: 'b2' },
      ],
    } as never;
    expect(queuedViewerPhotos(item, t).map((p) => [p.key, p.uri])).toEqual([
      ['face', 'u2'],
      ['first', 'u1'],
      ['body', 'u3'],
    ]);
  });

  it('is just the first photo with no extras, so no photo is listed twice', () => {
    expect(queuedViewerPhotos({ photoUri: 'u1' } as never, t).map((p) => p.key)).toEqual(['first']);
  });
});
