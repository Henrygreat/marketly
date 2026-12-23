import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { ListingCard } from '@/components/ListingCard';
import { useAuth } from '@/context/AuthContext';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS, RADII } from '@/theme/tokens';
import type { ListingItem } from '@/types/marketly';

export function BrowseScreen() {
  const navigation = useNavigation<any>();
  const { user, bootstrap, dataRevision, bumpDataRevision } = useAuth();
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');
  const [listings, setListings] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadListings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await marketlyApi.searchListings({
        q: query,
        category: selectedCategory,
        state: selectedState,
        sort,
      });
      setListings(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load listings.');
    } finally {
      setLoading(false);
    }
  }, [query, selectedCategory, selectedState, sort]);

  useFocusEffect(
    useCallback(() => {
      loadListings();
    }, [loadListings, dataRevision])
  );

  async function handleToggleSave(listing: ListingItem) {
    if (!user) {
      navigation.navigate('Account');
      return;
    }
    try {
      const res = await marketlyApi.toggleSaveListing(listing.id);
      setListings((prev) =>
        prev.map((item) =>
          item.id === listing.id
            ? { ...item, isSaved: res.saved, savesCount: res.savesCount }
            : item
        )
      );
      bumpDataRevision();
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Could not update saved state.');
    }
  }

  const categories = bootstrap?.categories ?? [];
  const locations = bootstrap?.locations ?? [];

  return (
    <View style={styles.screen}>
      {bootstrap?.upgradeRequired && (
        <View style={styles.upgradeBanner}>
          <Text style={styles.upgradeText}>
            A newer Marketly Android update ({bootstrap.recommendedMobileVersion}) is recommended.
          </Text>
        </View>
      )}

      <FlatList
        data={listings}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={loadListings} colors={[COLORS.brand]} />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={COLORS.inkSubtle} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={loadListings}
                placeholder="Search phones, cars, apartments in Nigeria..."
                returnKeyType="search"
                style={styles.searchInput}
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')}>
                  <Ionicons name="close-circle" size={18} color={COLORS.inkSubtle} />
                </Pressable>
              )}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
              <Pressable
                onPress={() => setSelectedCategory('')}
                style={[styles.chip, !selectedCategory && styles.chipActive]}
              >
                <Text style={[styles.chipText, !selectedCategory && styles.chipTextActive]}>
                  All Categories
                </Text>
              </Pressable>
              {categories.map((cat) => (
                <Pressable
                  key={cat.slug}
                  onPress={() => setSelectedCategory(cat.slug)}
                  style={[styles.chip, selectedCategory === cat.slug && styles.chipActive]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      selectedCategory === cat.slug && styles.chipTextActive,
                    ]}
                  >
                    {cat.shortLabel}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
              <Pressable
                onPress={() => setSelectedState('')}
                style={[styles.stateChip, !selectedState && styles.stateChipActive]}
              >
                <Text style={[styles.stateText, !selectedState && styles.stateTextActive]}>
                  All Nigeria
                </Text>
              </Pressable>
              {locations.slice(0, 12).map((loc) => (
                <Pressable
                  key={loc.state}
                  onPress={() => setSelectedState(loc.state)}
                  style={[styles.stateChip, selectedState === loc.state && styles.stateChipActive]}
                >
                  <Text
                    style={[
                      styles.stateText,
                      selectedState === loc.state && styles.stateTextActive,
                    ]}
                  >
                    {loc.state}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.sortBar}>
              <Text style={styles.resultCount}>
                {listings.length} active {listings.length === 1 ? 'listing' : 'listings'}
              </Text>
              <View style={styles.sortPills}>
                {(
                  [
                    ['newest', 'Newest'],
                    ['price_asc', 'Lowest ₦'],
                    ['price_desc', 'Highest ₦'],
                  ] as const
                ).map(([val, label]) => (
                  <Pressable
                    key={val}
                    onPress={() => setSort(val)}
                    style={[styles.sortPill, sort === val && styles.sortPillActive]}
                  >
                    <Text style={[styles.sortText, sort === val && styles.sortTextActive]}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <ListingCard
            listing={item}
            onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
            onToggleSave={() => handleToggleSave(item)}
          />
        )}
        ListEmptyComponent={
          loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={COLORS.brand} />
            </View>
          ) : (
            <View style={styles.centerBox}>
              <Text style={styles.emptyTitle}>No matching listings found</Text>
              <Text style={styles.emptySub}>Try another keyword or clear your filters.</Text>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  upgradeBanner: {
    backgroundColor: COLORS.accentLight,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  upgradeText: { fontSize: 12, fontWeight: '700', color: '#92400E' },
  listContent: { padding: 14, paddingBottom: 30 },
  headerBlock: { gap: 10, marginBottom: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: COLORS.ink, paddingVertical: 2 },
  chipRow: { flexGrow: 0 },
  chip: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
  },
  chipActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.inkMuted },
  chipTextActive: { color: '#FFFFFF' },
  stateChip: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginRight: 6,
  },
  stateChipActive: { backgroundColor: COLORS.ink },
  stateText: { fontSize: 11, fontWeight: '600', color: COLORS.inkMuted },
  stateTextActive: { color: '#FFFFFF' },
  sortBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  resultCount: { fontSize: 12, fontWeight: '700', color: COLORS.inkMuted },
  sortPills: { flexDirection: 'row', gap: 6 },
  sortPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceMuted,
  },
  sortPillActive: { backgroundColor: COLORS.brandLight },
  sortText: { fontSize: 11, fontWeight: '600', color: COLORS.inkMuted },
  sortTextActive: { color: COLORS.brandDark, fontWeight: '700' },
  errorBox: {
    padding: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.dangerLight,
  },
  errorText: { fontSize: 12, fontWeight: '700', color: COLORS.danger },
  centerBox: { padding: 36, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: COLORS.ink },
  emptySub: { fontSize: 13, color: COLORS.inkMuted },
});
