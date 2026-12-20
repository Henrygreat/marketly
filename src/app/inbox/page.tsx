'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageSquare } from 'lucide-react';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { ConversationDetail } from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';

export default function InboxPage() {
  const { user, loading: authLoading } = useAuth();
  const [conversations, setConversations] = useState<ConversationDetail[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    fetch('/api/conversations', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { conversations: [] }))
      .then((data) => setConversations(data.conversations ?? []))
      .finally(() => setLoading(false));
  }, [user, authLoading]);

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <MessageSquare className="mx-auto h-10 w-10 text-brand-600" />
        <h1 className="mt-3 font-display text-2xl font-bold text-ink">Private Inbox</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Sign in to view your buyer &amp; seller chats, structured offers, and collection notes.
        </p>
        <Link
          href="/account"
          className="mt-5 inline-flex h-11 items-center justify-center rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">Inbox</h1>
        <p className="text-sm text-ink-muted">
          Private listing enquiries and structured price negotiations.
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      ) : conversations.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
          <p className="font-display text-lg font-semibold text-ink">No conversations yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            Message a seller or send an offer on any listing to start negotiating.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
          >
            Browse Listings
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {conversations.map((item) => {
            const isSeller = item.seller.id === user?.id;
            const other = isSeller ? item.buyer : item.seller;
            const lastMsg = item.messages[item.messages.length - 1];
            const activeOffer = [...item.offers]
              .reverse()
              .find((o) => o.status === 'pending' || o.status === 'accepted');
            const ctxType = item.conversation.contextType || 'PRODUCT_LISTING';
            const ctxLabel =
              ctxType === 'SERVICE_OFFERING'
                ? 'Service Enquiry'
                : ctxType === 'JOB_POST'
                  ? 'Job Discussion'
                  : ctxType === 'SHIPMENT'
                    ? 'Shipment Tracking'
                    : ctxType === 'ABROAD_REQUEST'
                      ? 'Abroad Request'
                      : null;

            return (
              <Link
                key={item.conversation.id}
                href={`/inbox/${item.conversation.id}`}
                className="flex items-center gap-4 rounded-2xl border border-surface-border bg-white p-4 shadow-card transition hover:border-brand-300"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.listing.photos[0]?.url || '/seed/iphone-14-pro.svg'}
                  alt={item.listing.title}
                  className="h-16 w-20 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-bold text-ink">
                        {other.businessName || other.fullName}
                      </p>
                      {ctxLabel && (
                        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-800">
                          {ctxLabel}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-ink-subtle">
                      {formatRelativeTime(item.conversation.lastMessageAt)}
                    </span>
                  </div>
                  <p className="truncate text-xs font-semibold text-brand-700">
                    {item.listing.title}
                    {ctxType === 'PRODUCT_LISTING' ? ` • ${formatNaira(item.listing.priceNgn)}` : ''}
                  </p>
                  <p className="mt-1 truncate text-xs text-ink-muted">
                    {lastMsg?.body || 'Conversation opened'}
                  </p>
                </div>

                {activeOffer && (
                  <span
                    className={`hidden shrink-0 rounded-full px-3 py-1 text-[11px] font-bold uppercase sm:inline-block ${
                      activeOffer.status === 'accepted'
                        ? 'bg-brand-50 text-brand-700'
                        : 'bg-accent-50 text-accent-700'
                    }`}
                  >
                    {activeOffer.status}: {formatNaira(activeOffer.amountNgn)}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
