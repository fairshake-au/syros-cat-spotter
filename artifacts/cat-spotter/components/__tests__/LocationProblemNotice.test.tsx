// @vitest-environment jsdom
/** SYC-871: the one notice the map and the place question both show. */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ os: 'web' as string, openSettings: vi.fn() }));

vi.mock('react-native', async () => {
  const rn = await vi.importActual<Record<string, unknown>>('react-native-web');
  return {
    ...rn,
    Platform: { ...(rn.Platform as object), get OS() { return h.os; } },
    Linking: { openSettings: h.openSettings },
  };
});
vi.mock('@/hooks/useColors', () => ({
  useColors: () => new Proxy({}, { get: () => '#123456' }),
}));
vi.mock('@/context/LanguageContext', async () => {
  const { TRANSLATIONS } = await import('@/lib/i18n');
  return { useLanguage: () => ({ t: (k: string) => TRANSLATIONS.en[k] ?? k }) };
});

import { LocationProblemNotice } from '../LocationProblemNotice';
import { TRANSLATIONS } from '@/lib/i18n';

const en = TRANSLATIONS.en;

describe('LocationProblemNotice', () => {
  beforeEach(() => {
    h.os = 'web';
    h.openSettings.mockReset();
    h.openSettings.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it('is a polite status with the not-found words, and no button', () => {
    render(<LocationProblemNotice problem="notFound" testID="n" />);
    const box = screen.getByTestId('n');
    expect(box.getAttribute('role')).toBe('status');
    expect(box.textContent).toBe(en.mapLocNotFound);
    expect(screen.queryByText(en.openSettings)).toBeNull();
  });

  it('says the browser words on the web when location is off, with no button', () => {
    render(<LocationProblemNotice problem="off" testID="n" />);
    expect(screen.getByTestId('n').textContent).toBe(en.mapLocOffWeb);
    expect(screen.queryByText(en.openSettings)).toBeNull();
  });

  it('says the phone words and offers Open Settings on a phone', () => {
    h.os = 'ios';
    render(<LocationProblemNotice problem="off" testID="n" />);
    expect(screen.getByTestId('n').textContent).toContain(en.locOffNative);
    fireEvent.click(screen.getByText(en.openSettings));
    expect(h.openSettings).toHaveBeenCalledTimes(1);
  });
});
