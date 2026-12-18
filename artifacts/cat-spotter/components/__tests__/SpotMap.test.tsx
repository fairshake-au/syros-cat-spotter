// @vitest-environment jsdom
/**
 * SYC-871: the New spot map: the picker plus "Use where I am now", an expand
 * button and a full-screen view with Done. Only one picker is ever mounted;
 * the pin is carried across opening and closing; opening and closing is never
 * the spotter moving the pin. Translation keys render as themselves.
 */
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  os: 'web' as string,
  mounts: [] as string[],
  openSettings: vi.fn(),
  insetsTop: 0,
  registered: 0,
  unregistered: 0,
}));

vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    Platform: { ...(rn.Platform as object), get OS() { return h.os; } },
    Linking: { openSettings: h.openSettings },
    // A plain Modal, with the phone's back button as a button (see PhotoViewer.test.tsx).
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
  useSafeAreaInsets: () => ({ top: h.insetsTop, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));
vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({ t: (k: string) => k, language: 'en' }),
}));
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
// A stand-in picker: it shows where it was told to start, can be moved, and
// counts every mount.
vi.mock('@/components/LocationPicker', () => ({
  LocationPicker: function Picker(p: {
    latitude: number;
    longitude: number;
    onChange: (c: { latitude: number; longitude: number }) => void;
    showFallbackLocate?: boolean;
    controlsTop?: number;
  }) {
    React.useEffect(() => {
      h.mounts.push(`${p.latitude},${p.longitude}`);
    }, []);
    return (
      <div data-testid="picker" data-lat={p.latitude} data-lng={p.longitude} data-fallback={String(p.showFallbackLocate)} data-controls-top={p.controlsTop}>
        <button data-testid="drag" onClick={() => p.onChange({ latitude: p.latitude + 1, longitude: p.longitude + 1 })} />
      </div>
    );
  },
}));

import { SpotMap, type SpotMapProps } from '../SpotMap';
import { SHEET_MAX_WIDTH } from '@/lib/appColumn';

const START = { latitude: 37.4448, longitude: 24.9425 };

function Harness(props: Partial<SpotMapProps> & { onMoved?: (c: { latitude: number; longitude: number }) => void }) {
  const [pin, setPin] = useState(START);
  const { onMoved, ...rest } = props;
  return (
    <SpotMap
      latitude={pin.latitude}
      longitude={pin.longitude}
      onChange={(c) => {
        onMoved?.(c);
        setPin(c);
      }}
      onUseHere={async () => 'ok'}
      {...rest}
    />
  );
}

const pickers = () => screen.queryAllByTestId('picker');
const pinNow = () => {
  const [p] = pickers();
  return { lat: Number(p.getAttribute('data-lat')), lng: Number(p.getAttribute('data-lng')) };
};
const open = () => fireEvent.click(screen.getByLabelText('mapFullScreen'));
const done = () => fireEvent.click(screen.getByText('claimDone'));

beforeEach(() => {
  h.os = 'web';
  h.mounts.length = 0;
  h.insetsTop = 0;
  h.registered = 0;
  h.unregistered = 0;
  h.openSettings.mockReset();
  h.openSettings.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('the buttons', () => {
  it('shows the picker, Use where I am now and the expand button', () => {
    render(<Harness />);
    expect(pickers()).toHaveLength(1);
    expect(screen.getByText('claimUseHere')).toBeTruthy();
    expect(screen.getByLabelText('mapFullScreen')).toBeTruthy();
  });

  it("hides the picker's own locate button, which this map replaces", () => {
    render(<Harness />);
    expect(pickers()[0].getAttribute('data-fallback')).toBe('false');
  });
});

describe('full screen', () => {
  it('has only one picker mounted at a time, in the page or in full screen', () => {
    render(<Harness />);
    open();
    expect(screen.getByTestId('mock-modal')).toBeTruthy();
    expect(pickers()).toHaveLength(1);
    expect(screen.getByTestId('mock-modal').contains(pickers()[0])).toBe(true);
    done();
    expect(screen.queryByTestId('mock-modal')).toBeNull();
    expect(pickers()).toHaveLength(1);
  });

  it('opens at the pin and closes at the pin', () => {
    render(<Harness />);
    open();
    expect(pinNow()).toEqual({ lat: START.latitude, lng: START.longitude });
    done();
    expect(pinNow()).toEqual({ lat: START.latitude, lng: START.longitude });
  });

  it('opening and closing without moving the pin never reports a move', () => {
    const onMoved = vi.fn();
    render(<Harness onMoved={onMoved} />);
    open();
    done();
    open();
    fireEvent.click(screen.getByTestId('android-back'));
    expect(onMoved).not.toHaveBeenCalled();
  });

  it('moving the pin in full screen is reported as a move, and Done keeps it there', () => {
    const onMoved = vi.fn();
    render(<Harness onMoved={onMoved} />);
    open();
    fireEvent.click(screen.getByTestId('drag'));
    expect(onMoved).toHaveBeenCalledTimes(1);
    const moved = { lat: START.latitude + 1, lng: START.longitude + 1 };
    done();
    expect(pinNow()).toEqual(moved);
  });

  it("the phone's back button closes it, and keeps the pin", () => {
    render(<Harness />);
    open();
    fireEvent.click(screen.getByTestId('drag'));
    fireEvent.click(screen.getByTestId('android-back'));
    expect(screen.queryByTestId('mock-modal')).toBeNull();
    expect(pinNow()).toEqual({ lat: START.latitude + 1, lng: START.longitude + 1 });
  });

  it('tells the app a modal is open while it is, and not after', () => {
    render(<Harness />);
    expect(h.registered).toBe(0);
    open();
    expect(h.registered).toBe(1);
    expect(h.unregistered).toBe(0);
    done();
    expect(h.unregistered).toBe(1);
  });

  it('has the Use where I am now button too', () => {
    render(<Harness />);
    open();
    expect(screen.getByTestId('mock-modal').textContent).toContain('claimUseHere');
  });

  it('keeps Use where I am now left of the zoom buttons, and lets its label wrap (M1: Greek and French at 320px)', () => {
    render(<Harness />);
    const wrap = screen.getByTestId('spot-map-page-use-here');
    const style = getComputedStyle(wrap);
    // The zoom column is 44px wide, 8px in from the right edge; 8px gap before it.
    expect(style.left).toBe('8px');
    expect(style.right).toBe('60px');
    expect(style.alignItems).toBe('flex-start');
    const label = screen.getByText('claimUseHere');
    expect(getComputedStyle(label).whiteSpace).not.toBe('nowrap');
  });

  it('names the full-screen map for screen readers, with the question the page asks above it (M8)', () => {
    render(<Harness />);
    open();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-label')).toBe('whereDidYouSeeIt');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(screen.getByTestId('spot-map-done'))).toBe(true);
  });

  it('puts the button in the flow above Done, not on top of it', () => {
    render(<Harness />);
    open();
    const wrap = screen.getByTestId('spot-map-full-use-here');
    expect(getComputedStyle(wrap).position).not.toBe('absolute');
    const doneBtn = screen.getByTestId('spot-map-done');
    expect(wrap.contains(screen.getByTestId('spot-map-use-here'))).toBe(true);
    expect(wrap.compareDocumentPosition(doneBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('caps the controls at the sheet width and centres them (Done was 1,408px wide on a desktop browser)', () => {
    render(<Harness />);
    open();
    const column = screen.getByTestId('spot-map-full-controls');
    const style = getComputedStyle(column);
    expect(style.maxWidth).toBe(`${SHEET_MAX_WIDTH}px`);
    expect(style.alignSelf).toBe('center');
    expect(column.contains(screen.getByTestId('spot-map-done'))).toBe(true);
    expect(column.contains(screen.getByTestId('spot-map-full-use-here'))).toBe(true);
  });

  it('says a "not found" or "off" notice aloud, politely, in the page and in full screen', async () => {
    render(<Harness onUseHere={async () => 'notFound'} />);
    await act(async () => fireEvent.click(screen.getByText('claimUseHere')));
    const notice = screen.getByTestId('spot-map-notice');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.getAttribute('aria-live')).toBe('polite');
    open();
    const full = screen.getByTestId('spot-map-notice');
    expect(full.getAttribute('role')).toBe('status');
    expect(full.getAttribute('aria-live')).toBe('polite');
  });

  it('puts a notice above the button, also in the flow', async () => {
    render(<Harness onUseHere={async () => 'notFound'} />);
    open();
    await act(async () => fireEvent.click(screen.getByText('claimUseHere')));
    const notice = screen.getByTestId('spot-map-notice');
    expect(getComputedStyle(notice).position).not.toBe('absolute');
    expect(notice.compareDocumentPosition(screen.getByTestId('spot-map-full-use-here')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('puts the zoom buttons at the top edge below the safe area, with no gap for the expand button', () => {
    h.insetsTop = 47;
    render(<Harness />);
    expect(pickers()[0].getAttribute('data-controls-top')).toBe('60');
    open();
    expect(pickers()[0].getAttribute('data-controls-top')).toBe('55');
  });

  it('closing puts keyboard focus back on the expand button', () => {
    render(<Harness />);
    open();
    done();
    expect(document.activeElement).toBe(screen.getByLabelText('mapFullScreen'));
  });

  it('a new start remounts the picker at the new place and stays in full screen', () => {
    const { rerender } = render(<SpotMap latitude={1} longitude={2} onChange={() => {}} onUseHere={async () => 'ok'} startKey={0} />);
    open();
    rerender(<SpotMap latitude={3} longitude={4} onChange={() => {}} onUseHere={async () => 'ok'} startKey={1} />);
    expect(screen.getByTestId('mock-modal')).toBeTruthy();
    expect(pickers()).toHaveLength(1);
    expect(pinNow()).toEqual({ lat: 3, lng: 4 });
    expect(h.mounts).toEqual(['1,2', '1,2', '3,4']);
  });
});

describe('Use where I am now', () => {
  const press = () => fireEvent.click(screen.getByText('claimUseHere'));

  it('asks the screen for a position once, and does not itself move the pin', async () => {
    const onUseHere = vi.fn(async () => 'ok' as const);
    const onMoved = vi.fn();
    render(<Harness onUseHere={onUseHere} onMoved={onMoved} />);
    await act(async () => press());
    expect(onUseHere).toHaveBeenCalledTimes(1);
    expect(onMoved).not.toHaveBeenCalled();
    expect(pinNow()).toEqual({ lat: START.latitude, lng: START.longitude });
  });

  it('while it looks it says so and a second tap starts no second lookup', async () => {
    let finish!: (a: 'ok') => void;
    const onUseHere = vi.fn(() => new Promise<'ok'>((r) => (finish = r)));
    render(<Harness onUseHere={onUseHere} />);
    act(() => {
      press();
      press();
    });
    expect(onUseHere).toHaveBeenCalledTimes(1);
    expect(screen.getByText('locating')).toBeTruthy();
    expect(screen.queryByText('claimUseHere')).toBeNull();
    fireEvent.click(screen.getByText('locating'));
    expect(onUseHere).toHaveBeenCalledTimes(1);
    await act(async () => finish('ok'));
    expect(screen.getByText('claimUseHere')).toBeTruthy();
    await act(async () => press());
    expect(onUseHere).toHaveBeenCalledTimes(2);
  });

  it('keeps the map and its pin on screen while it looks, in full screen too', async () => {
    let finish!: (a: 'ok') => void;
    render(<Harness onUseHere={() => new Promise<'ok'>((r) => (finish = r))} />);
    act(() => press());
    expect(pickers()).toHaveLength(1);
    open();
    expect(pickers()).toHaveLength(1);
    expect(screen.getByText('locating')).toBeTruthy();
    await act(async () => finish('ok'));
    expect(pickers()).toHaveLength(1);
  });

  it('notFound says so, leaves the pin alone, and a later good answer clears the line', async () => {
    const answers: Array<'notFound' | 'ok'> = ['notFound', 'ok'];
    const onMoved = vi.fn();
    render(<Harness onUseHere={async () => answers.shift()!} onMoved={onMoved} />);
    await act(async () => press());
    expect(screen.getByText('mapLocNotFound')).toBeTruthy();
    expect(pinNow()).toEqual({ lat: START.latitude, lng: START.longitude });
    expect(onMoved).not.toHaveBeenCalled();
    await act(async () => press());
    expect(screen.queryByText('mapLocNotFound')).toBeNull();
  });

  it('off on the website says how to allow it in the browser, and leaves the pin alone', async () => {
    render(<Harness onUseHere={async () => 'off'} />);
    await act(async () => press());
    expect(screen.getByText('mapLocOffWeb')).toBeTruthy();
    expect(screen.queryByText('openSettings')).toBeNull();
    expect(pinNow()).toEqual({ lat: START.latitude, lng: START.longitude });
  });

  it('off on a phone says how to turn it on and offers Open Settings', async () => {
    h.os = 'ios';
    render(<Harness onUseHere={async () => 'off'} />);
    await act(async () => press());
    expect(screen.getByText('locOffNative')).toBeTruthy();
    fireEvent.click(screen.getByText('openSettings'));
    expect(h.openSettings).toHaveBeenCalledTimes(1);
  });

  it('off says nothing where the screen already shows the same help', async () => {
    render(<Harness onUseHere={async () => 'off'} offHelpShown />);
    await act(async () => press());
    expect(screen.queryByText('mapLocOffWeb')).toBeNull();
    expect(screen.queryByText('locOffNative')).toBeNull();
  });

  it.each(['web', 'ios'])(
    'off in full screen says so on %s even where the page shows the help: the page is behind the map',
    async (os) => {
      h.os = os;
      render(<Harness onUseHere={async () => 'off'} offHelpShown />);
      open();
      const full = screen.getByTestId('spot-map-full');
      await act(async () => fireEvent.click(within(full).getByText('claimUseHere')));
      expect(within(full).getByTestId('spot-map-notice').textContent).toContain(os === 'web' ? 'mapLocOffWeb' : 'locOffNative');
      // Closing: the page's own help is back on screen, so the map is quiet again.
      done();
      expect(screen.queryByTestId('spot-map-notice')).toBeNull();
    },
  );

  it('notFound still shows where the off help is on screen', async () => {
    render(<Harness onUseHere={async () => 'notFound'} offHelpShown />);
    await act(async () => press());
    expect(screen.getByText('mapLocNotFound')).toBeTruthy();
  });

  it('a "not found" does not stay on screen once the map has a new start', async () => {
    const { rerender } = render(<SpotMap latitude={1} longitude={2} onChange={() => {}} onUseHere={async () => 'notFound'} startKey={0} />);
    await act(async () => fireEvent.click(screen.getByText('claimUseHere')));
    expect(screen.getByText('mapLocNotFound')).toBeTruthy();
    rerender(<SpotMap latitude={3} longitude={4} onChange={() => {}} onUseHere={async () => 'notFound'} startKey={1} />);
    expect(screen.queryByText('mapLocNotFound')).toBeNull();
  });

  it('a start that arrives while it looks hides that lookup\'s "not found" too', async () => {
    let finish!: (a: 'notFound') => void;
    const props = { onChange: () => {}, onUseHere: () => new Promise<'notFound'>((r) => (finish = r)) };
    const { rerender } = render(<SpotMap latitude={1} longitude={2} {...props} startKey={0} />);
    act(() => fireEvent.click(screen.getByText('claimUseHere')));
    rerender(<SpotMap latitude={3} longitude={4} {...props} startKey={1} />);
    await act(async () => finish('notFound'));
    expect(screen.queryByText('mapLocNotFound')).toBeNull();
  });

  it('shows a lookup the screen is running as busy, also after the map was remounted (M6)', async () => {
    const onUseHere = vi.fn(async () => 'ok' as const);
    const { rerender, unmount } = render(<Harness onUseHere={onUseHere} busy />);
    expect(screen.getByText('locating')).toBeTruthy();
    fireEvent.click(screen.getByText('locating'));
    expect(onUseHere).not.toHaveBeenCalled();
    rerender(<Harness onUseHere={onUseHere} busy={false} />);
    expect(screen.getByText('claimUseHere')).toBeTruthy();
    unmount();
    // A fresh mount (the waiting card gave the map back after a failed send).
    render(<Harness onUseHere={onUseHere} busy />);
    expect(screen.getByText('locating')).toBeTruthy();
  });

  it('is busy in full screen too while the screen looks', () => {
    render(<Harness busy />);
    open();
    expect(within(screen.getByTestId('spot-map-full')).getByText('locating')).toBeTruthy();
  });

  it('a lookup that throws counts as not found, and the button comes back', async () => {
    render(<Harness onUseHere={async () => { throw new Error('boom'); }} />);
    await act(async () => press());
    expect(screen.getByText('mapLocNotFound')).toBeTruthy();
    expect(screen.getByText('claimUseHere')).toBeTruthy();
  });
});
