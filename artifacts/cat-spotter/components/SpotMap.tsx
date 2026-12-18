import React, { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LocationPicker, type LocationPickerProps } from '@/components/LocationPicker';
import { Button } from '@/components/purropolis/Button';
import { useColors } from '@/hooks/useColors';
import type { UseHereAnswer } from '@/hooks/useUseHere';
import { useLanguage } from '@/context/LanguageContext';
import { registerModalOpen } from '@/lib/modalVisibility';
import { SHEET_MAX_WIDTH } from '@/lib/appColumn';
import { fonts, fontSizes, spacing } from '@/constants/theme';

export interface SpotMapProps extends Pick<LocationPickerProps, 'latitude' | 'longitude' | 'onChange' | 'pinColor' | 'style'> {
  /** Looks up where the phone is now and moves the pin there (the screen does
   * both). It answers `ok` when it found a position, or when there is nothing
   * more to say. */
  onUseHere: () => Promise<UseHereAnswer>;
  /** A new start for the map: the picker remounts there. A key on the picker,
   * not on this component, so full screen stays open. */
  startKey?: number;
  /** The screen is running a lookup (this map's, before a remount, or the
   * question's): the button shows it is looking and takes no tap. */
  busy?: boolean;
  /** The page already shows "location is off" help, so this map doesn't repeat it there (full screen still does). */
  offHelpShown?: boolean;
}

// The web picker draws its coordinates at the bottom left and its credit at the
// bottom right; the buttons sit above them.
const EDGE = spacing[2];
const ABOVE_CREDIT = Platform.OS === 'web' ? 36 : EDGE;
// The expand button takes the top right corner; the web zoom buttons go under it.
const EXPAND_SIZE = 44;
const CONTROLS_TOP = EDGE + EXPAND_SIZE + EDGE;
// The web zoom buttons' column (LocationPicker.web.tsx: 44px wide, 8px in from
// the right). Use where I am now keeps to the room left of it, so a long label
// (Greek, French) wraps instead of running under the zoom buttons.
const ZOOM_COLUMN = 44;
const COLUMN_GAP = spacing[3];

/**
 * SYC-871: the New spot map. The pan-to-pick picker with **Use where I am
 * now** (bottom left), an expand button (top right) and a full-screen view with
 * **Done**. Only one picker is mounted at a time: the one in the page gives way
 * to the one in full screen and back, each starting at the pin as the screen
 * has it. Opening and closing never report a move; only the spotter moving the
 * pin does. For New spot only: the report screen and the claim sheet keep the
 * plain picker.
 */
export function SpotMap({
  latitude,
  longitude,
  onChange,
  onUseHere,
  pinColor,
  style,
  startKey = 0,
  offHelpShown = false,
  busy = false,
}: SpotMapProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [looking, setLooking] = useState(false);
  const lookingRef = useRef(false);
  // Tied to the start it was asked under: a new start (a late position moving
  // the pin, or this lookup's own answer) takes the line away with it.
  const [found, setFound] = useState<{ kind: 'off' | 'notFound'; startKey: number } | null>(null);
  const problem = found && found.startKey === startKey ? found.kind : null;
  const expandRef = useRef<View>(null);
  const wasExpanded = useRef(false);
  useEffect(() => {
    // Closing full screen: keyboard focus goes back to the button that opened it (web).
    if (wasExpanded.current && !expanded && Platform.OS === 'web') {
      (expandRef.current as unknown as { focus?: () => void } | null)?.focus?.();
    }
    wasExpanded.current = expanded;
  }, [expanded]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const useHere = async () => {
    // Not state: two taps in one frame both see the old state.
    if (lookingRef.current || busy) return;
    lookingRef.current = true;
    setLooking(true);
    setFound(null);
    const askedUnder = startKey;
    let answer: UseHereAnswer;
    try {
      answer = await onUseHere();
    } catch {
      answer = 'notFound';
    }
    lookingRef.current = false;
    if (!mounted.current) return;
    setLooking(false);
    setFound(answer === 'ok' ? null : { kind: answer, startKey: askedUnder });
  };

  const showLooking = looking || busy;
  const useHereButton = (
    <Button
      variant="secondary"
      size="md"
      busy={showLooking}
      disabled={showLooking}
      onPress={useHere}
      wrapLabel
      iconLeft={<Feather name="crosshair" size={16} color={colors.secondaryForeground} />}
      testID="spot-map-use-here"
    >
      {showLooking ? t('locating') : t('claimUseHere')}
    </Button>
  );

  // In the page, where the screen already shows "location is off", this stays
  // quiet. Never in full screen: the page's help is behind the map there.
  const notice = (inFullScreen: boolean) => {
    const showOff = problem === 'off' && (inFullScreen || !offHelpShown);
    if (problem !== 'notFound' && !showOff) return null;
    return (
      <View style={[styles.notice, { backgroundColor: colors.card }]} role="status" accessibilityLiveRegion="polite" testID="spot-map-notice">
        <Text style={[styles.noticeText, { color: colors.cardForeground }]}>
          {t(problem === 'notFound' ? 'mapLocNotFound' : Platform.OS === 'web' ? 'mapLocOffWeb' : 'locOffNative')}
        </Text>
        {showOff && Platform.OS !== 'web' && (
          // Nothing better to offer if the phone can't open them: the map works.
          <Button variant="secondary" size="sm" onPress={() => Linking.openSettings().catch(() => {})}>
            {t('openSettings')}
          </Button>
        )}
      </View>
    );
  };

  const picker = (pickerStyle: object | undefined, controlsTop: number) => (
    <LocationPicker
      key={startKey}
      latitude={latitude}
      longitude={longitude}
      onChange={onChange}
      pinColor={pinColor}
      style={pickerStyle}
      showFallbackLocate={false}
      controlsTop={controlsTop}
    />
  );

  return (
    <View>
      {expanded ? (
        // The room the map had, so the page doesn't jump while full screen is open.
        <View style={style} />
      ) : (
        <View>
          {picker(style, CONTROLS_TOP)}
          <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            <Pressable
              ref={expandRef}
              accessibilityRole="button"
              accessibilityLabel={t('mapFullScreen')}
              onPress={() => setExpanded(true)}
              style={[styles.expand, { backgroundColor: colors.card, borderColor: colors.border }]}
              testID="spot-map-expand"
            >
              <Feather name="maximize-2" size={18} color={colors.foreground} />
            </Pressable>
            <View style={styles.useHere} pointerEvents="box-none" testID="spot-map-page-use-here">
              {useHereButton}
            </View>
          </View>
        </View>
      )}
      {!expanded && notice(false)}
      {expanded && (
        <Modal visible animationType="fade" onRequestClose={() => setExpanded(false)}>
          <FullScreen
            onDone={() => setExpanded(false)}
            controls={{ notice: notice(true), useHereButton }}
            renderPicker={(top) => picker(styles.fullPicker, top)}
          />
        </Modal>
      )}
    </View>
  );
}

function FullScreen({
  onDone,
  controls,
  renderPicker,
}: {
  onDone: () => void;
  controls: { notice: React.ReactNode; useHereButton: React.ReactNode };
  renderPicker: (controlsTop: number) => React.ReactNode;
}) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  // Keep the Home Screen nudge from floating over this (SYC-134).
  useEffect(() => registerModalOpen(), []);
  return (
    // Named with the question the page asks above the map, for screen readers.
    <View style={styles.full} testID="spot-map-full" role="dialog" aria-modal aria-label={t('whereDidYouSeeIt')}>
      {/* No expand button here, so the zoom buttons take the top right corner. */}
      {renderPicker(insets.top + EDGE)}
      <View
        pointerEvents="box-none"
        style={[styles.fullControls, { paddingBottom: Math.max(insets.bottom, 0) + ABOVE_CREDIT }]}
      >
        {/* A column no wider than a sheet, centred: Done was the width of a desktop window. */}
        <View style={styles.fullColumn} testID="spot-map-full-controls">
          {controls.notice}
          {/* In the flow, between the notice and Done: nothing overlaps. */}
          <View style={styles.fullUseHere} testID="spot-map-full-use-here">
            {controls.useHereButton}
          </View>
          <Button variant="accent" size="lg" block onPress={onDone} testID="spot-map-done">
            {t('claimDone')}
          </Button>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  expand: {
    position: 'absolute',
    top: EDGE,
    right: EDGE,
    width: EXPAND_SIZE,
    height: EXPAND_SIZE,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  useHere: {
    position: 'absolute',
    left: EDGE,
    right: EDGE + ZOOM_COLUMN + EDGE,
    bottom: ABOVE_CREDIT,
    alignItems: 'flex-start',
  },
  notice: { gap: spacing[2], padding: spacing[3], borderRadius: 12, marginTop: spacing[2], alignItems: 'flex-start' },
  noticeText: { fontSize: fontSizes.sm, fontFamily: fonts.body, lineHeight: 20 },
  fullUseHere: { alignSelf: 'flex-start' },
  full: { flex: 1 },
  fullPicker: { flex: 1, borderRadius: 0 },
  fullControls: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing[4],
  },
  fullColumn: { width: '100%', maxWidth: SHEET_MAX_WIDTH, alignSelf: 'center', gap: COLUMN_GAP },
});
