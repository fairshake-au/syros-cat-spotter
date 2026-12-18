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

function chain(): any {
  const target = () => undefined;
  return new Proxy(target, { get: () => (..._a: unknown[]) => chain(), apply: () => chain() });
}

export function gestureHandlerMock() {
  const Gesture = new Proxy({}, { get: () => () => chain() });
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
