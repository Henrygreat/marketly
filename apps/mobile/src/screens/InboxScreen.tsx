import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { ListingPhotoView } from '@/components/ListingPhotoView';
import { useAuth } from '@/context/AuthContext';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS, RADII } from '@/theme/tokens';
import type { ConversationDetail } from '@/types/marketly';
import { AuthScreen } from './AuthScreen';

export function InboxScreen() {
  const navigation = useNavigation<any>();
  const { user, dataRevision } = useAuth();
  const [conversations, setConversations] = useState<ConversationDetail[]>([]);
  const [loading, setLoading] = useState(false);

  const loadInbox = useCallback(async () => {
    if (!user) {
      setConversations([]);
      return;
    }
    setLoading(true);
    try {
      const list = await marketlyApi.listConversations();
      setConversations(list);
    } catch {
      // Handled smoothly on refresh
    } finally {
      setLoading(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      loadInbox();
    }, [loadInbox, dataRevision])
  );

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.content}
      data={conversations}
      keyExtractor={(c) => c.conversation.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadInbox} colors={[COLORS.brand]} />}
      renderItem={({ item }) => {
        const title = item.listing?.title || item.conversation.contextTitle || 'Conversation';
        const thumbUrl = item.listing?.photos?.[0]?.url;
        const otherParty = user.id === item.conversation.buyerId ? item.seller : item.buyer;
        const lastMessage = item.messages?.[item.messages.length - 1] ?? null;
        const latestOffer = item.offers?.[item.offers.length - 1] ?? null;

        return (
          <Pressable
            onPress={() =>
              navigation.navigate('ChatThread', { conversationId: item.conversation.id, title })
            }
            style={styles.row}
          >
            <ListingPhotoView url={thumbUrl} style={styles.thumb} fallbackLabel="Chat" />
            <View style={styles.body}>
              <View style={styles.topRow}>
                <Text style={styles.partyName} numberOfLines={1}>
                  {otherParty.businessName || otherParty.fullName}
                </Text>
                <Text style={styles.time}>
                  {formatRelativeTime(lastMessage?.createdAt || item.conversation.lastMessageAt)}
                </Text>
              </View>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.preview} numberOfLines={1}>
                {lastMessage?.body || 'No messages yet'}
              </Text>
              {latestOffer && (
                <Text style={styles.offerPill}>
                  Offer {formatNaira(latestOffer.amountNgn)} ({latestOffer.status})
                </Text>
              )}
            </View>
          </Pressable>
        );
      }}
      ListEmptyComponent={
        loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator color={COLORS.brand} />
          </View>
        ) : (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>No messages yet</Text>
            <Text style={styles.emptySub}>
              Enquiries and offers you send or receive will appear here.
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
  row: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 10,
    gap: 12,
    alignItems: 'center',
  },
  thumb: { width: 58, height: 58, borderRadius: RADII.md },
  body: { flex: 1, gap: 3 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  partyName: { fontSize: 14, fontWeight: '800', color: COLORS.ink, flex: 1 },
  time: { fontSize: 11, color: COLORS.inkSubtle },
  title: { fontSize: 12, fontWeight: '700', color: COLORS.brandDark },
  preview: { fontSize: 12, color: COLORS.inkMuted },
  offerPill: {
    alignSelf: 'flex-start',
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
    backgroundColor: COLORS.accentLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.sm,
  },
  emptyBox: { padding: 36, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  emptySub: { fontSize: 13, color: COLORS.inkMuted, textAlign: 'center' },
});
