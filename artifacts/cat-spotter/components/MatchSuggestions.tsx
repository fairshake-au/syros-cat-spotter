import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { MatchCandidate } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { Badge, Button, Card, Tag } from '@/components/purropolis';
import { OpenablePhoto } from '@/components/OpenablePhoto';
import type { ViewerPhoto } from '@/components/PhotoViewer';
import { catDisplayName } from '@/lib/catDisplayName';
import { fonts, fontSizes, radii } from '@/constants/theme';

/** The most suggestions the match screen ever shows. */
export const MAX_SUGGESTIONS = 3;

function confidenceTone(confidence: number): 'success' | 'warning' | 'neutral' {
  if (confidence >= 0.75) return 'success';
  if (confidence >= 0.4) return 'warning';
  return 'neutral';
}

/**
 * The match screen's suggestions (SYC-870, spec D2): each shows your photo and
 * that cat's photo side by side, the same size, each with the expand mark. The
 * name, the match, the reason and the button stay. Your photo steps through
 * all of this spot's photos; a cat's photo opens on its own. Without a stored
 * photo of yours there is no frame for it.
 */
export function MatchSuggestions({
  yourPhotos,
  candidates,
  busy,
  onPick,
}: {
  yourPhotos: ViewerPhoto[];
  candidates: readonly MatchCandidate[];
  busy: boolean;
  onPick: (catId: number) => void;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  return (
    <>
      {candidates.slice(0, MAX_SUGGESTIONS).map((c, index) => {
        const pct = Math.round(c.confidence * 100);
        const tone = confidenceTone(c.confidence);
        const name = catDisplayName(c, t);
        const theirs: ViewerPhoto[] = c.photoUrl
          ? [{ key: `cat-${c.catId}`, label: name, url: c.photoUrl }]
          : [];
        return (
          <View key={c.catId} testID={`match-suggestion-${c.catId}`}>
            <Card padding={12} style={styles.candidate}>
              <View style={styles.pair}>
                {yourPhotos.length > 0 ? (
                  <View style={styles.side}>
                    <Text
                      numberOfLines={1}
                      style={[styles.photoLabel, { color: colors.mutedForeground }]}
                    >
                      {t('yourPhoto')}
                    </Text>
                    <OpenablePhoto
                      photos={yourPhotos}
                      label={t('yourPhotoNextTo').replace('{name}', () => name)}
                      style={styles.photo}
                      testID="match-photo-yours"
                    />
                  </View>
                ) : null}
                {theirs.length > 0 ? (
                  <View style={styles.side}>
                    <Text
                      numberOfLines={1}
                      style={[styles.photoLabel, { color: colors.mutedForeground }]}
                    >
                      {name}
                    </Text>
                    <OpenablePhoto photos={theirs} style={styles.photo} testID="match-photo-cat" />
                  </View>
                ) : null}
              </View>
              <View style={styles.nameRow}>
                <Text
                  testID="match-name"
                  style={[styles.name, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {name}
                </Text>
                {/* The catalog code is deliberately absent here: when you're
                  picking between look-alikes the name and the match score
                  are the decision, and SYR-#### is just noise. It still
                  appears on the cat profile and on the celebrate screen. */}
                {tone === 'neutral' ? (
                  <Tag tone="neutral">
                    {pct}% {t('matchPill')}
                  </Tag>
                ) : (
                  <Badge tone={tone}>
                    {pct}% {t('matchPill')}
                  </Badge>
                )}
              </View>
              <Text style={[styles.reasoning, { color: colors.mutedForeground }]} numberOfLines={2}>
                {c.reasoning}
              </Text>
              <Button
                variant={index === 0 ? 'accent' : 'secondary'}
                size="md"
                block
                disabled={busy}
                onPress={() => onPick(c.catId)}
                // SYC-509: every card's button reads "That's the one", so the
                // label says which cat and how close the match is.
                accessibilityLabel={`${t('thatsTheOne')}: ${name}, ${pct}% ${t('matchPill')}`}
              >
                {busy ? (
                  <ActivityIndicator
                    size="small"
                    color={index === 0 ? colors.primaryForeground : colors.foreground}
                  />
                ) : (
                  t('thatsTheOne')
                )}
              </Button>
            </Card>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  candidate: { gap: 10 },
  pair: { flexDirection: 'row', gap: 12 },
  side: { flex: 1, gap: 6 },
  photoLabel: { fontSize: fontSizes['2xs'], fontFamily: fonts.bodySemiBold },
  // The same frame for both photos, so the two cats compare at one size.
  photo: { width: '100%', aspectRatio: 1, borderRadius: radii.md },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: fontSizes.md, fontFamily: fonts.displayBold, flexShrink: 1 },
  reasoning: { fontSize: fontSizes['2xs'], fontFamily: fonts.body },
});
