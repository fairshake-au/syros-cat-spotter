// @vitest-environment jsdom
/**
 * SYC-870 task 10, spec D2: each suggestion shows your photo and that cat's
 * photo side by side, the same size, each openable. At most three.
 */
import React from 'react';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatchCandidate } from '@workspace/api-client-react';

vi.mock('@/context/LanguageContext', async () => {
  const { TRANSLATIONS: T } = await import('@/lib/i18n');
  return { useLanguage: () => ({ t: (k: string) => (T.en as Record<string, string>)[k] ?? k, language: 'en' }) };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-gesture-handler', async () => (await import('./helpers/zoomMocks')).gestureHandlerMock());
vi.mock('react-native-reanimated', async () => (await import('./helpers/zoomMocks')).reanimatedZoomMock());
vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));
vi.mock('@/hooks/useColors', () => ({ useColors: () => new Proxy({}, { get: () => '#123456' }) }));
vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? <div data-testid="mock-modal">{children}</div> : null,
  };
});
vi.mock('expo-image', () => ({
  Image: ({ source, onLoad }: { source?: { uri?: string }; onLoad?: () => void }) => {
    React.useEffect(() => onLoad?.(), []);
    return <img data-testid="cat-image" data-uri={source?.uri ?? ''} />;
  },
}));
vi.mock('@/components/SightingPhoto', () => ({
  SightingPhoto: ({ uri }: { uri?: string }) => <img data-testid="your-image" data-uri={uri ?? ''} />,
}));

import { MatchSuggestions } from '../MatchSuggestions';
import type { ViewerPhoto } from '../PhotoViewer';

afterEach(cleanup);

const cand = (id: number, name: string, confidence: number) =>
  ({ catId: id, name, photoUrl: `/api/photos/${id}`, confidence, reasoning: `Reason ${name}.` }) as MatchCandidate;
const FOUR = [cand(1, 'Alpha', 0.91), cand(2, 'Beta', 0.74), cand(3, 'Gamma', 0.5), cand(4, 'Delta', 0.3)];
const mine: ViewerPhoto[] = [
  { key: 'first', label: 'Your photo', uri: 'file:///mine.jpg' },
  { key: 'body', label: 'Whole body photo', uri: 'file:///body.jpg' },
];

function show(candidates: MatchCandidate[], yourPhotos: ViewerPhoto[] = mine, onPick = vi.fn()) {
  const view = render(<MatchSuggestions yourPhotos={yourPhotos} candidates={candidates} busy={false} onPick={onPick} />);
  return { ...view, onPick };
}

describe('MatchSuggestions', () => {
  it('shows a pair for each suggestion: your photo and the cat\'s, each with the name and the button', () => {
    const { getAllByTestId } = show(FOUR.slice(0, 3));
    const cards = ['1', '2', '3'].map((id) => document.querySelector(`[data-testid="match-suggestion-${id}"]`) as HTMLElement);
    expect(cards.every(Boolean)).toBe(true);
    expect(getAllByTestId('your-image')).toHaveLength(3);
    expect(getAllByTestId('cat-image')).toHaveLength(3);
    for (const card of cards) {
      const frames = within(card).getAllByRole('button').filter((b) => /full screen/.test(b.getAttribute('aria-label') ?? ''));
      expect(frames).toHaveLength(2);
      expect(within(card).getByText('Your photo')).toBeTruthy();
    }
    expect(within(cards[0]).getAllByText('Alpha').length).toBeGreaterThan(0);
    expect(within(cards[0]).getByText('91% possible match')).toBeTruthy();
    expect(within(cards[0]).getByText('Reason Alpha.')).toBeTruthy();
    expect(within(cards[0]).getByText("That's the one")).toBeTruthy();
  });

  it('names each Your photo button for the suggestion it belongs to', () => {
    show(FOUR.slice(0, 2));
    const names = Array.from(document.querySelectorAll('[data-testid="match-photo-yours"]')).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(names).toEqual([
      'Your photo, next to Alpha, Show the photo full screen',
      'Your photo, next to Beta, Show the photo full screen',
    ]);
  });

  it('never shows more than three suggestions', () => {
    show(FOUR);
    expect(document.querySelectorAll('[data-testid^="match-suggestion-"]')).toHaveLength(3);
    expect(document.querySelector('[data-testid="match-suggestion-4"]')).toBeNull();
  });

  it('gives both photos of a pair the same size', () => {
    show([FOUR[0]]);
    const [a, b] = Array.from(
      document.querySelectorAll('[data-testid^="match-suggestion-"] [data-testid^="match-photo-"]'),
    ) as HTMLElement[];
    expect(a.getAttribute('class')).toBe(b.getAttribute('class'));
  });

  it('opens your photo, stepping through the others, from any suggestion', () => {
    const { getByTestId } = show(FOUR.slice(0, 2));
    fireEvent.click(document.querySelector('[data-testid="match-suggestion-2"] [data-testid="match-photo-yours"]') as HTMLElement);
    expect(getByTestId('photo-viewer-count').textContent).toBe('Photo 1 of 2');
  });

  it('opens that cat\'s photo on its own', () => {
    const { getByTestId, queryByTestId } = show(FOUR.slice(0, 2));
    fireEvent.click(document.querySelector('[data-testid="match-suggestion-2"] [data-testid="match-photo-cat"]') as HTMLElement);
    expect(getByTestId('sighting-photo-viewer')).toBeTruthy();
    expect(queryByTestId('photo-viewer-count')).toBeNull();
    expect(getByTestId('photo-viewer-date').textContent).toBe('Beta');
  });

  it('shows no frame for your photo when none is stored, and keeps the cat\'s', () => {
    show(FOUR.slice(0, 2), []);
    expect(document.querySelectorAll('[data-testid="match-photo-yours"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-testid="match-photo-cat"]')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Your photo');
  });

  it('presses That\'s the one with the cat\'s id', () => {
    const { onPick } = show(FOUR.slice(0, 2));
    fireEvent.click(within(document.querySelector('[data-testid="match-suggestion-2"]') as HTMLElement).getByText("That's the one"));
    expect(onPick).toHaveBeenCalledWith(2);
  });
});
