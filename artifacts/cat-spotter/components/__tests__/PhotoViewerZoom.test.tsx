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
import { exclusives, gestures, lastGesture, shared, sv, zoomScale } from './helpers/zoomMocks';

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
  Image: ({ source, accessibilityLabel, allowDownscaling }: { source?: { uri?: string }; accessibilityLabel?: string; allowDownscaling?: boolean }) => (
    <img data-testid="viewer-image" data-uri={source?.uri ?? ''} aria-label={accessibilityLabel} data-downscaling={String(allowDownscaling)} />
  ),
}));
// A photo on the phone is read through SightingPhoto (a file uri, an idb: reference, or base64).
vi.mock('@/components/SightingPhoto', () => ({
  SightingPhoto: ({ uri, base64, accessibilityLabel, allowDownscaling }: { uri?: string; base64?: string; accessibilityLabel?: string; allowDownscaling?: boolean }) => (
    <img data-testid="stored-image" data-uri={uri ?? ''} data-base64={base64 ?? ''} aria-label={accessibilityLabel} data-downscaling={String(allowDownscaling)} />
  ),
}));

import { PhotoViewer, type ViewerPhoto } from '../PhotoViewer';

const two: ViewerPhoto[] = [
  { key: 'p', label: 'First', uri: 'file:///one.jpg' },
  { key: 'q', label: 'Second', uri: 'file:///two.jpg' },
];
const three: ViewerPhoto[] = [
  { key: 'a', label: 'Face photo', url: '/api/photos/one' },
  { key: 'b', label: 'Body photo', uri: 'idb:photo-two' },
  { key: 'c', label: 'Extra photo', base64: 'AAAA' },
];

beforeEach(() => {
  shared.length = 0;
  gestures.length = 0;
  exclusives.length = 0;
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

describe('image quality', () => {
  it('asks for the photo at full resolution, so zooming in shows detail', () => {
    const { getByTestId, rerender } = render(<PhotoViewer photos={[three[0]]} onClose={() => {}} />);
    expect(getByTestId('viewer-image').getAttribute('data-downscaling')).toBe('false');
    rerender(<PhotoViewer photos={[three[1]]} onClose={() => {}} />);
    expect(getByTestId('stored-image').getAttribute('data-downscaling')).toBe('false');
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

describe('panning, zooming about a point, and tapping (the gesture callbacks, called as the library would)', () => {
  // A 400 x 600 photo area, as onLayout would say.
  function open(onClose: () => void = () => {}) {
    const view = render(<PhotoViewer photos={three.slice(0, 1)} onClose={onClose} />);
    sv('boxW').value = 400;
    sv('boxH').value = 600;
    return view;
  }

  it('drag moves a zoomed photo by the drag, and keeps it on screen', () => {
    const { getByLabelText } = open();
    fireEvent.click(getByLabelText(TRANSLATIONS.en.mapZoomIn));
    fireEvent.click(getByLabelText(TRANSLATIONS.en.mapZoomIn));
    expect(zoomScale()).toBe(2.25);
    const pan = lastGesture('pan');
    pan.handlers.onUpdate({ translationX: 100, translationY: 80 });
    expect([sv('x').value, sv('y').value]).toEqual([100, 80]);
    pan.handlers.onEnd();
    pan.handlers.onUpdate({ translationX: 900, translationY: -900 });
    // 2.25x of 400 x 600 leaves 250 and 375 spare each way.
    expect([sv('x').value, sv('y').value]).toEqual([250, -375]);
  });

  it('drag does nothing while the photo is not zoomed, and only one finger drags', () => {
    open();
    lastGesture('pan').handlers.onUpdate({ translationX: 100, translationY: 80 });
    expect([sv('x').value, sv('y').value]).toEqual([0, 0]);
    expect(lastGesture('pan').config.maxPointers).toEqual([1]);
  });

  it('pinch zooms about the point under the fingers', () => {
    open();
    const pinch = lastGesture('pinch');
    // Fingers 100 right of the area's left edge centre-line: focalX 300 of 400 is 100 right of centre, focalY 250 of 600 is 50 above it.
    pinch.handlers.onUpdate({ scale: 2, focalX: 300, focalY: 250 });
    expect([sv('scale').value, sv('x').value, sv('y').value]).toEqual([2, -100, 50]);
    pinch.handlers.onEnd();
    expect([sv('savedScale').value, sv('savedX').value, sv('savedY').value]).toEqual([2, -100, 50]);
  });

  it('double-tap zooms in about the tapped point, and a second one zooms back out', () => {
    open();
    const dbl = lastGesture('tap', 2);
    dbl.handlers.onEnd({ x: 300, y: 250 }, true);
    expect(sv('scale').value).toBe(2.5);
    expect(sv('x').value).toBe(-150);
    expect(sv('y').value).toBe(75);
    dbl.handlers.onEnd({ x: 200, y: 300 }, true);
    expect([sv('scale').value, sv('x').value, sv('y').value]).toEqual([1, 0, 0]);
  });

  it('ctrl + wheel zooms about the pointer; a plain wheel does not zoom', () => {
    const { getByTestId } = open();
    const area = getByTestId('photo-zoom-area');
    area.getBoundingClientRect = () => ({ left: 10, top: 20, width: 400, height: 600 }) as DOMRect;
    const plain = new WheelEvent('wheel', { deltaY: -100, clientX: 310, clientY: 270, cancelable: true });
    area.dispatchEvent(plain);
    expect(zoomScale()).toBe(1);
    const pinch = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 310, clientY: 270, cancelable: true });
    area.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(true);
    expect(zoomScale()).toBeGreaterThan(1);
    // The pointer was 100 right of and 50 above the centre, so the photo moved left and down.
    expect(sv('x').value).toBeLessThan(0);
    expect(sv('y').value).toBeGreaterThan(0);
  });

  it('a single tap at 1x closes it, once the double-tap has had its chance; zoomed in it does not', () => {
    const onClose = vi.fn();
    const { getByLabelText } = open(onClose);
    const single = lastGesture('tap', 1);
    // The double-tap is listed first, so the single tap waits for it to fail.
    expect(exclusives.at(-1)).toEqual([2, 1]);
    single.handlers.onEnd({}, true);
    expect(onClose).toHaveBeenCalledTimes(1);
    single.handlers.onEnd({}, false);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(getByLabelText(TRANSLATIONS.en.mapZoomIn));
    lastGesture('tap', 1).handlers.onEnd({}, true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a tap needs to stay put and be quick: a flick is not a tap', () => {
    open();
    const single = lastGesture('tap', 1);
    const dbl = lastGesture('tap', 2);
    expect(single.config.maxDistance).toEqual([10]);
    expect(dbl.config.maxDistance).toEqual([10]);
    expect(single.config.maxDuration).toEqual([250]);
    expect(dbl.config.maxDelay).toEqual([250]);
  });

  it('a flick or the end of a pinch at 1x does not close it, even if the tap lands after the gesture ends', () => {
    const onClose = vi.fn();
    open(onClose);
    const tap = () => lastGesture('tap', 1).handlers.onEnd({}, true);
    // A drag in progress.
    lastGesture('pan').handlers.onStart();
    tap();
    lastGesture('pan').handlers.onFinalize();
    tap(); // and straight after it ends
    // A pinch ending back at 1x.
    lastGesture('pinch').handlers.onStart();
    lastGesture('pinch').handlers.onEnd();
    tap();
    lastGesture('pinch').handlers.onFinalize();
    tap();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a plain tap at 1x still closes it, once the last gesture is well over', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const onClose = vi.fn();
      open(onClose);
      lastGesture('pan').handlers.onStart();
      lastGesture('pan').handlers.onFinalize();
      vi.advanceTimersByTime(500);
      lastGesture('tap', 1).handlers.onEnd({}, true);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the + button keeps the photo centred while zoomed and moved', () => {
    const { getByLabelText } = open();
    fireEvent.click(getByLabelText(TRANSLATIONS.en.mapZoomIn));
    lastGesture('pan').handlers.onUpdate({ translationX: 60, translationY: 0 });
    lastGesture('pan').handlers.onEnd();
    fireEvent.click(getByLabelText(TRANSLATIONS.en.mapZoomIn));
    expect(sv('x').value).toBeCloseTo(60 * 1.5);
  });

  it('the dragged picture cannot be picked up by the browser, which would cancel a mouse drag', () => {
    const { getByTestId } = open();
    const picture = getByTestId('photo-zoom-picture');
    expect(getComputedStyle(picture).pointerEvents).toBe('none');
    const drag = new Event('dragstart', { cancelable: true, bubbles: true });
    getByTestId('photo-zoom-area').dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
  });

  it('the zoom area clips what it draws', () => {
    const { getByTestId } = open();
    const cs = getComputedStyle(getByTestId('photo-zoom-area'));
    expect([cs.overflowX, cs.overflowY]).toEqual(['hidden', 'hidden']);
  });
});

describe('reading and keying the photo', () => {
  it('says "Photo n of m" politely when it changes', () => {
    const { getByTestId } = render(<PhotoViewer photos={two} onClose={() => {}} />);
    expect(getByTestId('photo-viewer-count').getAttribute('aria-live')).toBe('polite');
  });

  it('shows a fresh picture for each photo, not the last one reused', () => {
    const { getByLabelText, getByTestId } = render(<PhotoViewer photos={two} onClose={() => {}} />);
    const before = getByTestId('stored-image');
    expect(before.getAttribute('data-uri')).toBe('file:///one.jpg');
    fireEvent.click(getByLabelText(TRANSLATIONS.en.photoViewerNext));
    const after = getByTestId('stored-image');
    expect(after.getAttribute('data-uri')).toBe('file:///two.jpg');
    expect(after).not.toBe(before);
  });
});
