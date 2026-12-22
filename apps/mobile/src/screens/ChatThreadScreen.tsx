import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { marketlyApi } from '@/lib/mobileClient';
import { COLORS, RADII } from '@/theme/tokens';
import type { ConversationDetail } from '@/types/marketly';

export function ChatThreadScreen() {
  const route = useRoute<any>();
  const { user, bumpDataRevision } = useAuth();
  const conversationId: string = route.params?.conversationId;

  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [messageText, setMessageText] = useState('');
  const [offerText, setOfferText] = useState('');
  const [busy, setBusy] = useState(false);

  const loadThread = useCallback(async () => {
    if (!conversationId) return;
    try {
      const d = await marketlyApi.getConversation(conversationId);
      setDetail(d);
    } catch {
      // Handled below
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useFocusEffect(
    useCallback(() => {
      loadThread();
      const timer = setInterval(loadThread, 8000);
      return () => clearInterval(timer);
    }, [loadThread])
  );

  async function handleSend() {
    if (!messageText.trim() || busy) return;
    setBusy(true);
    try {
      const updated = await marketlyApi.sendMessage(conversationId, messageText.trim(), 'text');
      setDetail(updated);
      setMessageText('');
      bumpDataRevision();
    } catch (err) {
      Alert.alert('Message failed', err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOfferAction(
    offerId: string,
    action: 'accept' | 'decline' | 'counter' | 'withdraw'
  ) {
    setBusy(true);
    try {
      let counterAmount: number | undefined;
      if (action === 'counter') {
        counterAmount = Number(offerText.replace(/,/g, '').trim());
        if (!Number.isFinite(counterAmount) || counterAmount <= 0) {
          Alert.alert('Counter amount needed', 'Enter your counter price in the Offer field first.');
          setBusy(false);
          return;
        }
      }
      const updated = await marketlyApi.respondOffer(offerId, action, counterAmount);
      setDetail(updated);
      setOfferText('');
      bumpDataRevision();
    } catch (err) {
      Alert.alert('Offer action failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleNewOffer() {
    const amt = Number(offerText.replace(/,/g, '').trim());
    if (!Number.isFinite(amt) || amt <= 0) {
      Alert.alert('Enter offer amount', 'Type an amount in Nigerian Naira (₦).');
      return;
    }
    setBusy(true);
    try {
      const updated = await marketlyApi.createOffer(conversationId, amt);
      setDetail(updated);
      setOfferText('');
      bumpDataRevision();
    } catch (err) {
      Alert.alert('Could not send offer', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !detail) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.brand} />
      </View>
    );
  }

  if (!detail) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>Conversation unavailable.</Text>
      </View>
    );
  }

  const latestOffer = detail.offers?.[detail.offers.length - 1] ?? null;
  const viewerRole = user?.id === detail.conversation.buyerId ? 'buyer' : 'seller';
  const canRespondOffer =
    latestOffer &&
    (latestOffer.status === 'pending' || latestOffer.status === 'countered') &&
    user &&
    latestOffer.proposedBy !== viewerRole;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      {detail.listing && (
        <View style={styles.headerBanner}>
          <Text style={styles.bannerTitle} numberOfLines={1}>
            {detail.listing.title}
          </Text>
          <Text style={styles.bannerPrice}>
            {formatNaira(detail.listing.priceNgn)} • {detail.listing.status.toUpperCase()}
          </Text>
        </View>
      )}

      {latestOffer && (
        <View style={styles.offerCard}>
          <View style={styles.offerTop}>
            <Text style={styles.offerLabel}>
              Latest Offer: {formatNaira(latestOffer.amountNgn)} ({latestOffer.status})
            </Text>
          </View>
          <Text style={styles.offerNotice}>
            An accepted offer records agreement on price only — Marketly does not collect payment in chat.
          </Text>
          {canRespondOffer && (
            <View style={styles.offerBtns}>
              <Pressable
                onPress={() => handleOfferAction(latestOffer.id, 'accept')}
                style={styles.acceptBtn}
              >
                <Text style={styles.acceptText}>Accept</Text>
              </Pressable>
              <Pressable
                onPress={() => handleOfferAction(latestOffer.id, 'counter')}
                style={styles.counterBtn}
              >
                <Text style={styles.counterText}>Counter</Text>
              </Pressable>
              <Pressable
                onPress={() => handleOfferAction(latestOffer.id, 'decline')}
                style={styles.declineBtn}
              >
                <Text style={styles.declineText}>Decline</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}

      <FlatList
        data={detail.messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.messagesList}
        renderItem={({ item }) => {
          const isMine = user?.id === item.senderId;
          return (
            <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs]}>
              <Text style={[styles.msgText, isMine && styles.msgTextMine]}>{item.body}</Text>
              <Text style={[styles.msgTime, isMine && styles.msgTimeMine]}>
                {formatRelativeTime(item.createdAt)}
              </Text>
            </View>
          );
        }}
      />

      <View style={styles.composerWrap}>
        {detail.conversation.listingId && (
          <View style={styles.offerInputRow}>
            <TextInput
              value={offerText}
              onChangeText={setOfferText}
              placeholder="Offer / Counter ₦..."
              keyboardType="numeric"
              style={styles.offerInput}
            />
            <Pressable onPress={handleNewOffer} disabled={busy} style={styles.sendOfferBtn}>
              <Text style={styles.sendOfferText}>Send Offer</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.inputRow}>
          <TextInput
            value={messageText}
            onChangeText={setMessageText}
            placeholder="Write a message..."
            style={styles.msgInput}
          />
          <Pressable onPress={handleSend} disabled={busy} style={styles.sendBtn}>
            <Ionicons name="send" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 14, color: COLORS.inkMuted },
  headerBanner: {
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bannerTitle: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  bannerPrice: { fontSize: 12, fontWeight: '700', color: COLORS.brand, marginTop: 2 },
  offerCard: {
    backgroundColor: COLORS.accentLight,
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 5,
  },
  offerTop: { flexDirection: 'row', justifyContent: 'space-between' },
  offerLabel: { fontSize: 13, fontWeight: '800', color: '#78350F' },
  offerNotice: { fontSize: 11, color: '#92400E' },
  offerBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  acceptBtn: { backgroundColor: COLORS.brand, borderRadius: RADII.sm, paddingHorizontal: 12, paddingVertical: 6 },
  acceptText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  counterBtn: { backgroundColor: COLORS.ink, borderRadius: RADII.sm, paddingHorizontal: 12, paddingVertical: 6 },
  counterText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  declineBtn: { backgroundColor: COLORS.dangerLight, borderRadius: RADII.sm, paddingHorizontal: 12, paddingVertical: 6 },
  declineText: { color: COLORS.danger, fontSize: 12, fontWeight: '800' },
  messagesList: { padding: 14, gap: 8 },
  bubble: {
    maxWidth: '82%',
    borderRadius: RADII.lg,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleMine: { alignSelf: 'flex-end', backgroundColor: COLORS.brand },
  bubbleTheirs: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  msgText: { fontSize: 14, color: COLORS.ink, lineHeight: 19 },
  msgTextMine: { color: '#FFFFFF' },
  msgTime: { fontSize: 10, color: COLORS.inkSubtle, marginTop: 4 },
  msgTimeMine: { color: 'rgba(255,255,255,0.8)' },
  composerWrap: {
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    padding: 10,
    gap: 8,
  },
  offerInputRow: { flexDirection: 'row', gap: 8 },
  offerInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: COLORS.ink,
  },
  sendOfferBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  sendOfferText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  msgInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.ink,
    backgroundColor: COLORS.bg,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
