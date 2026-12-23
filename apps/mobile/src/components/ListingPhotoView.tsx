import React, { useState } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SvgUri } from 'react-native-svg';
import { resolveMediaUrl } from '@/config/env';
import { COLORS } from '@/theme/tokens';

interface ListingPhotoViewProps {
  url: string | null | undefined;
  style?: StyleProp<ViewStyle>;
  fallbackLabel?: string;
}

export function ListingPhotoView({ url, style, fallbackLabel = 'Marketly' }: ListingPhotoViewProps) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveMediaUrl(url);

  if (!resolved || failed) {
    return (
      <View style={[styles.fallback, style]}>
        <Ionicons name="image-outline" size={26} color={COLORS.inkSubtle} />
        <Text style={styles.fallbackText} numberOfLines={1}>
          {fallbackLabel}
        </Text>
      </View>
    );
  }

  if (resolved.toLowerCase().endsWith('.svg')) {
    return (
      <View style={[styles.svgWrap, style]}>
        <SvgUri width="100%" height="100%" uri={resolved} onError={() => setFailed(true)} />
      </View>
    );
  }

  return (
    <Image
      source={{ uri: resolved }}
      style={[styles.image, style as never]}
      resizeMode="cover"
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  image: {
    backgroundColor: COLORS.surfaceMuted,
  },
  svgWrap: {
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  fallbackText: {
    fontSize: 11,
    color: COLORS.inkSubtle,
    fontWeight: '600',
  },
});
