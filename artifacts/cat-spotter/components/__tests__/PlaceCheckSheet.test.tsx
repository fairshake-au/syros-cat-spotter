// @vitest-environment jsdom
/**
 * SYC-871: "Did you see the cat here?", the question asked once before an
 * untouched Ermoupoli pin is sent. The words, the three buttons and how each
 * closes it; the rules for when it shows are in usePlaceCheck.test.tsx.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ os: 'web' as string, registered: 0, unregistered: 0, openSettings: vi.fn() }));

vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    Platform: { ...(rn.Platform as object), get OS() { return h.os; } },
    Linking: { openSettings: h.openSettings },
    // A plain Modal, with the phone's back button as a button.
    Modal: ({ visible, onRequestClose, children }: { visible?: boolean; onRequestClose?: () => void; children?: React.ReactNode }) =>
      visible ? (
        <div data-testid="mock-modal">
          <button data-testid="android-back" onClick={onRequestClose} />
          {children}
        </div>
      ) : null,
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));
vi.mock('@/hooks/useColors', () => ({
  useColors: () => new Proxy({}, { get: () => '#123456' }),
}));
vi.mock('@/lib/modalVisibility', () => ({
  registerModalOpen: () => {
    h.registered += 1;
    return () => {
      h.unregistered += 1;
    };
  },
}));
vi.mock('@/context/LanguageContext', async () => {
  const { TRANSLATIONS } = await import('@/lib/i18n');
  return { useLanguage: () => ({ t: (k: string) => TRANSLATIONS.en[k] ?? k }) };
});

import { PlaceCheckSheet } from '../PlaceCheckSheet';
import { TRANSLATIONS } from '@/lib/i18n';
import { SHEET_MAX_WIDTH } from '@/lib/appColumn';

const noop = () => {};
function sheet(props: Partial<React.ComponentProps<typeof PlaceCheckSheet>> = {}) {
  return (
    <PlaceCheckSheet
      pinChosenByYou={false}
      busy={false}
      onYes={noop}
      onUseHere={async () => 'ok'}
      onClose={noop}
      {...props}
    />
  );
}

beforeEach(() => {
  h.os = 'web';
  h.registered = 0;
  h.unregistered = 0;
});
afterEach(cleanup);

describe('the words', () => {
  it('asks the question, says why, and offers the three answers', () => {
    render(sheet());
    expect(screen.getByRole('heading').textContent).toBe('Did you see the cat here?');
    expect(screen.getByTestId('place-check-body').textContent).toBe(
      "We couldn't find where you are, so the pin is in the middle of Ermoupoli.",
    );
    expect(screen.getByText('Move the pin')).toBeTruthy();
    expect(screen.getByText('Use where I am now')).toBeTruthy();
    expect(screen.getByText('Yes, it was here')).toBeTruthy();
  });

  it('does not say "we couldn\'t find where you are" when the spotter placed the pin or has location off', () => {
    render(sheet({ pinChosenByYou: true }));
    expect(screen.getByTestId('place-check-body').textContent).toBe('We started the pin in the middle of Ermoupoli.');
  });

  it('calls the pin πινέζα in Greek, as the line above the map and the location card do', () => {
    for (const key of ['placeCheckBody', 'placeCheckBodyStarted', 'placeCheckMove']) {
      expect(TRANSLATIONS.el[key], key).toContain('πινέζα');
      expect(TRANSLATIONS.el[key], key).not.toContain('καρφίτσα');
    }
  });

  it('has the same wording in Greek and French as keys, none of them empty', () => {
    for (const lang of ['en', 'el', 'fr'] as const) {
      for (const key of ['placeCheckTitle', 'placeCheckBody', 'placeCheckBodyStarted', 'placeCheckMove', 'placeCheckYes']) {
        expect(TRANSLATIONS[lang][key], `${lang}.${key}`).toBeTruthy();
      }
    }
  });
});

describe('the order and weight of the buttons', () => {
  it('lists Move the pin, then Use where I am now, then Yes', () => {
    render(sheet());
    const move = screen.getByTestId('place-check-move');
    const use = screen.getByTestId('place-check-use-here');
    const yes = screen.getByTestId('place-check-yes');
    expect(move.compareDocumentPosition(use) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(use.compareDocumentPosition(yes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('how it closes', () => {
  it('Move the pin closes it, and sends nothing', () => {
    const onClose = vi.fn();
    const onYes = vi.fn();
    render(sheet({ onClose, onYes }));
    fireEvent.click(screen.getByTestId('place-check-move'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onYes).not.toHaveBeenCalled();
  });

  it('the backdrop and the phone back button close it too', () => {
    const onClose = vi.fn();
    render(sheet({ onClose }));
    fireEvent.click(screen.getByTestId('place-check-backdrop'));
    fireEvent.click(screen.getByTestId('android-back'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('Yes answers once, however fast it is tapped', () => {
    const onYes = vi.fn();
    render(sheet({ onYes }));
    const yes = screen.getByTestId('place-check-yes');
    fireEvent.click(yes);
    fireEvent.click(yes);
    expect(onYes).toHaveBeenCalledTimes(1);
  });
});

describe('Use where I am now', () => {
  it('shows that it is working, keeps the sheet open, and closes it on a good answer', async () => {
    let finish: (a: 'ok' | 'off' | 'notFound') => void = () => {};
    const onUseHere = vi.fn(() => new Promise<'ok' | 'off' | 'notFound'>((r) => (finish = r)));
    const onClose = vi.fn();
    render(sheet({ onUseHere, onClose }));
    fireEvent.click(screen.getByTestId('place-check-use-here'));
    expect(screen.getByText(TRANSLATIONS.en.locating)).toBeTruthy();
    expect(screen.getByTestId('place-check-use-here').getAttribute('aria-disabled')).toBe('true');
    // a second tap while it looks does nothing
    fireEvent.click(screen.getByTestId('place-check-use-here'));
    expect(onUseHere).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish('ok'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is held while the map\'s own button is looking', () => {
    const onUseHere = vi.fn(async () => 'ok' as const);
    render(sheet({ busy: true, onUseHere }));
    fireEvent.click(screen.getByTestId('place-check-use-here'));
    expect(onUseHere).not.toHaveBeenCalled();
    expect(screen.getByText(TRANSLATIONS.en.locating)).toBeTruthy();
  });

  it('not found keeps the sheet open with the map\'s line, and Yes and Move the pin are still there', async () => {
    const onClose = vi.fn();
    render(sheet({ onUseHere: async () => 'notFound', onClose }));
    await act(async () => fireEvent.click(screen.getByTestId('place-check-use-here')));
    expect(screen.getByTestId('place-check-notice').textContent).toBe(TRANSLATIONS.en.mapLocNotFound);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('place-check-yes')).toBeTruthy();
    expect(screen.getByTestId('place-check-move')).toBeTruthy();
    expect(screen.getByTestId('place-check-use-here').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('location off says so, the website\'s way or the phone\'s way', async () => {
    const { unmount } = render(sheet({ onUseHere: async () => 'off' }));
    await act(async () => fireEvent.click(screen.getByTestId('place-check-use-here')));
    expect(screen.getByTestId('place-check-notice').textContent).toBe(TRANSLATIONS.en.mapLocOffWeb);
    unmount();
    h.os = 'ios';
    render(sheet({ onUseHere: async () => 'off' }));
    await act(async () => fireEvent.click(screen.getByTestId('place-check-use-here')));
    expect(screen.getByTestId('place-check-notice').textContent).toContain(TRANSLATIONS.en.locOffNative);
  });

  it('says the line aloud, politely', async () => {
    render(sheet({ onUseHere: async () => 'notFound' }));
    await act(async () => fireEvent.click(screen.getByTestId('place-check-use-here')));
    const notice = screen.getByTestId('place-check-notice');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.getAttribute('aria-live')).toBe('polite');
  });

  it('tapping it again clears the old line while it looks', async () => {
    let n = 0;
    render(sheet({ onUseHere: async () => (n++ === 0 ? 'notFound' : 'ok') }));
    await act(async () => fireEvent.click(screen.getByTestId('place-check-use-here')));
    expect(screen.queryByTestId('place-check-notice')).not.toBeNull();
    fireEvent.click(screen.getByTestId('place-check-use-here'));
    expect(screen.queryByTestId('place-check-notice')).toBeNull();
  });
});

describe('the sheet itself', () => {
  it('is a dialog titled for screen readers that covers the screen behind it', () => {
    render(sheet());
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Did you see the cat here?');
  });

  it('keeps the Home Screen nudge away while open, and lets go on close', () => {
    const { unmount } = render(sheet());
    expect(h.registered).toBe(1);
    unmount();
    expect(h.unregistered).toBe(1);
  });

  it('is no wider than a sheet, and scrolls rather than hiding a button on a short screen', () => {
    render(sheet());
    const dialog = screen.getByRole('dialog');
    const style = getComputedStyle(dialog);
    expect(style.maxWidth).toBe(`${SHEET_MAX_WIDTH}px`);
    expect(style.maxHeight).toBe('90%');
    let node: HTMLElement | null = screen.getByTestId('place-check-yes');
    let scrolls = false;
    while (node && node !== dialog) {
      if (/auto|scroll/.test(getComputedStyle(node).overflowY)) scrolls = true;
      node = node.parentElement;
    }
    expect(scrolls).toBe(true);
  });
});
