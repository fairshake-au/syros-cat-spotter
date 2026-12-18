/**
 * SYC-870: stand-ins for react-native-gesture-handler and react-native-reanimated
 * in the full-screen photo tests. Pinch, drag and double-tap can't run in jsdom
 * (they are checked in the simulator), so a gesture is a chainable no-op and a
 * shared value is a plain `{ value }` kept in `shared`, in creation order.
 * ZoomablePhoto creates its scale first, so `zoomScale()` reads `shared[0]`.
 *
 *   vi.mock('react-native-gesture-handler', async () => (await import('./helpers/zoomMocks')).gestureHandlerMock());
 *   vi.mock('react-native-reanimated', async () => (await import('./helpers/zoomMocks')).reanimatedZoomMock());
 */
import React from 'react';

export const shared: { value: any }[] = [];
export const zoomScale = () => shared[0]?.value as number;

/** The shared values ZoomablePhoto makes, in order. */
export const SV = { scale: 0, savedScale: 1, x: 2, y: 3, savedX: 4, savedY: 5, boxW: 6, boxH: 7 } as const;
export const sv = (name: keyof typeof SV) => shared[SV[name]];

/** A gesture the component built: its type, the callbacks it set and the settings it chained. */
export interface FakeGesture {
  type: 'pinch' | 'pan' | 'tap';
  handlers: Record<string, (...a: any[]) => void>;
  config: Record<string, unknown[]>;
}
export const gestures: FakeGesture[] = [];
/** The tap counts of each Exclusive group, in the order given. */
export const exclusives: number[][] = [];
/** The latest one of a type (the component builds them again on each render); a tap by its tap count. */
export function lastGesture(type: FakeGesture['type'], taps?: number): FakeGesture {
  const found = [...gestures].reverse().find((g) => g.type === type && (taps === undefined || g.config.numberOfTaps?.[0] === taps));
  if (!found) throw new Error(`no ${type} gesture`);
  return found;
}

function gesture(type: FakeGesture['type']): any {
  const g: FakeGesture = { type, handlers: {}, config: {} };
  gestures.push(g);
  const proxy: any = new Proxy(g, {
    get: (t, k: string) =>
      k in t
        ? (t as any)[k]
        : (...a: unknown[]) => {
            if (k.startsWith('on')) t.handlers[k] = a[0] as any;
            else t.config[k] = a;
            return proxy;
          },
  });
  return proxy;
}

export function gestureHandlerMock() {
  const group = () => ({});
  const exclusive = (...gs: { config: Record<string, unknown[]> }[]) => {
    exclusives.push(gs.map((g) => g.config.numberOfTaps?.[0] as number));
    return {};
  };
  const Gesture = {
    Pinch: () => gesture('pinch'),
    Pan: () => gesture('pan'),
    Tap: () => gesture('tap'),
    Simultaneous: group,
    Exclusive: exclusive,
  };
  return {
    __esModule: true,
    Gesture,
    GestureDetector: ({ children }: { children?: React.ReactNode }) => children,
    GestureHandlerRootView: ({ children, style }: { children?: React.ReactNode; style?: unknown }) =>
      React.createElement('div', { 'data-testid': 'gesture-root', 'data-style': JSON.stringify(style) }, children),
  };
}

export function reanimatedZoomMock() {
  const AnimatedView = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  const Animated = { createAnimatedComponent: (C: unknown) => C, View: AnimatedView };
  return {
    __esModule: true,
    default: Animated,
    View: AnimatedView,
    useSharedValue: (v: unknown) => {
      const ref = React.useRef<{ value: unknown } | null>(null);
      if (!ref.current) {
        ref.current = { value: v };
        shared.push(ref.current);
      }
      return ref.current;
    },
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (to: unknown) => to,
    cancelAnimation: () => undefined,
  };
}
