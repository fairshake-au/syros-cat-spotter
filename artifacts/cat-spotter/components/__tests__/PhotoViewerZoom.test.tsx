// @vitest-environment jsdom
/**
 * SYC-870 (user-testing-fixes §2): the one full-screen photo view zooms with
 * + and -, steps through several photos, and shows a photo stored on the phone.
 * Pinch, drag and double-tap can't run in jsdom and are checked in the
 * simulator; the buttons, the keyboard, the paging and the reset are tested here.
 */
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS } from '@/lib/i18n';
import { shared, zoomScale } from './helpers/zoomMocks';

vi.mock('@/context/LanguageContext', async () => {
  const { TRANSLATIONS: T } = await import('@/lib/i18n');
  return { useLanguage: () => ({ t: (k: string) => (T.en as Record<string, string>)[k] ?? k, language: 'en' }) };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-gesture-handler', async () => (await import('./helpers/zoomMocks')).gestureHandlerMock());
vi.mock('react-native-reanimated', async () => (await import('./helpers/zoomMocks')).reanimatedZoomMock());
vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    // Escape on the website and the Android back button both reach `onRequestClose`
    // (react-native-web's Modal calls it on Escape: ModalContent.js).
    Modal: ({ visible, onRequestClose, children }: { visible?: boolean; onRequestClose?: () => void; children?: React.ReactNode }) =>
      visible ? (
        <div data-testid="mock-modal">
          <button data-testid="escape" onClick={onRequestClose} />
          {children}
        </div>
      ) : null,
  };
});
vi.mock('expo-image', () => ({
  Image: ({ source, accessibilityLabel }: { source?: { uri?: string }; accessibilityLabel?: string }) => (
    <img data-testid="viewer-image" data-uri={source?.uri ?? ''} aria-label={accessibilityLabel} />
  ),
}));
// A photo on the phone is read through SightingPhoto (a file uri, an idb: reference, or base64).
vi.mock('@/components/SightingPhoto', () => ({
  SightingPhoto: ({ uri, base64, accessibilityLabel }: { uri?: string; base64?: string; accessibilityLabel?: string }) => (
    <img data-testid="stored-image" data-uri={uri ?? ''} data-base64={base64 ?? ''} aria-label={accessibilityLabel} />
  ),
}));

import { PhotoViewer, type ViewerPhoto } from '../PhotoViewer';

const three: ViewerPhoto[] = [
  { key: 'a', label: 'Face photo', url: '/api/photos/one' },
  { key: 'b', label: 'Body photo', uri: 'idb:photo-two' },
  { key: 'c', label: 'Extra photo', base64: 'AAAA' },
];

beforeEach(() => {
  shared.length = 0;
});
afterEach(cleanup);

describe('zoom buttons', () => {
  it('+ and - are labelled with the map\'s zoom words and zoom in steps from 1 up to 5 and back', () => {
    const { getByLabelText } = render(<PhotoViewer photos={three.slice(0, 1)} onClose={() => {}} />);
    const plus = getByLabelText(TRANSLATIONS.en.mapZoomIn);
    const minus = getByLabelText(TRANSLATIONS.en.mapZoomOut);
    expect(zoomScale()).toBe(1);
    fireEvent.click(minus);
    expect(zoomScale(), 'no zooming out past 1').toBe(1);
    fireEvent.click(plus);
    expect(zoomScale()).toBe(1.5);
    for (let i = 0; i < 12; i++) fireEvent.click(plus);
    expect(zoomScale(), 'no zooming in past 5').toBe(5);
    fireEvent.click(minus);
    expect(zoomScale()).toBeLessThan(5);
  });

  it('are native buttons a keyboard reaches with Tab, so Enter and Space press them', () => {
    // A browser turns Enter or Space on a focused <button> into a click; jsdom doesn't, so the click is sent here.
    const { getByLabelText } = render(<PhotoViewer photos={three.slice(0, 1)} onClose={() => {}} />);
    const plus = getByLabelText(TRANSLATIONS.en.mapZoomIn);
    const minus = getByLabelText(TRANSLATIONS.en.mapZoomOut);
    for (const b of [plus, minus]) {
      expect(b.tagName).toBe('BUTTON');
      expect(b.getAttribute('tabindex')).toBe('0');
      expect(b.hasAttribute('disabled')).toBe(false);
    }
    plus.focus();
    expect(document.activeElement).toBe(plus);
    fireEvent.click(plus);
    expect(zoomScale()).toBe(1.5);
  });
});

describe('closing', () => {
  it('Escape or the back button asks to close, and so does Close', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<PhotoViewer photos={three.slice(0, 1)} onClose={onClose} />);
    fireEvent.click(getByTestId('escape'));
    fireEvent.click(getByTestId('sighting-photo-viewer-close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('several photos', () => {
  it('a single photo shows no Previous, Next or count', () => {
    const { queryByLabelText, queryByTestId } = render(<PhotoViewer photos={three.slice(0, 1)} onClose={() => {}} />);
    expect(queryByLabelText(TRANSLATIONS.en.photoViewerNext)).toBeNull();
    expect(queryByLabelText(TRANSLATIONS.en.photoViewerPrevious)).toBeNull();
    expect(queryByTestId('photo-viewer-count')).toBeNull();
  });

  it('steps with Next and Previous, says "Photo n of m", and stops at either end', () => {
    const { getByLabelText, getByTestId } = render(<PhotoViewer photos={three} onClose={() => {}} />);
    const count = () => getByTestId('photo-viewer-count').textContent;
    expect(count()).toBe('Photo 1 of 3');
    expect(getByLabelText(TRANSLATIONS.en.photoViewerPrevious).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    expect(count()).toBe('Photo 2 of 3');
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    expect(count()).toBe('Photo 3 of 3');
    expect(getByLabelText(TRANSLATIONS.en.photoViewerNext).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    expect(count()).toBe('Photo 3 of 3');
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerPrevious));
    expect(count()).toBe('Photo 2 of 3');
  });

  it('opens at initialIndex', () => {
    const { getByTestId } = render(<PhotoViewer photos={three} initialIndex={2} onClose={() => {}} />);
    expect(getByTestId('photo-viewer-count').textContent).toBe('Photo 3 of 3');
  });

  it('zoom goes back to 1 on the next photo and on the previous one', () => {
    const { getByLabelText } = render(<PhotoViewer photos={three} initialIndex={1} onClose={() => {}} />);
    const plus = getByLabelText(TRANSLATIONS.en.mapZoomIn);
    fireEvent.click(plus);
    fireEvent.click(plus);
    expect(zoomScale()).toBeGreaterThan(1);
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    expect(zoomScale()).toBe(1);
    fireEvent.click(plus);
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerPrevious));
    expect(zoomScale()).toBe(1);
  });
});

describe('what each photo is read from', () => {
  it('a server url goes through the usual photo source', () => {
    const { getByTestId } = render(<PhotoViewer photos={three} onClose={() => {}} />);
    expect(getByTestId('viewer-image').getAttribute('data-uri')).toMatch(/\/api\/photos\/one$/);
    expect(getByTestId('viewer-image').getAttribute('aria-label')).toBe('Face photo');
  });

  it('a photo stored on the phone is read the way SightingPhoto reads it (uri, idb: reference or base64)', () => {
    const { getByLabelText, getByTestId } = render(<PhotoViewer photos={three} onClose={() => {}} />);
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    expect(getByTestId('stored-image').getAttribute('data-uri')).toBe('idb:photo-two');
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    expect(getByTestId('stored-image').getAttribute('data-base64')).toBe('AAAA');
  });
});

describe('the caption and the report link', () => {
  it('shows the photo\'s own label when there is no date or byline, and the date and byline when there are', () => {
    const bare = render(<PhotoViewer photos={three.slice(0, 1)} onClose={() => {}} />);
    expect(bare.getByTestId('photo-viewer-date').textContent).toBe('Face photo');
    expect(bare.queryByTestId('photo-viewer-spotter')).toBeNull();
    bare.unmount();
    const full = render(<PhotoViewer photos={three.slice(0, 1)} date="16 Oct 2026" byline="by Maria" onClose={() => {}} />);
    expect(full.getByTestId('photo-viewer-date').textContent).toBe('16 Oct 2026');
    expect(full.getByTestId('photo-viewer-spotter').textContent).toBe('by Maria');
  });

  it('the report link is for the photo on show', () => {
    const onReport = vi.fn();
    const { getByLabelText, getByTestId } = render(<PhotoViewer photos={three} onReport={onReport} onClose={() => {}} />);
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    fireEvent.click(getByTestId('photo-viewer-report'));
    expect(onReport).toHaveBeenCalledWith(three[1]);
  });

  it('puts the gesture root inside the pop-up (Android needs it there)', () => {
    const { getByTestId } = render(<PhotoViewer photos={three.slice(0, 1)} onClose={() => {}} />);
    expect(getByTestId('mock-modal').contains(getByTestId('gesture-root'))).toBe(true);
  });
});
