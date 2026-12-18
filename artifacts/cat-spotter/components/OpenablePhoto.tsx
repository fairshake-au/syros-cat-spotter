import React, { useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { photoSource } from '@/lib/urls';
import { PhotoViewer, type ViewerPhoto } from '@/components/PhotoViewer';
import { SightingPhoto } from '@/components/SightingPhoto';
import { radii } from '@/constants/theme';

/**
 * A photo with the expand mark (SYC-870): the whole photo is the touch target
 * and opens the full-screen view at this photo, stepping through `photos`
 * when there are several. `style` is the frame (its size and border); the
 * photo fills it. With no photo to show nothing is drawn, so there is never an
 * empty frame. A photo from the server opens only once it has loaded, so
 * nothing here changes what works offline.
 */
export function OpenablePhoto({
  photos,
  index = 0,
  label,
  markInset = 6,
  style,
  testID,
}: {
  photos: ViewerPhoto[];
  /** Which of `photos` this frame shows. */
  index?: number;
  /** What a screen reader says, when the words on the screen name it better than the photo's own label. */
  label?: string;
  /** How far the expand mark sits in from the corner; a round photo wants more. */
  markInset?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const photo = photos[index];
  if (!photo || (photo.url === undefined && !photo.uri && !photo.base64)) return null;
  const canOpen = photo.url === undefined || loaded;
  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? photo.label}, ${t('photoOpenFullScreen')}`}
        disabled={!canOpen}
        onPress={() => setOpen(true)}
        style={[styles.frame, { borderColor: colors.border, backgroundColor: colors.muted }, style]}
      >
        {photo.url !== undefined ? (
          <Image
            source={photoSource(photo.url)}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            onLoad={() => setLoaded(true)}
          />
        ) : (
          <SightingPhoto
            uri={photo.uri}
            base64={photo.base64}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
        )}
        <View pointerEvents="none" style={[styles.mark, { right: markInset, bottom: markInset }]}>
          <Feather name="maximize-2" size={14} color="#fff" />
        </View>
      </Pressable>
      {open ? <PhotoViewer photos={photos} initialIndex={index} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderWidth: 1, borderRadius: radii.md },
  mark: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15,23,42,0.7)',
  },
});
