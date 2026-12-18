import React, { useCallback, useEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useLanguage } from '@/context/LanguageContext';
import { clampOffset, clampScale, scaleFromWheel, stepScale } from '@/lib/photoZoom';
import { fonts, radii, spacing } from '@/constants/theme';

/** A double-tap zooms to this; a second double-tap zooms back out. */
const DOUBLE_TAP_SCALE = 2.5;
const SETTLE_MS = 180;

/**
 * Zoom and move around the photo it holds (SYC-870). Pinch, drag and
 * double-tap come from react-native-gesture-handler; the + and - buttons
 * work from a keyboard. On the website a trackpad pinch (a wheel event with
 * ctrl held) zooms too. Scale runs from 1 to 5 and the photo can't be
 * dragged off its box. `resetKey` changing (the next photo) puts it back at 1.
 *
 * Pinch and drag follow the gesture-handler guide: the finished value is
 * saved when a gesture ends and the next one starts from it. Every handler
 * works on shared values only, so none of them calls back into React.
 *
 * Needs a gesture-handler root above it, which the full-screen view puts
 * inside its pop-up (Android doesn't pass touches to a root outside a Modal).
 */
export function ZoomablePhoto({ children, resetKey }: { children: React.ReactNode; resetKey: string }) {
  const { t } = useLanguage();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const boxW = useSharedValue(0);
  const boxH = useSharedValue(0);
  const areaRef = useRef<View>(null);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      boxW.value = e.nativeEvent.layout.width;
      boxH.value = e.nativeEvent.layout.height;
    },
    [boxW, boxH],
  );

  /** Go to `next` (clamped) with the photo kept on screen; used by the buttons, the wheel and the reset. */
  const setZoom = useCallback(
    (next: number, animate: boolean) => {
      const s = clampScale(next);
      const o = clampOffset({ x: x.value, y: y.value }, s, { width: boxW.value, height: boxH.value });
      cancelAnimation(scale);
      cancelAnimation(x);
      cancelAnimation(y);
      scale.value = animate ? withTiming(s, { duration: SETTLE_MS }) : s;
      x.value = animate ? withTiming(o.x, { duration: SETTLE_MS }) : o.x;
      y.value = animate ? withTiming(o.y, { duration: SETTLE_MS }) : o.y;
      savedScale.value = s;
      savedX.value = o.x;
      savedY.value = o.y;
    },
    [scale, x, y, savedScale, savedX, savedY, boxW, boxH],
  );

  // The next photo starts unzoomed.
  useEffect(() => {
    setZoom(1, false);
  }, [resetKey, setZoom]);

  // A trackpad pinch reaches the website as a wheel event with ctrl held.
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const el = areaRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return undefined;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(scaleFromWheel(savedScale.value, e.deltaY), false);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom, savedScale]);

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = clampScale(savedScale.value * e.scale);
      const o = clampOffset({ x: x.value, y: y.value }, scale.value, { width: boxW.value, height: boxH.value });
      x.value = o.x;
      y.value = o.y;
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      savedX.value = x.value;
      savedY.value = y.value;
    });

  const pan = Gesture.Pan()
    .onUpdate((e) => {
      const o = clampOffset(
        { x: savedX.value + e.translationX, y: savedY.value + e.translationY },
        scale.value,
        { width: boxW.value, height: boxH.value },
      );
      x.value = o.x;
      y.value = o.y;
    })
    .onEnd(() => {
      savedX.value = x.value;
      savedY.value = y.value;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((_e, success) => {
      if (!success) return;
      const next = scale.value > 1 ? 1 : DOUBLE_TAP_SCALE;
      scale.value = withTiming(next, { duration: SETTLE_MS });
      savedScale.value = next;
      if (next === 1) {
        x.value = withTiming(0, { duration: SETTLE_MS });
        y.value = withTiming(0, { duration: SETTLE_MS });
        savedX.value = 0;
        savedY.value = 0;
      }
    });

  const photoStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <View ref={areaRef} style={styles.area} onLayout={onLayout} testID="photo-zoom-area">
      <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
        <Animated.View style={[styles.photo, photoStyle]}>{children}</Animated.View>
      </GestureDetector>
      <View style={styles.buttons} pointerEvents="box-none">
        <Pressable
          testID="photo-zoom-in"
          accessibilityRole="button"
          accessibilityLabel={t('mapZoomIn')}
          onPress={() => setZoom(stepScale(savedScale.value, 1), true)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>+</Text>
        </Pressable>
        <Pressable
          testID="photo-zoom-out"
          accessibilityRole="button"
          accessibilityLabel={t('mapZoomOut')}
          onPress={() => setZoom(stepScale(savedScale.value, -1), true)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>{'−'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  buttons: {
    position: 'absolute',
    right: spacing[2],
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    gap: spacing[2],
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#111', fontFamily: fonts.bodyBold, fontSize: 24, lineHeight: 28 },
});
