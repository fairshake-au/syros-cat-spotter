import React, { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/purropolis/Button';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { registerModalOpen } from '@/lib/modalVisibility';
import { SHEET_MAX_WIDTH } from '@/lib/appColumn';
import { fonts, fontSizes, spacing } from '@/constants/theme';
import type { UseHereAnswer } from '@/hooks/useUseHere';

/**
 * SYC-871: "Did you see the cat here?". Asked once, before an untouched
 * Ermoupoli pin is sent or saved (lib/mapStart.ts shouldAskPlace). Move the
 * pin closes it (so do the backdrop, Escape and the phone's back button).
 * Yes sends. Use where I am now runs the map's own lookup: the sheet stays
 * open while it looks, closes on a good answer, and keeps all three buttons
 * when location is off or nothing is found.
 *
 * The sheet is mounted only while open, so each ask starts clean.
 */
export function PlaceCheckSheet({
  wording,
  busy,
  onYes,
  onUseHere,
  onClose,
}: {
  /** What the line says (lib/mapStart.ts placeCheckWording): "we couldn't find
   * where you are" only when the app tried for this photo and failed. */
  wording: 'notFound' | 'started';
  /** The map's own "Use where I am now" is looking. */
  busy: boolean;
  onYes: () => void;
  onUseHere: () => Promise<UseHereAnswer>;
  onClose: () => void;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  // Keep the Home Screen nudge from floating over this (SYC-134).
  useEffect(() => registerModalOpen(), []);

  const [looking, setLooking] = useState(false);
  // Not state: two taps in one frame both see the old state.
  const lookingRef = useRef(false);
  const answeredRef = useRef(false);
  const [problem, setProblem] = useState<'off' | 'notFound' | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const useHere = async () => {
    if (lookingRef.current || busy) return;
    lookingRef.current = true;
    setLooking(true);
    setProblem(null);
    let answer: UseHereAnswer;
    try {
      answer = await onUseHere();
    } catch {
      answer = 'notFound';
    }
    lookingRef.current = false;
    if (!mounted.current) return;
    setLooking(false);
    if (answer === 'ok') onClose();
    else setProblem(answer);
  };

  const yes = () => {
    if (answeredRef.current) return;
    answeredRef.current = true;
    onYes();
  };

  const working = looking || busy;
  const title = t('placeCheckTitle');
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop} testID="place-check-sheet" accessibilityViewIsModal>
        <Pressable
          testID="place-check-backdrop"
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          role="dialog"
          aria-modal
          aria-label={title}
          style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 16 }]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text role="heading" style={[styles.title, { color: colors.foreground }]}>
              {title}
            </Text>
            <Text testID="place-check-body" style={[styles.text, { color: colors.mutedForeground }]}>
              {t(wording === 'notFound' ? 'placeCheckBody' : 'placeCheckBodyStarted')}
            </Text>
            <Button variant="accent" size="lg" block wrapLabel testID="place-check-move" onPress={onClose}>
              {t('placeCheckMove')}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              block
              wrapLabel
              busy={working}
              disabled={working}
              testID="place-check-use-here"
              onPress={useHere}
              iconLeft={<Feather name="crosshair" size={16} color={colors.secondaryForeground} />}
            >
              {working ? t('locating') : t('claimUseHere')}
            </Button>
            {problem && (
              <View style={[styles.notice, { backgroundColor: colors.card }]} role="status" accessibilityLiveRegion="polite" testID="place-check-notice">
                <Text style={[styles.noticeText, { color: colors.cardForeground }]}>
                  {t(problem === 'notFound' ? 'mapLocNotFound' : Platform.OS === 'web' ? 'mapLocOffWeb' : 'locOffNative')}
                </Text>
                {problem === 'off' && Platform.OS !== 'web' && (
                  // Nothing better to offer if the phone can't open them: the pin can still be moved.
                  <Button variant="secondary" size="sm" onPress={() => Linking.openSettings().catch(() => {})}>
                    {t('openSettings')}
                  </Button>
                )}
              </View>
            )}
            <Button
              variant="ghost"
              size="lg"
              block
              wrapLabel
              testID="place-check-yes"
              onPress={yes}
              style={{ borderWidth: 1.5, borderColor: colors.primary }}
            >
              {t('placeCheckYes')}
            </Button>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
    maxHeight: '90%',
    alignSelf: 'center',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 4 },
  body: { gap: spacing[3], paddingTop: spacing[2] },
  title: { fontFamily: fonts.bodyBold, fontSize: 20, lineHeight: 26 },
  text: { fontFamily: fonts.body, fontSize: fontSizes.md, lineHeight: 22 },
  notice: { gap: spacing[2], padding: spacing[3], borderRadius: 12, alignItems: 'flex-start' },
  noticeText: { fontSize: fontSizes.sm, fontFamily: fonts.body, lineHeight: 20 },
});
