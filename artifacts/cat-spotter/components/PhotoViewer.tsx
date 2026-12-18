import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '@/context/LanguageContext';
import { registerModalOpen } from '@/lib/modalVisibility';
import { SHEET_MAX_WIDTH } from '@/lib/appColumn';
import { photoSource } from '@/lib/urls';
import { SightingPhoto } from '@/components/SightingPhoto';
import { ZoomablePhoto } from '@/components/ZoomablePhoto';
import { fonts, fontSizes, radii, spacing } from '@/constants/theme';

/**
 * One photo the full-screen view can show. A photo from the server has a
 * `url`; a photo still on the phone has a `uri` (a file, or an `idb:`
 * reference on the web) or `base64`, read the way SightingPhoto reads them.
 */
export interface ViewerPhoto {
  /** Stable, so zoom starts again when the photo changes. */
  key: string;
  /** What a screen reader says for the photo, and the caption when there is no date. */
  label: string;
  url?: string;
  uri?: string;
  base64?: string;
}

/**
 * Photos full screen (SYC-44 PR 6.1; report-an-issue.md §3.2, D8; SYC-870):
 * the photo, which you can zoom with a pinch, a double-tap, or + and -, then
 * the date, who spotted it, **Close**, and beneath them **Report an issue
 * with this photo**. With more than one photo, Previous and Next step through
 * them. The link is quiet, never bigger than Close, and appears only when
 * `onReport` is given (PR 6.2's reason sheet). A photo from the server is only
 * ever opened once the phone has loaded it, so nothing here changes what
 * works offline (spec §4.2).
 */
export function PhotoViewer({
  photos,
  initialIndex = 0,
  date,
  byline,
  onClose,
  onReport,
}: {
  photos: ViewerPhoto[];
  initialIndex?: number;
  /** Already formatted for the reader's language. Without it the photo's label is the caption. */
  date?: string;
  /** Who spotted it, ready to show (`bylineFor`). */
  byline?: string;
  onClose: () => void;
  /** Gets the photo on show. */
  onReport?: (photo: ViewerPhoto) => void;
}) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), Math.max(photos.length - 1, 0)));
  // Keep the Home Screen nudge from floating over this (SYC-134).
  useEffect(() => registerModalOpen(), []);
  const at = Math.min(index, photos.length - 1);
  const photo = photos[at];
  if (!photo) return null;
  const many = photos.length > 1;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      {/* The gesture root lives inside the Modal: Android won't pass touches to one outside it. */}
      <GestureHandlerRootView style={styles.root}>
        <View
          style={[
            styles.backdrop,
            { paddingTop: insets.top + spacing[4], paddingBottom: insets.bottom + spacing[4] },
          ]}
          testID="sighting-photo-viewer"
        >
          <Pressable
            testID="photo-viewer-backdrop"
            accessible={false}
            style={StyleSheet.absoluteFill}
            onPress={onClose}
          />
          <ZoomablePhoto resetKey={photo.key} onTap={onClose}>
            {photo.url !== undefined ? (
              <Image key={photo.key} source={photoSource(photo.url)} accessibilityLabel={photo.label} style={styles.photo} contentFit="contain" />
            ) : (
              <SightingPhoto
                key={photo.key}
                uri={photo.uri}
                base64={photo.base64}
                accessibilityLabel={photo.label}
                style={styles.photo}
                contentFit="contain"
              />
            )}
          </ZoomablePhoto>
          {many ? (
            <View style={styles.pager}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('photoViewerPrevious')}
                accessibilityState={{ disabled: at === 0 }}
                disabled={at === 0}
                onPress={() => setIndex(at - 1)}
                hitSlop={8}
                style={[styles.pagerButton, at === 0 && styles.pagerOff]}
              >
                <Text style={styles.pagerText}>{'\u2039'}</Text>
              </Pressable>
              <Text testID="photo-viewer-count" accessibilityLiveRegion="polite" style={styles.count}>
                {t('photoViewerCount').replace('{n}', String(at + 1)).replace('{total}', String(photos.length))}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('photoViewerNext')}
                accessibilityState={{ disabled: at === photos.length - 1 }}
                disabled={at === photos.length - 1}
                onPress={() => setIndex(at + 1)}
                hitSlop={8}
                style={[styles.pagerButton, at === photos.length - 1 && styles.pagerOff]}
              >
                <Text style={styles.pagerText}>{'\u203A'}</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.footer}>
            <View style={styles.footerRow}>
              <View style={styles.caption}>
                <Text testID="photo-viewer-date" style={styles.date}>
                  {date ?? photo.label}
                </Text>
                {byline ? (
                  <Text testID="photo-viewer-spotter" style={styles.spotter} numberOfLines={1}>
                    {byline}
                  </Text>
                ) : null}
              </View>
              <Pressable
                testID="sighting-photo-viewer-close"
                accessibilityRole="button"
                onPress={onClose}
                hitSlop={8}
                style={styles.close}
              >
                <Text style={styles.closeText}>{t('extraPhotoClose')}</Text>
              </Pressable>
            </View>
            {onReport ? (
              <Pressable
                testID="photo-viewer-report"
                accessibilityRole="link"
                onPress={() => onReport(photo)}
                hitSlop={8}
                style={styles.report}
              >
                <Text style={styles.reportText}>{t('reportIssuePhotoLink')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    paddingHorizontal: spacing[4],
  },
  photo: { width: '100%', height: '100%' },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[4],
    paddingTop: spacing[2],
  },
  pagerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pagerOff: { opacity: 0.35 },
  pagerText: { color: '#fff', fontFamily: fonts.bodyBold, fontSize: 32, lineHeight: 36 },
  count: { color: '#fff', fontFamily: fonts.bodySemiBold, fontSize: fontSizes.sm },
  footer: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
    alignSelf: 'center',
    paddingTop: spacing[3],
    gap: spacing[2],
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  caption: { flex: 1, gap: 2 },
  date: { color: '#fff', fontFamily: fonts.bodySemiBold, fontSize: fontSizes.sm },
  spotter: { color: 'rgba(255,255,255,0.75)', fontFamily: fonts.body, fontSize: fontSizes.xs },
  close: {
    minHeight: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { color: '#fff', fontFamily: fonts.bodyBold, fontSize: fontSizes.sm },
  report: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  // The same quiet weight as "This cat needs help" (spec §3).
  reportText: {
    color: 'rgba(255,255,255,0.75)',
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    textDecorationLine: 'underline',
  },
});
