import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CONDITION_LABELS, formatNaira, formatRelativeTime, STATUS_LABELS } from '@/lib/format';
import { COLORS, RADII } from '@/theme/tokens';
import type { ListingItem } from '@/types/marketly';
import { ListingPhotoView } from './ListingPhotoView';

interface ListingCardProps {
  listing: ListingItem;
  onPress: () => void;
  onToggleSave?: () => void;
}

export function ListingCard({ listing, onPress, onToggleSave }: ListingCardProps) {
  const primaryPhoto = listing.photos?.[0]?.url ?? null;
  const isVerified = Boolean(
    listing.seller?.verifiedSeller || listing.seller?.externalVerified || listing.seller?.idVerified
  );

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.mediaBox}>
        <ListingPhotoView url={primaryPhoto} style={styles.photo} fallbackLabel={listing.category} />
        {listing.isPromoted && listing.status === 'active' && (
          <View style={styles.sponsoredPill}>
            <Text style={styles.sponsoredText}>SPONSORED</Text>
          </View>
        )}
        {listing.status !== 'active' && (
          <View
            style={[
              styles.statusPill,
              listing.status === 'sold' ? styles.statusSold : styles.statusOther,
            ]}
          >
            <Text style={styles.statusText}>{STATUS_LABELS[listing.status] || listing.status}</Text>
          </View>
        )}
        {onToggleSave && (
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onToggleSave();
            }}
            hitSlop={10}
            style={styles.saveBtn}
            accessibilityLabel={listing.isSaved ? 'Remove from saved' : 'Save listing'}
          >
            <Ionicons
              name={listing.isSaved ? 'heart' : 'heart-outline'}
              size={18}
              color={listing.isSaved ? COLORS.danger : COLORS.ink}
            />
          </Pressable>
        )}
      </View>

      <View style={styles.body}>
        <View style={styles.priceRow}>
          <Text style={styles.price}>{formatNaira(listing.priceNgn)}</Text>
          {listing.isNegotiable && <Text style={styles.negotiable}>Negotiable</Text>}
        </View>
        {listing.previousPriceNgn && listing.previousPriceNgn > listing.priceNgn && (
          <Text style={styles.previousPrice}>Was {formatNaira(listing.previousPriceNgn)}</Text>
        )}
        <Text style={styles.title} numberOfLines={2}>
          {listing.title}
        </Text>
        <View style={styles.metaRow}>
          <Text style={styles.location} numberOfLines={1}>
            {listing.city}, {listing.state}
          </Text>
          <Text style={styles.dot}>•</Text>
          <Text style={styles.time}>{formatRelativeTime(listing.renewedAt)}</Text>
        </View>
        <View style={styles.footerRow}>
          {listing.condition !== 'not_applicable' && (
            <Text style={styles.condition}>{CONDITION_LABELS[listing.condition]}</Text>
          )}
          {isVerified && (
            <View style={styles.verifiedBadge}>
              <Ionicons name="shield-checkmark" size={12} color={COLORS.brand} />
              <Text style={styles.verifiedText}>Verified</Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    marginBottom: 12,
  },
  cardPressed: {
    opacity: 0.92,
  },
  mediaBox: {
    position: 'relative',
    width: '100%',
    height: 190,
    backgroundColor: COLORS.surfaceMuted,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  sponsoredPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: COLORS.accentLight,
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sponsoredText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#92400E',
  },
  statusPill: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusSold: {
    backgroundColor: COLORS.danger,
  },
  statusOther: {
    backgroundColor: COLORS.ink,
  },
  statusText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  saveBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 12,
    gap: 4,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  price: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.brand,
  },
  negotiable: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.brandDark,
    backgroundColor: COLORS.brandLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  previousPrice: {
    fontSize: 12,
    color: COLORS.inkSubtle,
    textDecorationLine: 'line-through',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    lineHeight: 20,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  location: {
    fontSize: 12,
    color: COLORS.inkMuted,
    flexShrink: 1,
  },
  dot: {
    fontSize: 12,
    color: COLORS.inkSubtle,
  },
  time: {
    fontSize: 12,
    color: COLORS.inkSubtle,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  condition: {
    fontSize: 11,
    color: COLORS.inkSubtle,
    fontWeight: '600',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.brandLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  verifiedText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.brandDark,
  },
});
