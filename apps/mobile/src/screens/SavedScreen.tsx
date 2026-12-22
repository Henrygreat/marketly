import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { ListingCard } from '@/components/ListingCard';
import { useAuth } from '@/context/AuthContext';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS } from '@/theme/tokens';
import type { ListingItem } from '@/types/marketly';
import { AuthScreen } from './AuthScreen';

export function SavedScreen() {
  const navigation = useNavigation<any>();
  const { user, dataRevision, bumpDataRevision } = useAuth();
  const [items, setItems] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadSaved = useCallback(async () => {
    if (!user) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const data = await marketlyApi.getSaved();
      setItems(data.savedListings ?? []);
    } catch {
      // Gracefully handled on screen focus
    } finally {
      setLoading(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      loadSaved();
    }, [loadSaved, dataRevision])
  );

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadSaved} colors={[COLORS.brand]} />}
      renderItem={({ item }) => (
        <ListingCard
          listing={item}
          onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
          onToggleSave={async () => {
            await marketlyApi.toggleSaveListing(item.id);
            bumpDataRevision();
            await loadSaved();
          }}
        />
      )}
      ListEmptyComponent={
        loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator color={COLORS.brand} />
          </View>
        ) : (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>No saved items yet</Text>
            <Text style={styles.emptySub}>
              Tap the heart icon on any listing to save it across your Android phone and web account.
            </Text>
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 14, paddingBottom: 30 },
  emptyBox: { padding: 36, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  emptySub: { fontSize: 13, color: COLORS.inkMuted, textAlign: 'center' },
});
