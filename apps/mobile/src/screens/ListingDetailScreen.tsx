import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { ListingPhotoView } from '@/components/ListingPhotoView';
import { useAuth } from '@/context/AuthContext';
import { CONDITION_LABELS, formatNaira, formatRelativeTime, STATUS_LABELS } from '@/lib/format';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS, RADII } from '@/theme/tokens';
import type { ListingItem } from '@/types/marketly';

export function ListingDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { user, dataRevision, bumpDataRevision } = useAuth();
  const listingId: string = route.params?.listingId;

  const [listing, setListing] = useState<ListingItem | null>(null);
  const [related, setRelated] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offerAmount, setOfferAmount] = useState('');
  const [quickMessage, setQuickMessage] = useState('');
  const [editPriceInput, setEditPriceInput] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDetail = useCallback(
    async (trackView = false) => {
      if (!listingId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await marketlyApi.getListing(listingId, trackView);
        setListing(res.listing);
        setRelated(res.related ?? []);
        setEditPriceInput(String(res.listing.priceNgn));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load listing.');
      } finally {
        setLoading(false);
      }
    },
    [listingId]
  );

  useFocusEffect(
    useCallback(() => {
      loadDetail(true);
    }, [loadDetail, dataRevision])
  );

  const isOwner = Boolean(user && listing && user.id === listing.sellerId);

  async function handleSaveToggle() {
    if (!listing) return;
    if (!user) {
      navigation.navigate('MainTabs', { screen: 'Account' });
      return;
    }
    try {
      const res = await marketlyApi.toggleSaveListing(listing.id);
      setListing({ ...listing, isSaved: res.saved, savesCount: res.savesCount });
      bumpDataRevision();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update saved listing.');
    }
  }

  async function handleMessageOrOffer(withOffer: boolean) {
    if (!listing) return;
    if (!user) {
      navigation.navigate('MainTabs', { screen: 'Account' });
      return;
    }
    const parsedOffer = withOffer ? Number(offerAmount.replace(/,/g, '').trim()) : undefined;
    if (withOffer && (!parsedOffer || !Number.isFinite(parsedOffer) || parsedOffer <= 0)) {
      Alert.alert('Valid offer required', 'Enter your offer amount in Naira.');
      return;
    }
    setBusy(true);
    try {
      const detail = await marketlyApi.startConversation({
        listingId: listing.id,
        initialMessage:
          quickMessage.trim() ||
          (withOffer ? undefined : `Hello, is "${listing.title}" still available?`),
        offerAmountNgn: parsedOffer,
      });
      bumpDataRevision();
      navigation.navigate('ChatThread', {
        conversationId: detail.conversation.id,
        title: listing.title,
      });
    } catch (err) {
      Alert.alert('Could not start chat', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(nextStatus: 'sold' | 'reserved' | 'active') {
    if (!listing) return;
    setBusy(true);
    try {
      const updated = await marketlyApi.updateListing(listing.id, { status: nextStatus });
      setListing(updated);
      bumpDataRevision();
      Alert.alert('Listing Updated', `Status changed to ${STATUS_LABELS[updated.status]}.`);
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePriceUpdate() {
    if (!listing) return;
    const nextPrice = Number(editPriceInput.replace(/,/g, '').trim());
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      Alert.alert('Invalid price', 'Enter a valid Naira price.');
      return;
    }
    setBusy(true);
    try {
      const updated = await marketlyApi.updateListing(listing.id, { priceNgn: nextPrice });
      setListing(updated);
      bumpDataRevision();
      Alert.alert('Price Updated', `New price ${formatNaira(updated.priceNgn)} saved.`);
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Could not update price.');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !listing) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.brand} />
      </View>
    );
  }

  if (error || !listing) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error || 'Listing not found.'}</Text>
        <Pressable onPress={() => loadDetail(false)} style={styles.retryBtn}>
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  const photos = listing.photos?.length ? listing.photos : [];
  const joinedYear = new Date(listing.seller.createdAt).getFullYear();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => loadDetail(false)} colors={[COLORS.brand]} />
      }
    >
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={styles.gallery}>
        {(photos.length ? photos : [{ id: 'empty', url: '', order: 0 }]).map((photo) => (
          <View key={photo.id} style={styles.slide}>
            <ListingPhotoView url={photo.url} style={styles.slideImg} fallbackLabel={listing.category} />
          </View>
        ))}
      </ScrollView>

      <View style={styles.card}>
        <View style={styles.topRow}>
          <View style={styles.badges}>
            {listing.isPromoted && (
              <View style={styles.sponsoredBadge}>
                <Text style={styles.sponsoredText}>SPONSORED</Text>
              </View>
            )}
            <View
              style={[
                styles.statusBadge,
                listing.status === 'sold' ? styles.soldBadge : styles.activeBadge,
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  listing.status === 'sold' && { color: COLORS.danger },
                ]}
              >
                {STATUS_LABELS[listing.status] || listing.status}
              </Text>
            </View>
          </View>
          <Pressable onPress={handleSaveToggle} style={styles.savePill}>
            <Ionicons
              name={listing.isSaved ? 'heart' : 'heart-outline'}
              size={18}
              color={listing.isSaved ? COLORS.danger : COLORS.ink}
            />
            <Text style={styles.saveCount}>{listing.savesCount}</Text>
          </Pressable>
        </View>

        <Text style={styles.price}>{formatNaira(listing.priceNgn)}</Text>
        {listing.previousPriceNgn && listing.previousPriceNgn > listing.priceNgn && (
          <Text style={styles.prevPrice}>Was {formatNaira(listing.previousPriceNgn)}</Text>
        )}
        <Text style={styles.title}>{listing.title}</Text>

        <View style={styles.locationRow}>
          <Ionicons name="location-outline" size={16} color={COLORS.accent} />
          <Text style={styles.locationText}>
            {listing.area}, {listing.city}, {listing.state}
          </Text>
        </View>
        <Text style={styles.privacyHint}>
          Approximate area shown. Ask seller privately in chat before meeting.
        </Text>

        <View style={styles.specsRow}>
          {listing.condition !== 'not_applicable' && (
            <View style={styles.specBox}>
              <Text style={styles.specLabel}>Condition</Text>
              <Text style={styles.specVal}>{CONDITION_LABELS[listing.condition]}</Text>
            </View>
          )}
          <View style={styles.specBox}>
            <Text style={styles.specLabel}>Posted</Text>
            <Text style={styles.specVal}>{formatRelativeTime(listing.renewedAt)}</Text>
          </View>
          <View style={styles.specBox}>
            <Text style={styles.specLabel}>Negotiable</Text>
            <Text style={styles.specVal}>{listing.isNegotiable ? 'Yes' : 'Firm'}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Description</Text>
        <Text style={styles.description}>{listing.description}</Text>

        {Object.keys(listing.attributes || {}).length > 0 && (
          <View style={styles.attrsGrid}>
            {Object.entries(listing.attributes).map(([k, v]) =>
              v != null && v !== '' ? (
                <View key={k} style={styles.attrPill}>
                  <Text style={styles.attrKey}>{k.replace(/_/g, ' ')}: </Text>
                  <Text style={styles.attrVal}>{String(v)}</Text>
                </View>
              ) : null
            )}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Seller</Text>
        <Text style={styles.sellerName}>
          {listing.seller.businessName || listing.seller.fullName}
        </Text>
        <Text style={styles.sellerMeta}>
          Joined {joinedYear} • {listing.seller.city}, {listing.seller.state}
        </Text>
        <View style={styles.verBadges}>
          {listing.seller.phoneVerified && (
            <Text style={styles.verPill}>Phone Verified</Text>
          )}
          {listing.seller.emailVerified && (
            <Text style={styles.verPill}>Email Verified</Text>
          )}
          {(listing.seller.verifiedSeller || listing.seller.externalVerified) && (
            <Text style={styles.verPillStrong}>Verified Seller</Text>
          )}
        </View>
      </View>

      {isOwner ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Manage Your Listing</Text>
          <Text style={styles.label}>Update Price (₦)</Text>
          <View style={styles.inlineRow}>
            <TextInput
              value={editPriceInput}
              onChangeText={setEditPriceInput}
              keyboardType="numeric"
              style={[styles.input, { flex: 1 }]}
            />
            <Pressable
              onPress={handlePriceUpdate}
              disabled={busy}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Save Price</Text>
            </Pressable>
          </View>

          <View style={styles.actionRow}>
            {listing.status !== 'sold' ? (
              <Pressable
                onPress={() => handleStatusChange('sold')}
                disabled={busy}
                style={[styles.primaryBtn, { flex: 1, backgroundColor: COLORS.danger }]}
              >
                <Text style={styles.primaryBtnText}>Mark as Sold</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => handleStatusChange('active')}
                disabled={busy}
                style={[styles.primaryBtn, { flex: 1 }]}
              >
                <Text style={styles.primaryBtnText}>Re-activate Listing</Text>
              </Pressable>
            )}
            {listing.status === 'active' && (
              <Pressable
                onPress={() => handleStatusChange('reserved')}
                disabled={busy}
                style={[styles.secondaryBtn, { flex: 1, alignItems: 'center' }]}
              >
                <Text style={styles.secondaryBtnText}>Mark Reserved</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Contact & Negotiate</Text>
          <TextInput
            value={quickMessage}
            onChangeText={setQuickMessage}
            placeholder="Write a message to seller (optional)..."
            style={styles.input}
          />
          <Pressable
            onPress={() => handleMessageOrOffer(false)}
            disabled={busy || listing.status === 'sold'}
            style={[styles.primaryBtn, listing.status === 'sold' && styles.disabledBtn]}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={18} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>
              {listing.status === 'sold' ? 'Item Sold' : 'Message Seller'}
            </Text>
          </Pressable>

          {listing.status !== 'sold' && listing.isNegotiable && (
            <View style={styles.inlineRow}>
              <TextInput
                value={offerAmount}
                onChangeText={setOfferAmount}
                placeholder="Offer ₦..."
                keyboardType="numeric"
                style={[styles.input, { flex: 1 }]}
              />
              <Pressable
                onPress={() => handleMessageOrOffer(true)}
                disabled={busy}
                style={styles.offerBtn}
              >
                <Text style={styles.offerBtnText}>Make Offer</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}

      {related.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Related Listings</Text>
          {related.map((rel) => (
            <Pressable
              key={rel.id}
              onPress={() => navigation.push('ListingDetail', { listingId: rel.id })}
              style={styles.relatedRow}
            >
              <ListingPhotoView url={rel.photos?.[0]?.url} style={styles.relImg} />
              <View style={{ flex: 1 }}>
                <Text style={styles.relTitle} numberOfLines={1}>
                  {rel.title}
                </Text>
                <Text style={styles.relPrice}>{formatNaira(rel.priceNgn)}</Text>
                <Text style={styles.relLoc}>
                  {rel.city}, {rel.state}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  content: { paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12 },
  errorText: { fontSize: 14, color: COLORS.danger, fontWeight: '600' },
  retryBtn: { backgroundColor: COLORS.brand, paddingHorizontal: 18, paddingVertical: 10, borderRadius: RADII.md },
  retryText: { color: '#FFFFFF', fontWeight: '700' },
  gallery: { height: 270, backgroundColor: COLORS.surfaceMuted },
  slide: { width: 380, height: 270 },
  slideImg: { width: '100%', height: '100%' },
  card: {
    backgroundColor: COLORS.card,
    marginHorizontal: 12,
    marginTop: 12,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 8,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badges: { flexDirection: 'row', gap: 6 },
  sponsoredBadge: {
    backgroundColor: COLORS.accentLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  sponsoredText: { fontSize: 10, fontWeight: '800', color: '#92400E' },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: RADII.pill },
  activeBadge: { backgroundColor: COLORS.brandLight },
  soldBadge: { backgroundColor: COLORS.dangerLight },
  statusText: { fontSize: 11, fontWeight: '800', color: COLORS.brandDark, textTransform: 'uppercase' },
  savePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
  },
  saveCount: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  price: { fontSize: 24, fontWeight: '800', color: COLORS.brand },
  prevPrice: { fontSize: 13, color: COLORS.inkSubtle, textDecorationLine: 'line-through' },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.ink, lineHeight: 24 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  locationText: { fontSize: 13, fontWeight: '700', color: COLORS.ink },
  privacyHint: { fontSize: 11, color: COLORS.inkSubtle },
  specsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  specBox: { flex: 1, backgroundColor: COLORS.bg, borderRadius: RADII.md, padding: 8 },
  specLabel: { fontSize: 10, color: COLORS.inkSubtle, fontWeight: '600' },
  specVal: { fontSize: 12, color: COLORS.ink, fontWeight: '700', marginTop: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.ink, marginTop: 4 },
  description: { fontSize: 14, color: COLORS.inkMuted, lineHeight: 20 },
  attrsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  attrPill: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.sm,
  },
  attrKey: { fontSize: 11, color: COLORS.inkMuted, textTransform: 'capitalize' },
  attrVal: { fontSize: 11, fontWeight: '700', color: COLORS.ink },
  sellerName: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  sellerMeta: { fontSize: 12, color: COLORS.inkMuted },
  verBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  verPill: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  verPillStrong: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.brandDark,
    backgroundColor: COLORS.brandLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.inkMuted },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
    backgroundColor: '#FFFFFF',
  },
  inlineRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  primaryBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: COLORS.brand,
    borderRadius: RADII.md,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  disabledBtn: { backgroundColor: COLORS.inkSubtle },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.ink },
  offerBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  offerBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  relatedRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  relImg: { width: 54, height: 54, borderRadius: RADII.sm },
  relTitle: { fontSize: 13, fontWeight: '700', color: COLORS.ink },
  relPrice: { fontSize: 13, fontWeight: '800', color: COLORS.brand },
  relLoc: { fontSize: 11, color: COLORS.inkSubtle },
});
