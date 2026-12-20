'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Ban,
  Check,
  Flag,
  HandCoins,
  Lock,
  MapPin,
  Phone,
  Send,
  ShieldAlert,
  Star,
  X,
} from 'lucide-react';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { formatNigerianPhoneDisplay } from '@/lib/nigeria';
import { detectChatScamRisk } from '@/lib/scam-guard';
import type { ConversationDetail } from '@/lib/types';
import { useAuth } from './AuthProvider';
import { VerificationBadges } from './VerificationBadges';

export function ConversationRoom({ conversationId }: { conversationId: string }) {
  const { user } = useAuth();
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);

  // Offer controls
  const [showOfferBox, setShowOfferBox] = useState(false);
  const [offerAmount, setOfferAmount] = useState('');
  const [offerNote, setOfferNote] = useState('');

  // Counter-offer modal/inline
  const [counterOfferId, setCounterOfferId] = useState<string | null>(null);
  const [counterAmount, setCounterAmount] = useState('');
  const [counterNote, setCounterNote] = useState('');

  // Seller private collection landmark
  const [collectionInput, setCollectionInput] = useState('');
  const [showCollectionBox, setShowCollectionBox] = useState(false);

  // Report modal
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('Abusive or suspicious behaviour in chat');
  const [reportDetails, setReportDetails] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Seller review state (buyer-only, interaction-gated)
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);

  const loadConversation = useCallback(async () => {
    try {
      const res = await fetch(`/api/conversations/${conversationId}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to open this conversation.');
      }
      setDetail(data.detail);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load conversation.');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    loadConversation();
    const interval = setInterval(loadConversation, 4000);
    return () => clearInterval(interval);
  }, [loadConversation]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="h-24 animate-pulse rounded-3xl bg-white" />
        <div className="h-96 animate-pulse rounded-3xl bg-white" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-red-200 bg-white p-6 text-center shadow-card">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
        <h1 className="mt-3 font-display text-xl font-bold text-ink">Access Denied</h1>
        <p className="mt-1 text-sm text-red-700">
          {error || 'You do not have permission to view this conversation.'}
        </p>
        <Link
          href="/inbox"
          className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
        >
          Back to Inbox
        </Link>
      </div>
    );
  }

  const { conversation, listing, buyer, seller, messages, offers, blockedByMe, blockedByOther } =
    detail;
  const isSeller = user?.id === seller.id;
  const mySide: 'buyer' | 'seller' = isSeller ? 'seller' : 'buyer';
  const counterparty = isSeller ? buyer : seller;
  const latestAcceptedOffer = [...offers].reverse().find((o) => o.status === 'accepted');
  const scamAlerts = Array.from(
    new Set(messages.flatMap((m) => detectChatScamRisk(m.body).warnings))
  );
  const canLeaveReview = !isSeller && (Boolean(latestAcceptedOffer) || messages.length >= 2);

  async function handleSendQuickReply(text: string) {
    if (sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/conversations/${conversationId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_message', body: text }),
      });
      const data = await res.json();
      if (res.ok) setDetail(data.detail);
    } finally {
      setSending(false);
    }
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    setReviewMsg(null);
    const res = await fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId,
        rating: reviewRating,
        comment: reviewComment,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setReviewMsg(data.error || 'Could not submit review.');
      return;
    }
    setReviewMsg('Review saved on seller profile!');
    setReviewComment('');
    await loadConversation();
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!messageInput.trim() || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_message', body: messageInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Message failed.');
      setDetail(data.detail);
      setMessageInput('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  }

  async function handleSendCollectionNote(e: React.FormEvent) {
    e.preventDefault();
    if (!collectionInput.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/conversations/${conversationId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_message',
          kind: 'collection_details',
          body: collectionInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not share collection details.');
      setDetail(data.detail);
      setCollectionInput('');
      setShowCollectionBox(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to share collection details.');
    } finally {
      setSending(false);
    }
  }

  async function handleSendOffer(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number(offerAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setNotice('Enter a valid offer amount in ₦.');
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/offers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountNgn: parsed, note: offerNote }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send offer.');
      setDetail(data.detail);
      setOfferAmount('');
      setOfferNote('');
      setShowOfferBox(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to send offer.');
    } finally {
      setSending(false);
    }
  }

  async function handleOfferAction(
    offerId: string,
    action: 'accept' | 'decline' | 'counter' | 'withdraw'
  ) {
    setSending(true);
    setNotice(null);
    try {
      const payload: {
        action: string;
        counterAmountNgn?: number;
        note?: string;
      } = { action };
      if (action === 'counter') {
        const parsed = Number(counterAmount);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error('Enter a valid counter-offer amount in ₦.');
        }
        payload.counterAmountNgn = parsed;
        payload.note = counterNote;
      }
      const res = await fetch(`/api/offers/${offerId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Offer update failed.');
      setDetail(data.detail);
      setCounterOfferId(null);
      setCounterAmount('');
      setCounterNote('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Offer update failed.');
    } finally {
      setSending(false);
    }
  }

  async function handleTogglePhoneShare() {
    const res = await fetch(`/api/conversations/${conversationId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_phone', share: !conversation.shareSellerPhone }),
    });
    const data = await res.json();
    if (res.ok) setDetail(data.detail);
  }

  async function handleToggleBlock() {
    const res = await fetch(`/api/conversations/${conversationId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'toggle_block',
        targetUserId: counterparty.id,
        block: !blockedByMe,
      }),
    });
    const data = await res.json();
    if (res.ok) setDetail(data.detail);
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType: 'account',
        targetUserId: counterparty.id,
        targetListingId: listing.id,
        conversationId: conversation.id,
        reason: reportReason,
        details: reportDetails,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Report failed.');
      return;
    }
    setNotice('Report sent to Marketly Trust & Moderation.');
    setShowReport(false);
    setReportDetails('');
  }

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Main Chat Column */}
      <div className="flex flex-col overflow-hidden rounded-3xl border border-surface-border bg-white shadow-card lg:col-span-8">
        {/* Listing & Counterparty Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border bg-surface/70 p-4">
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={listing.photos[0]?.url || '/seed/iphone-14-pro.svg'}
              alt={listing.title}
              className="h-14 w-16 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0">
              <Link
                href={
                  conversation.contextType === 'SERVICE_OFFERING'
                    ? `/services/${conversation.contextId || listing.id}`
                    : conversation.contextType === 'JOB_POST'
                      ? `/jobs/${conversation.contextId || listing.id}`
                      : conversation.contextType === 'SHIPMENT'
                        ? '/logistics'
                        : conversation.contextType === 'ABROAD_REQUEST'
                          ? `/abroad/requests/${conversation.contextId || listing.id}`
                          : `/listings/${listing.id}`
                }
                className="block truncate text-sm font-bold text-ink hover:underline"
              >
                {listing.title}
              </Link>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(!conversation.contextType || conversation.contextType === 'PRODUCT_LISTING') ? (
                  <span className="font-extrabold text-brand-700">
                    {formatNaira(listing.priceNgn)}
                  </span>
                ) : (
                  <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-bold uppercase text-brand-800">
                    {conversation.contextType.replace(/_/g, ' ')}
                  </span>
                )}
                <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold uppercase text-ink-muted ring-1 ring-surface-border">
                  {listing.status}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleBlock}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                blockedByMe
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-surface-border bg-white text-ink-muted hover:text-red-700'
              }`}
            >
              <Ban className="h-3.5 w-3.5" />
              {blockedByMe ? 'Unblock' : 'Block'}
            </button>
            <button
              type="button"
              onClick={() => setShowReport(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-red-700"
            >
              <Flag className="h-3.5 w-3.5" />
              Report
            </button>
          </div>
        </div>

        {/* Counterparty Trust & Phone Privacy Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-border bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">
              Chatting with {counterparty.businessName || counterparty.fullName}
            </span>
            <VerificationBadges
              compact
              phoneVerified={counterparty.phoneVerified}
              emailVerified={counterparty.emailVerified}
              idVerified={counterparty.idVerified}
              externalVerified={counterparty.externalVerified}
            />
          </div>

          <div className="flex items-center gap-2 text-ink-muted">
            {conversation.shareSellerPhone && seller.phoneE164 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-700">
                <Phone className="h-3 w-3" />
                {formatNigerianPhoneDisplay(seller.phoneE164)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px]">
                <Lock className="h-3 w-3" />
                Phone private by default
              </span>
            )}
          </div>
        </div>

        {/* Accepted Agreement Banner */}
        {latestAcceptedOffer && (
          <div className="border-b border-brand-200 bg-brand-50 px-4 py-3 text-xs text-brand-900">
            <p className="font-bold">
              Price Agreed: {formatNaira(latestAcceptedOffer.amountNgn)}
            </p>
            <p className="mt-0.5">
              An accepted offer records an agreement on price and does not collect payment. Arrange
              safe collection and inspect before paying.
            </p>
          </div>
        )}

        {/* Automated Scam & Fake-Alert Guard Banner */}
        {scamAlerts.length > 0 && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Safety Alert Detected in Chat
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {scamAlerts.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Messages Feed */}
        <div className="max-h-[460px] min-h-[280px] flex-1 space-y-3 overflow-y-auto bg-surface/50 p-4">
          {messages.length === 0 && (
            <p className="py-10 text-center text-sm text-ink-muted">
              Start the conversation or send a structured offer below.
            </p>
          )}

          {messages.map((msg) => {
            const mine = msg.senderId === user?.id;
            if (msg.kind === 'system') {
              return (
                <div
                  key={msg.id}
                  className="mx-auto max-w-md rounded-xl bg-surface-muted px-3 py-1.5 text-center text-xs text-ink-muted"
                >
                  {msg.body}
                </div>
              );
            }
            if (msg.kind === 'collection_details') {
              return (
                <div
                  key={msg.id}
                  className="mx-auto max-w-md rounded-2xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-900"
                >
                  <p className="flex items-center gap-1 font-bold">
                    <MapPin className="h-3.5 w-3.5 text-brand-700" />
                    Private Collection Details
                  </p>
                  <p className="mt-1">{msg.body}</p>
                </div>
              );
            }
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm ${
                    msg.kind === 'offer'
                      ? 'border border-accent-200 bg-accent-50 text-ink'
                      : mine
                        ? 'bg-brand-600 text-white'
                        : 'border border-surface-border bg-white text-ink'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.body}</p>
                </div>
                <span className="mt-1 px-1 text-[10px] text-ink-subtle">
                  {formatRelativeTime(msg.createdAt)}
                </span>
              </div>
            );
          })}
        </div>

        {notice && (
          <div className="border-t border-accent-200 bg-accent-50 px-4 py-2 text-xs font-medium text-accent-700">
            {notice}
          </div>
        )}

        {/* Composer */}
        {blockedByMe || blockedByOther ? (
          <div className="border-t border-surface-border bg-red-50 p-4 text-center text-xs font-semibold text-red-800">
            Messaging is disabled because this conversation is blocked.
          </div>
        ) : (
          <div className="space-y-3 border-t border-surface-border bg-white p-4">
            <div className="flex flex-wrap gap-2">
              {listing.isNegotiable ? (
                <button
                  type="button"
                  onClick={() => setShowOfferBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent-50 px-3 py-1.5 text-xs font-semibold text-accent-700 hover:bg-accent-100"
                >
                  <HandCoins className="h-3.5 w-3.5" />
                  {showOfferBox ? 'Hide Offer Form' : 'Make New Offer'}
                </button>
              ) : (
                <span className="inline-flex items-center rounded-xl bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink-muted">
                  Firm price (offers off)
                </span>
              )}

              {isSeller && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowCollectionBox((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Share Collection Spot
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePhoneShare}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-muted"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    {conversation.shareSellerPhone ? 'Hide My +234' : 'Share My +234'}
                  </button>
                </>
              )}
            </div>

            {isSeller && (
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Yes, available for inspection.',
                  'Price is slightly negotiable on inspection.',
                  'Confirm transfer in your bank app on meetup.',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={sending}
                    onClick={() => handleSendQuickReply(preset)}
                    className="rounded-full border border-surface-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}

            {showOfferBox && (
              <form
                onSubmit={handleSendOffer}
                className="space-y-2 rounded-2xl border border-accent-200 bg-accent-50/50 p-3"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="number"
                    min={1}
                    value={offerAmount}
                    onChange={(e) => setOfferAmount(e.target.value)}
                    placeholder="Offer amount in ₦"
                    className="h-10 rounded-xl border border-surface-border bg-white px-3 text-sm font-bold"
                  />
                  <input
                    type="text"
                    value={offerNote}
                    onChange={(e) => setOfferNote(e.target.value)}
                    placeholder="Optional note (e.g. pickup today)"
                    className="h-10 rounded-xl border border-surface-border bg-white px-3 text-sm"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-ink-muted">
                    Agreement on price only — no payment collected.
                  </span>
                  <button
                    type="submit"
                    disabled={sending}
                    className="rounded-xl bg-accent-500 px-4 py-2 text-xs font-semibold text-white hover:bg-accent-600"
                  >
                    Send Offer
                  </button>
                </div>
              </form>
            )}

            {showCollectionBox && isSeller && (
              <form
                onSubmit={handleSendCollectionNote}
                className="flex gap-2 rounded-2xl border border-brand-200 bg-brand-50/50 p-3"
              >
                <input
                  type="text"
                  value={collectionInput}
                  onChange={(e) => setCollectionInput(e.target.value)}
                  placeholder="Share safe meetup landmark & time (visible only in this chat)"
                  className="h-10 flex-1 rounded-xl border border-surface-border bg-white px-3 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white"
                >
                  Share
                </button>
              </form>
            )}

            <form onSubmit={handleSendMessage} className="flex gap-2">
              <input
                type="text"
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder="Write a message..."
                aria-label="Chat message"
                className="h-11 flex-1 rounded-xl border border-surface-border bg-surface px-3.5 text-sm focus:border-brand-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !messageInput.trim()}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Right Column: Structured Offer History & Status */}
      <aside className="space-y-4 lg:col-span-4">
        <div className="rounded-3xl border border-surface-border bg-white p-4 shadow-card">
          <h2 className="font-display text-lg font-bold text-ink">Offer History</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Accepting an offer records a price agreement and does not collect payment.
          </p>

          <div className="mt-4 space-y-3">
            {offers.length === 0 ? (
              <p className="rounded-2xl bg-surface p-4 text-center text-xs text-ink-muted">
                No structured offers yet.
              </p>
            ) : (
              offers.map((offer) => {
                const canRespond = offer.status === 'pending' && offer.proposedBy !== mySide;
                const canWithdraw = offer.status === 'pending' && offer.proposedBy === mySide;
                const statusColors: Record<string, string> = {
                  pending: 'bg-accent-50 text-accent-700 border-accent-200',
                  accepted: 'bg-brand-50 text-brand-800 border-brand-200',
                  countered: 'bg-surface-muted text-ink-muted border-surface-border',
                  declined: 'bg-red-50 text-red-700 border-red-200',
                  withdrawn: 'bg-surface-muted text-ink-subtle border-surface-border',
                  expired: 'bg-surface-muted text-ink-subtle border-surface-border',
                };

                return (
                  <div
                    key={offer.id}
                    className={`space-y-2 rounded-2xl border p-3.5 ${
                      statusColors[offer.status] || 'border-surface-border bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-lg font-extrabold text-ink">
                        {formatNaira(offer.amountNgn)}
                      </span>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide">
                        {offer.status}
                      </span>
                    </div>

                    <p className="text-xs text-ink-muted">
                      Proposed by{' '}
                      <strong className="text-ink">
                        {offer.proposedBy === mySide
                          ? 'You'
                          : offer.proposedBy === 'buyer'
                            ? buyer.fullName
                            : seller.businessName || seller.fullName}
                      </strong>{' '}
                      • {formatRelativeTime(offer.createdAt)}
                    </p>

                    {offer.note && <p className="text-xs italic text-ink">&ldquo;{offer.note}&rdquo;</p>}

                    {canRespond && (
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => handleOfferAction(offer.id, 'accept')}
                            className="inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-brand-600 text-xs font-semibold text-white hover:bg-brand-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setCounterOfferId(offer.id);
                              setCounterAmount(String(offer.amountNgn));
                            }}
                            className="inline-flex h-9 items-center justify-center rounded-xl bg-accent-500 text-xs font-semibold text-white hover:bg-accent-600"
                          >
                            Counter
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => handleOfferAction(offer.id, 'decline')}
                            className="inline-flex h-9 items-center justify-center rounded-xl border border-red-300 bg-white text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            Decline
                          </button>
                        </div>

                        {counterOfferId === offer.id && (
                          <div className="space-y-2 rounded-xl bg-white p-2.5">
                            <input
                              type="number"
                              min={1}
                              value={counterAmount}
                              onChange={(e) => setCounterAmount(e.target.value)}
                              placeholder="Counter amount (₦)"
                              className="h-9 w-full rounded-lg border border-surface-border px-2.5 text-sm font-bold"
                            />
                            <input
                              type="text"
                              value={counterNote}
                              onChange={(e) => setCounterNote(e.target.value)}
                              placeholder="Optional note"
                              className="h-9 w-full rounded-lg border border-surface-border px-2.5 text-xs"
                            />
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() => handleOfferAction(offer.id, 'counter')}
                              className="h-9 w-full rounded-lg bg-accent-500 text-xs font-semibold text-white"
                            >
                              Send Counter-Offer
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {canWithdraw && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => handleOfferAction(offer.id, 'withdraw')}
                        className="mt-1 rounded-lg border border-surface-border bg-white px-3 py-1 text-xs font-semibold text-ink-muted hover:text-ink"
                      >
                        Withdraw Offer
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Interaction-Gated Seller Review */}
        {canLeaveReview && (
          <form
            onSubmit={handleSubmitReview}
            className="space-y-3 rounded-3xl border border-surface-border bg-white p-4 shadow-card"
          >
            <h3 className="flex items-center gap-1.5 font-display text-base font-bold text-ink">
              <Star className="h-4 w-4 fill-accent-500 text-accent-500" />
              Rate {seller.businessName || seller.fullName}
            </h3>
            <p className="text-[11px] text-ink-muted">
              Reviews are enabled after genuine chat/offer interactions.
            </p>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold ${
                    n <= reviewRating
                      ? 'border-accent-500 bg-accent-50 text-accent-700'
                      : 'border-surface-border bg-surface text-ink-muted'
                  }`}
                >
                  {n}★
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              required
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="How was communication, item accuracy, or meetup?"
              className="w-full rounded-xl border border-surface-border bg-surface p-2.5 text-xs"
            />
            {reviewMsg && <p className="text-xs font-semibold text-brand-700">{reviewMsg}</p>}
            <button
              type="submit"
              className="h-9 w-full rounded-xl bg-brand-600 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Submit Seller Review
            </button>
          </form>
        )}
      </aside>

      {/* Report User Modal */}
      {showReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5 shadow-elevated"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink">Report Account</h3>
              <button
                type="button"
                onClick={() => setShowReport(false)}
                className="rounded-lg p-1 text-ink-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              <option>Abusive or suspicious behaviour in chat</option>
              <option>Requested upfront payment before inspection</option>
              <option>Fake or misrepresented item</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Explain what happened..."
              className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
            />
            <button
              type="submit"
              className="h-11 w-full rounded-xl bg-red-600 text-sm font-semibold text-white"
            >
              Submit Report
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
