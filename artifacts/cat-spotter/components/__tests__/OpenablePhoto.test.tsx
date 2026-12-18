// @vitest-environment jsdom
/**
 * SYC-870 task 10: a photo with the expand mark. The whole photo is the
 * touch target and opens the full-screen view at that photo, stepping through
 * the others. With no photo there is no empty frame.
 */
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/context/LanguageContext', async () => {
  const { TRANSLATIONS: T } = await import('@/lib/i18n');
  return { useLanguage: () => ({ t: (k: string) => (T.en as Record<string, string>)[k] ?? k, language: 'en' }) };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-gesture-handler', async () => (await import('./helpers/zoomMocks')).gestureHandlerMock());
vi.mock('react-native-reanimated', async () => (await import('./helpers/zoomMocks')).reanimatedZoomMock());
vi.mock('@expo/vector-icons', () => ({
  Feather: ({ name }: { name: string }) => <i data-testid="expand-mark" data-name={name} />,
}));
vi.mock('@/hooks/useColors', () => ({
  useColors: () => ({ border: '#ddd', card: '#fff', foreground: '#111', muted: '#eee' }),
}));
vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? <div data-testid="mock-modal">{children}</div> : null,
  };
});
// A server photo "loads" at once; a photo on the phone goes through SightingPhoto.
vi.mock('expo-image', () => ({
  Image: ({ source, onLoad, accessibilityLabel }: { source?: { uri?: string }; onLoad?: () => void; accessibilityLabel?: string }) => {
    React.useEffect(() => onLoad?.(), []);
    return <img data-testid="server-image" data-uri={source?.uri ?? ''} aria-label={accessibilityLabel} />;
  },
}));
vi.mock('@/components/SightingPhoto', () => ({
  SightingPhoto: ({ uri }: { uri?: string }) => <img data-testid="stored-image" data-uri={uri ?? ''} />,
}));

import { OpenablePhoto } from '../OpenablePhoto';
import type { ViewerPhoto } from '../PhotoViewer';

afterEach(cleanup);

const mine: ViewerPhoto = { key: 'cover', label: 'Your photo', uri: 'file:///mine.jpg' };
const face: ViewerPhoto = { key: 'face', label: 'Face photo', uri: 'file:///face.jpg' };
const theirs: ViewerPhoto = { key: 'cat-1', label: 'Sameowl', url: '/api/photos/cat-1' };

describe('OpenablePhoto', () => {
  it('shows the photo with the expand mark, as one button', () => {
    const { getAllByRole, getByTestId } = render(<OpenablePhoto photos={[mine]} />);
    expect(getAllByRole('button')).toHaveLength(1);
    expect(getByTestId('expand-mark').getAttribute('data-name')).toBe('maximize-2');
    expect(getByTestId('stored-image').getAttribute('data-uri')).toBe('file:///mine.jpg');
  });

  it('opens the viewer on a tap anywhere on the photo, and closes it again', () => {
    const { getByRole, queryByTestId, getByTestId } = render(<OpenablePhoto photos={[mine]} />);
    expect(queryByTestId('sighting-photo-viewer')).toBeNull();
    fireEvent.click(getByRole('button'));
    expect(getByTestId('sighting-photo-viewer')).toBeTruthy();
    fireEvent.click(getByTestId('sighting-photo-viewer-close'));
    expect(queryByTestId('sighting-photo-viewer')).toBeNull();
  });

  it('opens at the photo shown and steps through the rest', () => {
    const { getByRole, getByTestId } = render(<OpenablePhoto photos={[mine, face]} index={1} />);
    fireEvent.click(getByRole('button'));
    expect(getByTestId('photo-viewer-count').textContent).toBe('Photo 2 of 2');
  });

  it('shows a server photo and opens it once it has loaded', () => {
    const { getByRole, getByTestId } = render(<OpenablePhoto photos={[theirs]} />);
    expect(getByTestId('server-image').getAttribute('data-uri')).toContain('/api/photos/cat-1');
    fireEvent.click(getByRole('button'));
    expect(getByTestId('sighting-photo-viewer')).toBeTruthy();
  });

  it('is named for a screen reader by the photo and what a tap does', () => {
    const { getByRole } = render(<OpenablePhoto photos={[mine]} />);
    expect(getByRole('button').getAttribute('aria-label')).toBe('Your photo, Show the photo full screen');
  });

  it('can be named by the words shown beside it', () => {
    const { getByRole } = render(<OpenablePhoto photos={[face]} label="Your photo" />);
    expect(getByRole('button').getAttribute('aria-label')).toBe('Your photo, Show the photo full screen');
  });

  it('draws no empty frame when there is no photo', () => {
    expect(render(<OpenablePhoto photos={[]} />).container.innerHTML).toBe('');
    cleanup();
    const bare = render(<OpenablePhoto photos={[{ key: 'x', label: 'Your photo' }]} />);
    expect(bare.container.innerHTML).toBe('');
  });
});
