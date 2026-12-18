// @vitest-environment jsdom
/**
 * SYC-870 task 10: your photo opens full screen from every review screen, the
 * match screen compares your photo with each suggestion side by side, the
 * result screens put your photo inside the questions, and a spot with no
 * stored photo shows no empty frame.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchCandidate } from '@workspace/api-client-react';

const m = vi.hoisted(() => ({
  params: { data: '' } as { data?: string },
  resolveSighting: vi.fn(),
  listReviewPhotos: vi.fn(async (_id: number) => [] as { role: string; uri: string }[]),
  deleteReviewPhoto: vi.fn(async (_id: number) => {}),
  keepReviewPhotos: vi.fn(async (..._a: unknown[]) => {}),
  remove: vi.fn(async (_id: string) => {}),
  pending: [] as unknown[],
  order: [] as string[],
}));

vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));
vi.mock('expo-image', () => ({
  Image: ({ source, onLoad }: { source?: { uri?: string }; onLoad?: () => void }) => {
    React.useEffect(() => onLoad?.(), []);
    return <img data-testid="cat-image" data-uri={source?.uri ?? ''} />;
  },
}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: { children?: React.ReactNode }) => children ?? null }));
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => m.params,
  useRouter: () => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), canGoBack: () => true, setParams: vi.fn() }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('react-native-gesture-handler', async () => (await import('./helpers/zoomMocks')).gestureHandlerMock());
vi.mock('react-native-reanimated', async () => (await import('./helpers/zoomMocks')).reanimatedZoomMock());
vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? <div data-testid="mock-modal">{children}</div> : null,
  };
});
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('react-native-svg', () => {
  const make = (name: string) => ({ children }: { children?: React.ReactNode }) =>
    React.createElement('span', { 'data-el': name }, children);
  const names = ['Svg', 'G', 'Rect', 'Circle', 'Ellipse', 'Path', 'Polygon', 'Defs', 'ClipPath'];
  return { __esModule: true, default: make('Svg'), ...Object.fromEntries(names.map((n) => [n, make(n)])) };
});
vi.mock('@workspace/api-client-react', () => ({
  ApiError: class ApiError extends Error {
    constructor(public status: number, public data: unknown = null) {
      super(`HTTP ${status}`);
    }
  },
  RequestTimeoutError: class RequestTimeoutError extends Error {},
  resolveSighting: m.resolveSighting,
  markMomentCelebrated: vi.fn(async () => {}),
  recheckSighting: vi.fn(),
  recordPhoneWait: vi.fn(async () => {}),
  suggestCatNames: vi.fn(async () => ({ suggestions: [] })),
  answerSightingQuestions: vi.fn(),
  useGetCat: () => ({ data: undefined, isLoading: false }),
  getGetCatQueryKey: (id: number) => [`/api/cats/${id}`],
}));
vi.mock('@/hooks/useColors', () => ({ useColors: () => new Proxy({}, { get: () => '#123456' }) }));
vi.mock('@/context/LanguageContext', async () => {
  const { TRANSLATIONS } = await import('../../lib/i18n');
  return { useLanguage: () => ({ t: (key: string) => TRANSLATIONS.en[key] ?? key, language: 'en' }) };
});
vi.mock('@/context/OfflineContext', () => ({
  useOffline: () => ({ remove: m.remove, pending: m.pending, isOnline: true, updateReview: vi.fn(async () => {}) }),
}));
vi.mock('@/context/DeviceContext', () => ({ useDevice: () => ({ deviceId: 'device-1' }) }));
vi.mock('@/context/AppSettingsContext', () => ({ useAppSettings: () => ({ donateHost: 'example.org' }) }));
vi.mock('@/hooks/useCatsWithCache', () => ({ useCatsWithCache: () => ({ cats: [] }) }));
vi.mock('@/hooks/useResultNudge', () => ({
  useResultNudge: () => ({ show: null, help: vi.fn(), dismiss: vi.fn(), nextSpotBringsNewFact: false }),
}));
vi.mock('@/components/SightingPhoto', () => ({
  SightingPhoto: (p: { uri?: string; testID?: string }) =>
    React.createElement('img', { 'data-testid': p.testID ?? 'your-image', 'data-uri': p.uri ?? '' }),
}));
vi.mock('@/components/photoTips/PhotoTips', () => ({ PhotoTips: () => null }));
vi.mock('@/components/report/NeedsHelpLink', () => ({ NeedsHelpLink: () => null }));
vi.mock('@/components/FeedNudge', () => ({ FeedNudge: () => null }));
vi.mock('@/components/SightingQuestions', () => ({
  SightingQuestions: ({ yourPhoto }: { yourPhoto?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': 'questions' }, yourPhoto),
}));
vi.mock('@/components/celebration/BadgeCelebration', () => ({ BadgeCelebration: () => null }));
vi.mock('@/context/CelebrationContext', () => ({ useCelebration: () => ({ pending: false, claimMoment: vi.fn() }) }));
vi.mock('@/lib/pendingPhotos', () => ({ deleteReviewPhoto: m.deleteReviewPhoto, listReviewPhotos: m.listReviewPhotos, keepReviewPhotos: m.keepReviewPhotos }));
vi.mock('@/lib/recentPhotos', () => ({ linkRecentPhotoToCat: vi.fn(async () => {}) }));
vi.mock('@/lib/reportHandoff', () => ({ reviewReportHandoff: vi.fn(() => ({})) }));

import ReviewScreen from '../../app/review';
import { buildReviewParams } from '../../lib/reviewParams';
import { TRANSLATIONS } from '../../lib/i18n';

const en = TRANSLATIONS.en as Record<string, string>;
const cand = (id: number, name: string, confidence: number) =>
  ({ catId: id, name, photoUrl: `/api/photos/${id}`, confidence, reasoning: `Reason ${name}.` }) as MatchCandidate;
const THREE = [cand(1, 'Alpha', 0.91), cand(2, 'Beta', 0.74), cand(3, 'Gamma', 0.5)];

const KEPT = [
  { role: 'face', uri: 'file:///review-574' },
  { role: 'first', uri: 'file:///review-574-first' },
];

function open(over: Parameters<typeof buildReviewParams>[0] = {}) {
  m.params = buildReviewParams({
    sightingId: 574,
    isCatPhoto: true,
    candidates: THREE,
    photoRef: 'file:///review-574',
    lat: 37.44,
    lng: 24.94,
    ...over,
  });
  return render(<ReviewScreen />);
}
const viewer = () => screen.queryByTestId('sighting-photo-viewer');

beforeEach(() => {
  m.pending = [];
  m.order = [];
  m.remove.mockImplementation(async () => void m.order.push('remove'));
  m.keepReviewPhotos.mockImplementation(async () => void m.order.push('keep'));
  m.deleteReviewPhoto.mockImplementation(async () => void m.order.push('delete'));
  m.listReviewPhotos.mockImplementation(async () => KEPT);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the match screen compares your photo with each suggestion', () => {
  it('shows a pair for each of three suggestions, and no large copy of your photo at the top', async () => {
    open();
    await waitFor(() => expect(screen.getAllByTestId('match-photo-yours')).toHaveLength(3));
    expect(screen.getAllByTestId('match-photo-cat')).toHaveLength(3);
    // One "Your photo" label per pair; none left over at the top.
    expect(screen.getAllByText(en.yourPhoto)).toHaveLength(3);
    for (const name of ['Alpha', 'Beta', 'Gamma']) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(en.matchZoomHint, { exact: false })).toBeTruthy();
  });

  it('shows at most three suggestions', async () => {
    open({ candidates: [...THREE, cand(4, 'Delta', 0.3)] });
    await waitFor(() => expect(screen.getAllByTestId('match-photo-cat')).toHaveLength(3));
    expect(screen.queryByText('Reason Delta.')).toBeNull();
  });

  it('opens your photo from a pair and steps through the spot\'s photos', async () => {
    open();
    await waitFor(() => expect(screen.getAllByTestId('match-photo-yours')).toHaveLength(3));
    fireEvent.click(screen.getAllByTestId('match-photo-yours')[1]);
    expect(viewer()).toBeTruthy();
    expect(screen.getByTestId('photo-viewer-count').textContent).toBe('Photo 1 of 2');
  });

  it('opens a suggested cat\'s photo', async () => {
    open();
    await waitFor(() => expect(screen.getAllByTestId('match-photo-cat')).toHaveLength(3));
    fireEvent.click(screen.getAllByTestId('match-photo-cat')[2]);
    expect(viewer()).toBeTruthy();
    expect(screen.getByTestId('photo-viewer-date').textContent).toBe('Gamma');
  });

  it('says to tap a photo only when a photo is on screen', async () => {
    m.listReviewPhotos.mockImplementation(async () => []);
    open({ photoRef: undefined, candidates: THREE.map((c) => ({ ...c, photoUrl: '' })) as MatchCandidate[] });
    await waitFor(() => expect(screen.getByText(en.lookalikesFound)).toBeTruthy());
    await waitFor(() => expect(screen.queryAllByTestId('match-photo-yours')).toHaveLength(0));
    expect(screen.queryByText(en.matchZoomHint, { exact: false })).toBeNull();
  });

  it('shows no frame for your photo when none is stored, and the suggestions stay', async () => {
    m.listReviewPhotos.mockImplementation(async () => []);
    open({ photoRef: undefined });
    await waitFor(() => expect(screen.getAllByTestId('match-photo-cat')).toHaveLength(3));
    expect(screen.queryAllByTestId('match-photo-yours')).toHaveLength(0);
    expect(screen.queryByText(en.yourPhoto)).toBeNull();
  });
});

describe('the other review screens open your photo', () => {
  it('"We couldn\'t check this photo"', async () => {
    open({ candidates: [], matchCheck: 'failed', canRecheck: true });
    const photo = await screen.findByTestId('couldnt-check-photo');
    fireEvent.click(photo);
    expect(viewer()).toBeTruthy();
  });

  it('naming a new cat', async () => {
    open({ candidates: [] });
    const photo = await screen.findByTestId('naming-photo');
    fireEvent.click(photo);
    expect(viewer()).toBeTruthy();
  });

  it('shows the emoji, not an empty frame, on the naming screen with no stored photo', async () => {
    m.listReviewPhotos.mockImplementation(async () => []);
    open({ candidates: [], photoRef: undefined });
    await waitFor(() => expect(screen.getByText(en.aNewFurriend)).toBeTruthy());
    expect(screen.queryByTestId('naming-photo')).toBeNull();
  });

  it('no frame on "We couldn\'t check this photo" with no stored photo', async () => {
    m.listReviewPhotos.mockImplementation(async () => []);
    open({ candidates: [], matchCheck: 'failed', canRecheck: true, photoRef: undefined });
    await waitFor(() => expect(screen.getByTestId('couldnt-check')).toBeTruthy());
    expect(screen.queryByTestId('couldnt-check-photo')).toBeNull();
  });
});

describe('the result screen', () => {
  const finish = async () => {
    m.resolveSighting.mockResolvedValueOnce({
      cat: { id: 1, name: 'Alpha', photoUrl: '/api/photos/1' },
      isNewCat: false, pointsAwarded: 15, pointsReason: null, newBadges: [], momentId: null, askEarTip: false,
      profile: { badgeProgress: [], newBadgeIds: [] },
    });
    fireEvent.click((await screen.findAllByText("That's the one"))[0]);
    return screen.findByTestId('questions');
  };

  it('puts your photo inside the questions, and it opens', async () => {
    open();
    await waitFor(() => expect(screen.getAllByTestId('match-photo-yours')).toHaveLength(3));
    const questions = await finish();
    const photo = within(questions).getByTestId('result-photo');
    fireEvent.click(photo);
    expect(viewer()).toBeTruthy();
    expect(screen.getByTestId('photo-viewer-count').textContent).toBe('Photo 1 of 2');
  });

  it('shows no frame when no photo is stored', async () => {
    m.listReviewPhotos.mockImplementation(async () => []);
    open({ photoRef: undefined });
    await waitFor(() => expect(screen.getAllByTestId('match-photo-cat')).toHaveLength(3));
    const questions = await finish();
    expect(within(questions).queryByTestId('result-photo')).toBeNull();
  });

});

describe('a queued spot finishing (SYC-870)', () => {
  const item = { localId: 'q1', photoUri: 'file:///q1.jpg', status: 'review', lat: 37.44, lng: 24.94 };
  const finishQueued = async () => {
    m.pending = [item];
    m.resolveSighting.mockResolvedValueOnce({
      cat: { id: 1, name: 'Alpha', photoUrl: '/api/photos/1' },
      isNewCat: false, pointsAwarded: 15, pointsReason: null, newBadges: [], momentId: null, askEarTip: false,
      profile: { badgeProgress: [], newBadgeIds: [] },
    });
    const view = open({ localId: 'q1', photoRef: undefined });
    await waitFor(() => expect(screen.getAllByTestId('match-photo-yours')).toHaveLength(3));
    fireEvent.click((await screen.findAllByText("That's the one"))[0]);
    return { view, questions: await screen.findByTestId('questions') };
  };

  it('copies the photos, removes the item, still shows your photo, and deletes the copies on leaving', async () => {
    const { view, questions } = await finishQueued();
    expect(within(questions).getByTestId('result-photo')).toBeTruthy();
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith('q1'));
    expect(m.keepReviewPhotos).toHaveBeenCalled();
    expect(m.order.indexOf('keep')).toBeLessThan(m.order.indexOf('remove'));
    expect(m.deleteReviewPhoto).not.toHaveBeenCalled();
    view.unmount();
    expect(m.deleteReviewPhoto).toHaveBeenCalledWith(574);
  });

  it('deletes the copies itself when the screen is left while they are still being written', async () => {
    let finishCopy: () => void = () => {};
    m.keepReviewPhotos.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishCopy = () => {
            m.order.push('copied');
            resolve();
          };
        }),
    );
    const { view } = await finishQueued();
    await waitFor(() => expect(m.keepReviewPhotos).toHaveBeenCalled());
    view.unmount();
    expect(m.deleteReviewPhoto).toHaveBeenCalledTimes(1);
    finishCopy();
    await waitFor(() => expect(m.deleteReviewPhoto).toHaveBeenCalledTimes(2));
    expect(m.order).toEqual(['delete', 'copied', 'remove', 'delete']);
  });
});
