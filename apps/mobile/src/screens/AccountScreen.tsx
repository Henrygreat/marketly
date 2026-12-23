import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getMobileConfig } from '@/config/env';
import { useAuth } from '@/context/AuthContext';
import { formatNaira, STATUS_LABELS } from '@/lib/format';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS, RADII } from '@/theme/tokens';
import type { ListingItem } from '@/types/marketly';
import { AuthScreen } from './AuthScreen';
import { ListingPhotoView } from '@/components/ListingPhotoView';

export function AccountScreen() {
  const navigation = useNavigation<any>();
  const { user, signOut, dataRevision, bumpDataRevision, refreshSession } = useAuth();
  const [myListings, setMyListings] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const cfg = getMobileConfig();

  const loadMine = useCallback(async () => {
    if (!user) {
      setMyListings([]);
      return;
    }
    setLoading(true);
    try {
      const items = await marketlyApi.searchListings({ mine: true, sort: 'newest' });
      setMyListings(items);
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      refreshSession();
      loadMine();
    }, [loadMine, refreshSession, dataRevision])
  );

  async function handleMarkSold(item: ListingItem) {
    setBusyId(item.id);
    try {
      await marketlyApi.updateListing(item.id, { status: 'sold' });
      bumpDataRevision();
      await loadMine();
      Alert.alert('Updated', `"${item.title}" is now marked as Sold across app and web.`);
    } catch (err) {
      Alert.alert('Could not update listing', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.container}
      data={myListings}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadMine} colors={[COLORS.brand]} />}
      ListHeaderComponent={
        <View style={styles.headerStack}>
          <View style={styles.profileCard}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>
                {user.fullName
                  .split(' ')
                  .map((s) => s[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()}
              </Text>
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.name}>{user.fullName}</Text>
              <Text style={styles.email}>{user.email}</Text>
              <Text style={styles.location}>
                {user.city}, {user.state}
              </Text>
              <View style={styles.badgeRow}>
                {user.phoneVerified && (
                  <View style={styles.badge}>
                    <Ionicons name="checkmark-circle" size={12} color={COLORS.brand} />
                    <Text style={styles.badgeText}>Phone Verified</Text>
                  </View>
                )}
                {user.verifiedSeller && (
                  <View style={styles.badge}>
                    <Ionicons name="shield-checkmark" size={12} color={COLORS.brand} />
                    <Text style={styles.badgeText}>Verified Seller</Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          <View style={styles.envCard}>
            <Text style={styles.envTitle}>
              Environment: {cfg.appEnv.toUpperCase()} • {cfg.androidPackageId}
            </Text>
            <Text style={styles.envSub} numberOfLines={1}>
              API: {cfg.apiBaseUrl}
            </Text>
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My Listings ({myListings.length})</Text>
            <Pressable
              onPress={() =>
                Alert.alert('Sign out', 'Remove your Marketly session from this device?', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Sign Out', style: 'destructive', onPress: () => signOut() },
                ])
              }
              style={styles.signOutBtn}
            >
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
          style={styles.myCard}
        >
          <ListingPhotoView url={item.photos?.[0]?.url} style={styles.thumb} />
          <View style={styles.myBody}>
            <View style={styles.myTopRow}>
              <Text style={styles.myPrice}>{formatNaira(item.priceNgn)}</Text>
              <Text style={[styles.statusTag, item.status === 'sold' && styles.soldTag]}>
                {STATUS_LABELS[item.status] || item.status}
              </Text>
            </View>
            <Text style={styles.myTitle} numberOfLines={2}>
              {item.title}
            </Text>
            <Text style={styles.myMeta}>
              {item.viewsCount} views • {item.savesCount} saves • {item.enquiriesCount} enquiries
            </Text>
            {item.status !== 'sold' && (
              <Pressable
                onPress={() => handleMarkSold(item)}
                disabled={busyId === item.id}
                style={styles.markSoldBtn}
              >
                {busyId === item.id ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.markSoldText}>Mark as Sold</Text>
                )}
              </Pressable>
            )}
          </View>
        </Pressable>
      )}
      ListEmptyComponent={
        loading ? null : (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>You have not posted any listings yet.</Text>
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 14, paddingBottom: 32 },
  headerStack: { gap: 10, marginBottom: 12 },
  profileCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 12,
    alignItems: 'center',
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brandLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 18, fontWeight: '800', color: COLORS.brand },
  profileInfo: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '800', color: COLORS.ink },
  email: { fontSize: 12, color: COLORS.inkMuted },
  location: { fontSize: 12, color: COLORS.inkSubtle },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.brandLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  badgeText: { fontSize: 11, fontWeight: '700', color: COLORS.brandDark },
  envCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.md,
    padding: 10,
  },
  envTitle: { fontSize: 11, fontWeight: '700', color: COLORS.inkMuted },
  envSub: { fontSize: 11, color: COLORS.inkSubtle, marginTop: 2 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  signOutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.md,
    backgroundColor: COLORS.dangerLight,
  },
  signOutText: { fontSize: 12, fontWeight: '700', color: COLORS.danger },
  myCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    marginBottom: 10,
    gap: 10,
  },
  thumb: { width: 84, height: 84, borderRadius: RADII.md },
  myBody: { flex: 1, gap: 4 },
  myTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  myPrice: { fontSize: 15, fontWeight: '800', color: COLORS.brand },
  statusTag: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    backgroundColor: COLORS.brandLight,
    color: COLORS.brandDark,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  soldTag: { backgroundColor: COLORS.dangerLight, color: COLORS.danger },
  myTitle: { fontSize: 14, fontWeight: '700', color: COLORS.ink },
  myMeta: { fontSize: 11, color: COLORS.inkSubtle },
  markSoldBtn: {
    marginTop: 4,
    alignSelf: 'flex-start',
    backgroundColor: COLORS.ink,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
  },
  markSoldText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  emptyBox: {
    padding: 24,
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADII.lg,
  },
  emptyText: { fontSize: 13, color: COLORS.inkMuted },
});
