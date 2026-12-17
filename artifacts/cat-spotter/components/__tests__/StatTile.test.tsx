// @vitest-environment jsdom
/**
 * SYC-143: the Greek labels on the Home stat tiles ("ΔΙΑΚΡΊΣΕΙ / Σ",
 * "ΑΝΑΚΑΛΎ / ΨΕΙΣ") broke in the middle of words on a phone, and kept
 * accents Greek capitals don't carry. The label now drops the accents,
 * never breaks inside a word, and steps its letter-spacing then its size
 * down only as far as it needs to for the longest word to fit. Tiles in one
 * StatTileGroup share the smallest step, so a row reads as one size.
 *
 * jsdom does no layout, so each label's width is faked from its own inline
 * font-size/letter-spacing: (7/12 of the font size + spacing) per character
 * of its longest word, against a 70px-wide box.
 */
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useColors', () => ({
  useColors: () => ({ card: '#fff', foreground: '#000', mutedForeground: '#666' }),
}));

// react-native-web drops accessibilityHint from the DOM, so record what each Pressable was given.
const pressHints = vi.hoisted(() => [] as Array<string | undefined>);
vi.mock('react-native', async (orig) => {
  const rn = await orig<typeof import('react-native')>();
  const Real = rn.Pressable;
  const Spy = React.forwardRef<unknown, { accessibilityHint?: string }>((props, ref) => {
    pressHints.push(props.accessibilityHint);
    return <Real {...(props as object)} ref={ref as never} />;
  });
  return { ...rn, Pressable: Spy };
});

vi.mock('@expo/vector-icons', () => ({
  Feather: (p: { name: string }) => <i data-testid="chevron" data-name={p.name} />,
}));

import { StatTile, StatTileGroup } from '../purropolis/StatTile';

const BOX = 70;
function longestWordWidth(el: HTMLElement): number {
  const fontSize = parseFloat(el.style.fontSize || '12');
  const spacing = parseFloat(el.style.letterSpacing || '0');
  const longest = Math.max(...(el.textContent ?? '').split(/\s+/).map((w) => w.length));
  return longest * ((fontSize * 7) / 12 + spacing);
}

const originals = {
  scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'),
  clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
};
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return BOX;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return Math.max(BOX, Math.ceil(longestWordWidth(this)));
    },
  });
});
afterAll(() => {
  if (originals.scrollWidth) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', originals.scrollWidth);
  if (originals.clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originals.clientWidth);
});
afterEach(cleanup);

const label = (getByText: (t: string) => HTMLElement, text: string) => getByText(text);

describe('StatTile label', () => {
  it('writes Greek capitals without accents', () => {
    const { getByText } = render(<StatTile value={2} label="Διακρίσεις" />);
    expect(getByText('ΔΙΑΚΡΙΣΕΙΣ')).toBeTruthy();
  });

  it('keeps the design size and spacing for a label that fits', () => {
    const { getByText } = render(<StatTile value={3} label="Είδες" />);
    const el = label(getByText, 'ΕΙΔΕΣ');
    expect(parseFloat(el.style.fontSize)).toBe(12);
    expect(parseFloat(el.style.letterSpacing)).toBeCloseTo(1.44);
  });

  it('shrinks a long word until it fits, and never lets it break mid-word', () => {
    // "ΑΝΑΚΑΛΥΨΕΙΣ": 11 letters is 11 * 8.44 = 93px at the design size.
    const { getByText } = render(<StatTile value={2} label="Πρώτες ανακαλύψεις" />);
    const el = label(getByText, 'ΠΡΩΤΕΣ ΑΝΑΚΑΛΥΨΕΙΣ');
    const size = parseFloat(el.style.fontSize);
    expect(size).toBeLessThan(12);
    expect(size).toBeGreaterThanOrEqual(9);
    expect(longestWordWidth(el)).toBeLessThanOrEqual(BOX);
    expect(el.style.overflowWrap).toBe('normal');
    expect(el.style.wordBreak).toBe('normal');
  });

  it('allows a break inside the word only when even the smallest size cannot fit it', () => {
    const { getByText } = render(<StatTile value={1} label="Supercalifragilistic" />);
    const el = label(getByText, 'SUPERCALIFRAGILISTIC');
    expect(parseFloat(el.style.fontSize)).toBe(9);
    expect(el.style.overflowWrap).toBe('anywhere');
  });

  it('gives every tile in a group the smallest size any of them needed', () => {
    const { getByText } = render(
      <StatTileGroup>
        <StatTile value={3} label="Είδες" />
        <StatTile value={2} label="Πρώτες ανακαλύψεις" />
      </StatTileGroup>,
    );
    const short = label(getByText, 'ΕΙΔΕΣ');
    const long = label(getByText, 'ΠΡΩΤΕΣ ΑΝΑΚΑΛΥΨΕΙΣ');
    expect(parseFloat(long.style.fontSize)).toBeLessThan(12);
    expect(short.style.fontSize).toBe(long.style.fontSize);
    expect(short.style.letterSpacing).toBe(long.style.letterSpacing);
  });
});

describe('StatTile as a button (SYC-869)', () => {
  it('without onPress it is not a button and has no chevron', () => {
    const { queryByRole, queryByTestId } = render(<StatTile value={3} label="Spotted" />);
    expect(queryByRole('button')).toBeNull();
    expect(queryByTestId('chevron')).toBeNull();
  });

  it('with onPress the whole tile is one button: number and label spoken together, with the hint', () => {
    const onPress = vi.fn();
    const { getByRole } = render(
      <StatTile value={7} label="Spotted" onPress={onPress} accessibilityHint="Opens the cats you spotted." />,
    );
    const button = getByRole('button');
    expect(button.getAttribute('aria-label')).toBe('7 Spotted');
    expect(pressHints).toContain('Opens the cats you spotted.');
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('the button keeps the tile\'s own colour, padding and the caller\'s style', () => {
    const plain = render(<StatTile value={3} label="Spotted" tone="terra" style={{ marginTop: 9 }} />);
    const tile = plain.container.firstElementChild as HTMLElement;
    cleanup();
    const { getByRole } = render(
      <StatTile value={3} label="Spotted" tone="terra" style={{ marginTop: 9 }} onPress={() => {}} />,
    );
    const button = getByRole('button');
    expect(tile.style.backgroundColor).not.toBe('');
    expect(button.style.backgroundColor).toBe(tile.style.backgroundColor);
    expect(button.style.marginTop).toBe('9px');
    // Padding, radius and minimum width come from the tile's StyleSheet classes.
    const classes = tile.className.split(/\s+/).filter(Boolean);
    expect(classes.length).toBeGreaterThan(0);
    for (const c of classes) expect(button.className.split(/\s+/)).toContain(c);
  });

  it('a dash is spoken as just the label', () => {
    const { getByRole } = render(<StatTile value="—" label="Badges" onPress={() => {}} />);
    expect(getByRole('button').getAttribute('aria-label')).toBe('Badges');
  });

  it('the chevron is a small chevron-right hidden from screen readers', () => {
    const { getByTestId } = render(<StatTile value={1} label="Spotted" onPress={() => {}} />);
    const chevron = getByTestId('chevron');
    expect(chevron.getAttribute('data-name')).toBe('chevron-right');
    expect(chevron.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('the chevron does not change the shared label size', () => {
    const { getByText } = render(
      <StatTileGroup>
        <StatTile value={3} label="Είδες" onPress={() => {}} />
        <StatTile value={2} label="Πρώτες ανακαλύψεις" onPress={() => {}} />
        <StatTile value={1} label="Διακρίσεις" onPress={() => {}} />
      </StatTileGroup>,
    );
    const long = getByText('ΠΡΩΤΕΣ ΑΝΑΚΑΛΥΨΕΙΣ');
    expect(parseFloat(long.style.fontSize)).toBeLessThan(12);
    expect(getByText('ΕΙΔΕΣ').style.fontSize).toBe(long.style.fontSize);
    expect(getByText('ΔΙΑΚΡΙΣΕΙΣ').style.fontSize).toBe(long.style.fontSize);
  });
});
