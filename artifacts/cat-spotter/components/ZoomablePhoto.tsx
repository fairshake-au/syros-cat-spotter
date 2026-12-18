import React, { useCallback, useEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useLanguage } from '@/context/LanguageContext';
import { clampOffset, scaleFromWheel, stepScale, zoomAbout } from '@/lib/photoZoom';
import { fonts, radii, spacing } from '@/constants/theme';

/** A double-tap zooms to this, about the tapped point; a second double-tap zooms back out. */
const DOUBLE_TAP_SCALE = 2.5;
const SETTLE_MS = 180;
/** A tap this soon after a drag or pinch ended is that gesture's tail. */
const GESTURE_TAIL_MS = 150;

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
export function ZoomablePhoto({
  children,
  resetKey,
  onTap,
}: {
  children: React.ReactNode;
  resetKey: string;
  /** A single tap on the photo while it is not zoomed (the viewer closes). Waits for a double-tap to fail first. */
  onTap?: () => void;
}) {
  const { t } = useLanguage();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const boxW = useSharedValue(0);
  const boxH = useSharedValue(0);
  // A drag or pinch is under way, or ended a moment ago: a tap in that time is its tail, not a tap.
  const gesturing = useSharedValue(false);
  const gestureEndedAt = useSharedValue(0);
  const areaRef = useRef<View>(null);
  // The latest onTap, for the tap handler (which runs on the JS thread but is rebuilt only when the parent renders).
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      boxW.value = e.nativeEvent.layout.width;
      boxH.value = e.nativeEvent.layout.height;
    },
    [boxW, boxH],
  );

  /**
   * Go to `next` (clamped) around `focal` (from the area's centre), keeping the
   * photo on screen; used by the buttons ({0, 0}), the wheel and the reset.
   * Sets the saved values too, so the next gesture starts from here.
   */
  const setZoom = useCallback(
    (next: number, focal: { x: number; y: number }, animate: boolean) => {
      const to = zoomAbout({ scale: savedScale.value, x: savedX.value, y: savedY.value }, next, focal, {
        width: boxW.value,
        height: boxH.value,
      });
      cancelAnimation(scale);
      cancelAnimation(x);
      cancelAnimation(y);
      scale.value = animate ? withTiming(to.scale, { duration: SETTLE_MS }) : to.scale;
      x.value = animate ? withTiming(to.x, { duration: SETTLE_MS }) : to.x;
      y.value = animate ? withTiming(to.y, { duration: SETTLE_MS }) : to.y;
      savedScale.value = to.scale;
      savedX.value = to.x;
      savedY.value = to.y;
    },
    [scale, x, y, savedScale, savedX, savedY, boxW, boxH],
  );

  // The next photo starts unzoomed.
  useEffect(() => {
    setZoom(1, { x: 0, y: 0 }, false);
  }, [resetKey, setZoom]);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const el = areaRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return undefined;
    // A trackpad pinch reaches the website as a wheel event with ctrl held; zoom about the pointer.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setZoom(
        scaleFromWheel(savedScale.value, e.deltaY),
        { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 },
        false,
      );
    };
    // A browser starts dragging the picture itself when a mouse drags it, which cancels the pan.
    const noDrag = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('dragstart', noDrag);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('dragstart', noDrag);
    };
  }, [setZoom, savedScale]);

  const pinch = Gesture.Pinch()
    .onStart(() => {
      gesturing.value = true;
    })
    .onUpdate((e) => {
      // About the fingers' centre, from where this pinch started, so moving the fingers moves the photo too.
      const to = zoomAbout(
        { scale: savedScale.value, x: savedX.value, y: savedY.value },
        savedScale.value * e.scale,
        { x: e.focalX - boxW.value / 2, y: e.focalY - boxH.value / 2 },
        { width: boxW.value, height: boxH.value },
      );
      scale.value = to.scale;
      x.value = to.x;
      y.value = to.y;
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      savedX.value = x.value;
      savedY.value = y.value;
    })
    .onFinalize(() => {
      gesturing.value = false;
      gestureEndedAt.value = Date.now();
    });

  const pan = Gesture.Pan()
    .maxPointers(1)
    .onStart(() => {
      gesturing.value = true;
    })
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
    })
    .onFinalize(() => {
      gesturing.value = false;
      gestureEndedAt.value = Date.now();
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDistance(10)
    .maxDelay(250)
    .onEnd((e, success) => {
      if (!success) return;
      const to = zoomAbout(
        { scale: savedScale.value, x: savedX.value, y: savedY.value },
        savedScale.value > 1 ? 1 : DOUBLE_TAP_SCALE,
        { x: e.x - boxW.value / 2, y: e.y - boxH.value / 2 },
        { width: boxW.value, height: boxH.value },
      );
      scale.value = withTiming(to.scale, { duration: SETTLE_MS });
      x.value = withTiming(to.x, { duration: SETTLE_MS });
      y.value = withTiming(to.y, { duration: SETTLE_MS });
      savedScale.value = to.scale;
      savedX.value = to.x;
      savedY.value = to.y;
    });

  // Runs on the JS thread, so it can call React. Listed after the double-tap in an Exclusive,
  // it only fires once the double-tap has failed.
  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .maxDistance(10)
    .maxDuration(250)
    .runOnJS(true)
    .onEnd((_e, success) => {
      if (!success || savedScale.value > 1) return;
      // The tail of a flick or a pinch can look like a tap, and can beat the pinch saving its scale.
      if (gesturing.value || Date.now() - gestureEndedAt.value < GESTURE_TAIL_MS) return;
      onTapRef.current?.();
    });

  const photoStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <View ref={areaRef} style={styles.area} onLayout={onLayout} testID="photo-zoom-area">
      <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(doubleTap, singleTap))}>
        {/* Not moved or scaled itself, so the touch positions are measured from the area. */}
        <View style={styles.hit} collapsable={false}>
          <Animated.View style={[styles.photo, photoStyle]}>
            {/* The picture takes no pointer events: the gestures belong to the box around it, and a browser can't pick the picture up. */}
            <View style={styles.picture} testID="photo-zoom-picture">
              {children}
            </View>
          </Animated.View>
        </View>
      </GestureDetector>
      <View style={styles.buttons} pointerEvents="box-none">
        <Pressable
          testID="photo-zoom-in"
          accessibilityRole="button"
          accessibilityLabel={t('mapZoomIn')}
          onPress={() => setZoom(stepScale(savedScale.value, 1), { x: 0, y: 0 }, true)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>+</Text>
        </Pressable>
        <Pressable
          testID="photo-zoom-out"
          accessibilityRole="button"
          accessibilityLabel={t('mapZoomOut')}
          onPress={() => setZoom(stepScale(savedScale.value, -1), { x: 0, y: 0 }, true)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>{'\u2212'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, overflow: 'hidden', userSelect: 'none' },
  hit: { flex: 1, overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  picture: { width: '100%', height: '100%', pointerEvents: 'none' },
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
