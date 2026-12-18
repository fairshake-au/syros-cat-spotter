import React from 'react';
import { Linking, Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from '@/components/purropolis/Button';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { fonts, fontSizes, spacing } from '@/constants/theme';

/**
 * SYC-871: the line under "Use where I am now" when it found nothing
 * (`notFound`) or location is off (`off`, with Open Settings on a phone).
 * Drawn the same on the map and in the "Did you see the cat here?" sheet.
 */
export function LocationProblemNotice({
  problem,
  testID,
  style,
}: {
  problem: 'off' | 'notFound';
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  return (
    <View style={[styles.notice, { backgroundColor: colors.card }, style]} role="status" accessibilityLiveRegion="polite" testID={testID}>
      <Text style={[styles.noticeText, { color: colors.cardForeground }]}>
        {t(problem === 'notFound' ? 'mapLocNotFound' : Platform.OS === 'web' ? 'mapLocOffWeb' : 'locOffNative')}
      </Text>
      {problem === 'off' && Platform.OS !== 'web' && (
        // Nothing better to offer if the phone can't open them: the map still works.
        <Button variant="secondary" size="sm" onPress={() => Linking.openSettings().catch(() => {})}>
          {t('openSettings')}
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { gap: spacing[2], padding: spacing[3], borderRadius: 12, alignItems: 'flex-start' },
  noticeText: { fontSize: fontSizes.sm, fontFamily: fonts.body, lineHeight: 20 },
});
