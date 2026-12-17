// @vitest-environment jsdom
/**
 * SYC-705: the web "where was the cat?" picker on MapLibre. The pin stays in
 * the middle; the parent hears the new centre once per user move (a drag's
 * 'moveend', a tap's recentre), never for the picker's own moves when the
 * parent changes `latitude`/`longitude`. Without WebGL the page stays usable
 * through "Use where I am now".
 *
 * A user move is faked the way MapLibre reports one: camera events that
 * carry `originalEvent`.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeMap,
  lastMap,
  makeMapConstructorThrow,
  resetMaplibreFake,
  setWebGLSupported,
} from '../map/__mocks__/maplibreFake';

vi.mock('maplibre-gl', async () => (await import('../map/__mocks__/maplibreFake')).maplibreModule);
vi.mock('pmtiles', async () => (await import('../map/__mocks__/maplibreFake')).pmtilesModule);
vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));
// The web picker reads positions through lib/currentPosition, which imports this.
vi.mock('expo-location', () => ({}));
vi.mock('@/hooks/useColors', () => ({
  useColors: () => new Proxy({}, { get: () => '#123456' }),
}));
vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => `t:${key}`, language: 'en' }),
}));
vi.mock('@/lib/mapSource', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mapSource')>()),
  useMapVersion: () => 1,
}));

import { LocationPicker } from '../LocationPicker.web';
import {
  MAPLIBRE_STYLE_ID,
  _resetMapLibreLoaderForTests,
  _setMapLibreImporterForTests,
} from '../map/useMapLibre.web';
import { fromMapLibreZoom } from '@/lib/mercator';

const realGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');

beforeEach(() => {
  resetMaplibreFake();
  _resetMapLibreLoaderForTests();
  document.getElementById(MAPLIBRE_STYLE_ID)?.remove();
});
afterEach(() => {
  cleanup();
  if (realGeolocation) Object.defineProperty(navigator, 'geolocation', realGeolocation);
  else delete (navigator as { geolocation?: unknown }).geolocation;
});

const START = { latitude: 37.4448, longitude: 24.9425 };
const ELSEWHERE = { lng: 24.95, lat: 37.45 };
/** What MapLibre puts on events a person caused. */
const userEvent = () => ({ originalEvent: new MouseEvent('mouseup') });

async function theMap(): Promise<FakeMap> {
  await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
  const map = lastMap() as FakeMap;
  await waitFor(() => expect(map.listenerCount('moveend')).toBeGreaterThan(0));
  return map;
}

function stubGeolocation(
  impl: (ok: PositionCallback, fail: PositionErrorCallback) => void,
): ReturnType<typeof vi.fn> {
  const getCurrentPosition = vi.fn(impl);
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  });
  return getCurrentPosition;
}

describe('SYC-705: the web picker on MapLibre', () => {
  it('starts on the given spot at app zoom 17 (MapLibre 16), with rotation and MapLibre keys off', async () => {
    render(<LocationPicker {...START} onChange={() => {}} />);
    const map = await theMap();
    expect(map.options.center).toEqual([START.longitude, START.latitude]);
    expect(map.options.zoom).toBe(16);
    expect(fromMapLibreZoom(map.getZoom())).toBe(17);
    expect(map.options.interactive).toBe(true);
    expect(map.dragRotate.isEnabled()).toBe(false);
    expect(map.touchZoomRotate.rotationEnabled).toBe(false);
    expect(map.keyboard.isEnabled()).toBe(false);
  });

  it('wheel zoom is off and pinch zooms about the pin, so scrolling or an off-centre pinch cannot move the spot', async () => {
    render(<LocationPicker {...START} onChange={() => {}} />);
    const map = await theMap();
    // Wheel zoom would zoom about the pointer and carry the pin off its spot
    // (and trap page scroll); the + and - buttons and keys remain.
    expect(map.scrollZoom.isEnabled()).toBe(false);
    expect(map.touchZoomRotate.isEnabled()).toBe(true);
    expect(map.touchZoomRotate.enableOptions).toEqual({ around: 'center' });
    // Rotation stays off.
    expect(map.touchZoomRotate.rotationEnabled).toBe(false);
  });

  it('a drag reports the new centre once, on release', async () => {
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    act(() => {
      // movestart, move and moveend all carry the drag's originalEvent.
      map.jumpTo({ center: ELSEWHERE }, userEvent());
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ latitude: ELSEWHERE.lat, longitude: ELSEWHERE.lng });
    // The readout follows.
    expect(screen.getByText('37.45000, 24.95000')).toBeTruthy();
  });

  it('a zoom without a move (pinch at the centre, the zoom buttons) reports nothing', async () => {
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    act(() => {
      map.jumpTo({ zoom: 17 }, userEvent());
    });
    fireEvent.click(screen.getByRole('button', { name: 't:mapZoomIn' }));
    expect(fromMapLibreZoom(map.getZoom())).toBe(19);
    fireEvent.click(screen.getByRole('button', { name: 't:mapZoomOut' }));
    expect(fromMapLibreZoom(map.getZoom())).toBe(18);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a tap brings the tapped spot to the pin, then reports it once', async () => {
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    act(() => {
      map.fire('click', { lngLat: ELSEWHERE, ...userEvent() });
    });
    const eases = map.callsTo('easeTo');
    expect(eases).toHaveLength(1);
    expect((eases[0]![0] as { center: unknown }).center).toEqual(ELSEWHERE);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ latitude: ELSEWHERE.lat, longitude: ELSEWHERE.lng });
  });

  it('a double tap lands the pin on the tapped spot, reported once, with no zoom', async () => {
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    // MapLibre's double-click zoom would zoom about the tap and move the pin off it.
    expect(map.doubleClickZoom.isEnabled()).toBe(false);
    const zoomBefore = map.getZoom();
    const tapped = map.unproject([300, 200]);
    act(() => {
      map.fire('click', { point: { x: 300, y: 200 }, ...userEvent() });
      // The second tap of the pair hits the same screen point, which by now
      // shows a different spot because the map has moved.
      map.fire('click', { point: { x: 300, y: 200 }, ...userEvent() });
    });
    expect(map.callsTo('easeTo')).toHaveLength(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ latitude: tapped.lat, longitude: tapped.lng });
    expect(map.getZoom()).toBe(zoomBefore);
  });

  it('props recentre does not call onChange', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    const zoomBefore = map.getZoom();
    // A fresh GPS fix from the parent.
    rerender(<LocationPicker latitude={ELSEWHERE.lat} longitude={ELSEWHERE.lng} onChange={onChange} />);
    expect(map.getCenter()).toEqual(ELSEWHERE);
    expect(map.getZoom()).toBe(zoomBefore);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('37.45000, 24.95000')).toBeTruthy();
  });

  it("a parent recentre during a glide or a tap's ease: the parent's spot wins, nothing is reported", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    // A glide is half-way: the camera is between spots, its moveend still due.
    const HALFWAY = { lng: 24.946, lat: 37.447 };
    map.center = { ...HALFWAY };
    // Real jumpTo stops the glide first, which fires the glide's own moveend
    // (still carrying originalEvent) at the half-way spot. The fake's moves are
    // instant, so model that here.
    const realJumpTo = map.jumpTo.bind(map);
    map.jumpTo = ((opts: Parameters<FakeMap['jumpTo']>[0], data?: Record<string, unknown>) => {
      map.fire('moveend', userEvent());
      return realJumpTo(opts, data);
    }) as FakeMap['jumpTo'];
    // A late GPS fix from the parent.
    rerender(<LocationPicker latitude={ELSEWHERE.lat} longitude={ELSEWHERE.lng} onChange={onChange} />);
    expect(map.getCenter()).toEqual(ELSEWHERE);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('37.45000, 24.95000')).toBeTruthy();
  });

  it('a camera move nobody made reports nothing', async () => {
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const map = await theMap();
    act(() => {
      // No originalEvent and not the picker's own key or tap move.
      map.setCenter(ELSEWHERE);
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ignores the echo of its own onChange', async () => {
    let parent = { ...START };
    const onChange = vi.fn((next: typeof START) => {
      parent = next;
    });
    const { rerender } = render(<LocationPicker {...parent} onChange={onChange} />);
    const map = await theMap();
    act(() => {
      map.jumpTo({ center: ELSEWHERE }, userEvent());
    });
    const movesBefore = map.calls.length;
    rerender(<LocationPicker {...parent} onChange={onChange} />);
    expect(map.calls.slice(movesBefore).map((c) => c.method)).not.toContain('jumpTo');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('the pin, the readout and the credit let drags through to the map', async () => {
    render(<LocationPicker {...START} onChange={() => {}} />);
    await theMap();
    const readout = screen.getByText('37.44480, 24.94250');
    expect(getComputedStyle(readout).pointerEvents).toBe('none');
    const credit = screen.getByText('© OpenStreetMap contributors');
    expect(getComputedStyle(credit).pointerEvents).toBe('none');
    const pin = screen.getByTestId('location-picker-pin');
    expect(getComputedStyle(pin).pointerEvents).toBe('none');
    for (const child of Array.from(pin.children)) {
      expect(getComputedStyle(child).pointerEvents).toBe('none');
    }
  });
});

describe('SYC-705: no WebGL keeps the picker usable', () => {
  it('no WebGL shows Use where I am now', async () => {
    setWebGLSupported(false);
    stubGeolocation((ok) =>
      ok({ coords: { latitude: 37.441, longitude: 24.946 } } as GeolocationPosition),
    );
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    expect(await screen.findByText('t:mapNoWebgl')).toBeTruthy();
    // Drawn on the theme's card colour, not the map's beige, so it reads in dark mode too.
    expect(getComputedStyle(screen.getByText('t:mapNoWebgl').parentElement as HTMLElement).backgroundColor).toBe('rgb(18, 52, 86)');
    expect(FakeMap.instances).toHaveLength(0);
    // No map to zoom.
    expect(screen.queryByRole('button', { name: 't:mapZoomIn' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 't:claimUseHere' }));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({ latitude: 37.441, longitude: 24.946 }),
    );
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText('37.44100, 24.94600')).toBeTruthy();
    expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
  });

  it('Use where I am now still works under StrictMode (mount, unmount, mount)', async () => {
    setWebGLSupported(false);
    stubGeolocation((ok) =>
      ok({ coords: { latitude: 37.441, longitude: 24.946 } } as GeolocationPosition),
    );
    const onChange = vi.fn();
    render(
      <React.StrictMode>
        <LocationPicker {...START} onChange={onChange} />
      </React.StrictMode>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 't:claimUseHere' }));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({ latitude: 37.441, longitude: 24.946 }),
    );
  });

  it('a map that fails to start also offers Use where I am now', async () => {
    makeMapConstructorThrow();
    render(<LocationPicker {...START} onChange={() => {}} />);
    expect(await screen.findByText('t:mapNoWebgl')).toBeTruthy();
    expect(screen.getByRole('button', { name: 't:claimUseHere' })).toBeTruthy();
  });

  it('a failed download says so and offers Use where I am now', async () => {
    _setMapLibreImporterForTests(() => Promise.reject(new Error('chunk failed')));
    render(<LocationPicker {...START} onChange={() => {}} />);
    expect(await screen.findByText('t:mapLoadFailed')).toBeTruthy();
    expect(screen.queryByText('t:mapNoWebgl')).toBeNull();
    expect(screen.getByRole('button', { name: 't:claimUseHere' })).toBeTruthy();
  });

  it('location refused: says so, reports nothing', async () => {
    setWebGLSupported(false);
    stubGeolocation((_ok, fail) => fail({ code: 1, message: 'denied' } as GeolocationPositionError));
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    fireEvent.click(await screen.findByRole('button', { name: 't:claimUseHere' }));
    expect(await screen.findByText('t:mapLocOffWeb')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ['position unavailable', 2],
    ['timed out', 3],
  ])('location %s: a plain "couldn\'t find you", no address-bar advice', async (_name, code) => {
    setWebGLSupported(false);
    stubGeolocation((_ok, fail) => fail({ code, message: 'nope' } as GeolocationPositionError));
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    fireEvent.click(await screen.findByRole('button', { name: 't:claimUseHere' }));
    expect(await screen.findByText('t:mapLocNotFound')).toBeTruthy();
    expect(screen.queryByText('t:mapLocOffWeb')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    // The button is back, to try again.
    expect(screen.getByRole('button', { name: 't:claimUseHere' }).getAttribute('aria-disabled')).not.toBe('true');
  });

  it('the browser never answers: after 15 s the button comes back to try again', async () => {
    setWebGLSupported(false);
    // An ignored permission prompt: neither callback ever runs.
    const ask = stubGeolocation(() => {});
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const button = await screen.findByRole('button', { name: 't:claimUseHere' });
    vi.useFakeTimers();
    try {
      fireEvent.click(button);
      expect(screen.getByRole('button', { name: 't:locating' })).toBeTruthy();
      await act(async () => {});
      act(() => {
        vi.advanceTimersByTime(14_999);
      });
      expect(screen.queryByRole('button', { name: 't:claimUseHere' })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByText('t:mapLocNotFound')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 't:claimUseHere' }));
      await act(async () => {});
      expect(ask).toHaveBeenCalledTimes(2);
      // SYC-871: a new reading, never a cached one, and the browser's own timeout too.
      expect(ask.mock.calls[0]![2]).toMatchObject({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    } finally {
      vi.useRealTimers();
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a late answer after the backstop gave up still places the pin', async () => {
    setWebGLSupported(false);
    let answer: PositionCallback = () => {};
    stubGeolocation((ok) => {
      answer = ok;
    });
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    const button = await screen.findByRole('button', { name: 't:claimUseHere' });
    vi.useFakeTimers();
    try {
      fireEvent.click(button);
      await act(async () => {});
      act(() => {
        vi.advanceTimersByTime(15_000);
      });
    } finally {
      vi.useRealTimers();
    }
    await act(async () => {
      answer({ coords: { latitude: 37.441, longitude: 24.946 } } as GeolocationPosition);
    });
    expect(onChange).toHaveBeenCalledWith({ latitude: 37.441, longitude: 24.946 });
    expect(screen.queryByText('t:mapLocNotFound')).toBeNull();
  });

  it('no geolocation in the browser: says so, reports nothing', async () => {
    setWebGLSupported(false);
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
    const onChange = vi.fn();
    render(<LocationPicker {...START} onChange={onChange} />);
    fireEvent.click(await screen.findByRole('button', { name: 't:claimUseHere' }));
    expect(await screen.findByText('t:mapLocNotFound')).toBeTruthy();
    expect(screen.queryByText('t:mapLocOffWeb')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('SYC-871: a screen with its own button can hide the picker\'s one', async () => {
    setWebGLSupported(false);
    render(<LocationPicker {...START} onChange={() => {}} showFallbackLocate={false} />);
    expect(await screen.findByText('t:mapNoWebgl')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 't:claimUseHere' })).toBeNull();
  });
});

describe('SYC-871: room for a button of the screen\'s own', () => {
  it('the zoom buttons move down to controlsTop (default 8)', async () => {
    const { rerender } = render(<LocationPicker {...START} onChange={() => {}} />);
    await theMap();
    const zoomTop = () =>
      getComputedStyle(screen.getByRole('button', { name: 't:mapZoomIn' }).parentElement as HTMLElement).top;
    expect(zoomTop()).toBe('8px');
    rerender(<LocationPicker {...START} onChange={() => {}} controlsTop={60} />);
    expect(zoomTop()).toBe('60px');
  });
});
