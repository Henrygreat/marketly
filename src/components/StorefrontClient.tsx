'use client';

import { useMemo, useState } from 'react';
import { MessageSquare, Star } from 'lucide-react';
import { CATEGORIES } from '@/lib/categories';
import { formatRelativeTime } from '@/lib/format';
import type { CategorySlug, ListingStatus, ListingWithSeller, SellerReview } from '@/lib/types';
import { useAuth } from './AuthProvider';
import { ListingCard } from './ListingCard';

export function StorefrontClient({
  sellerId,
  listings,
  initialReviews,
}: {
  sellerId: string;
  listings: ListingWithSeller[];
  initialReviews: SellerReview[];
}) {
  const { user } = useAuth();
  const [category, setCategory] = useState<CategorySlug | ''>('');
  const [statusFilter, setStatusFilter] = useState<ListingStatus | 'all'>('all');
  const [reviews, setReviews] = useState<SellerReview[]>(initialReviews);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyError, setReplyError] = useState<string | null>(null);

  const isOwner = user?.id === sellerId;

  const presentCategories = useMemo(() => {
    const slugs = new Set(listings.map((l) => l.category));
    return CATEGORIES.filter((c) => slugs.has(c.slug));
  }, [listings]);

  const filtered = useMemo(() => {
    return listings.filter((item) => {
      if (category && item.category !== category) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      return true;
    });
  }, [listings, category, statusFilter]);

  async function handleReplySubmit(e: React.FormEvent, reviewId: string) {
    e.preventDefault();
    const reply = replyDrafts[reviewId]?.trim();
    if (!reply) return;
    setReplyError(null);
    const res = await fetch('/api/reviews', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewId, reply }),
    });
    const data = await res.json();
    if (!res.ok) {
      setReplyError(data.error || 'Could not post reply.');
      return;
    }
    setReviews((prev) => prev.map((r) => (r.id === reviewId ? data.review : r)));
    setReplyDrafts((prev) => ({ ...prev, [reviewId]: '' }));
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-ink">
            Storefront Inventory ({filtered.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter storefront by category"
              value={category}
              onChange={(e) => setCategory(e.target.value as CategorySlug | '')}
              className="h-9 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink"
            >
              <option value="">All Categories</option>
              {presentCategories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter storefront by availability"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ListingStatus | 'all')}
              className="h-9 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink"
            >
              <option value="all">All Statuses</option>
              <option value="active">Available</option>
              <option value="reserved">Reserved</option>
              <option value="sold">Sold</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center text-sm text-ink-muted">
            No items match your selected storefront filters.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
            {filtered.map((item) => (
              <ListingCard key={item.id} listing={item} />
            ))}
          </div>
        )}
      </section>

      {/* Buyer Reviews Section */}
      <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
            <Star className="h-5 w-5 fill-accent-500 text-accent-500" />
            Buyer Reviews ({reviews.length})
          </h2>
          <span className="text-xs text-ink-muted">Verified chat &amp; offer interactions only</span>
        </div>

        {replyError && <p className="text-xs font-semibold text-red-700">{replyError}</p>}

        {reviews.length === 0 ? (
          <p className="rounded-2xl bg-surface p-6 text-center text-sm text-ink-muted">
            No buyer reviews yet.
          </p>
        ) : (
          <div className="space-y-3">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="space-y-2 rounded-2xl border border-surface-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-ink">{rev.reviewerName}</span>
                    <span className="rounded-full bg-accent-50 px-2 py-0.5 text-xs font-bold text-accent-700">
                      {rev.rating} ★
                    </span>
                  </div>
                  <span className="text-xs text-ink-subtle">
                    {rev.listingTitle} • {formatRelativeTime(rev.createdAt)}
                  </span>
                </div>
                <p className="text-sm text-ink">{rev.comment}</p>

                {rev.sellerReply ? (
                  <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-900">
                    <strong className="font-bold">Seller reply:</strong> {rev.sellerReply}
                  </div>
                ) : (
                  isOwner && (
                    <form
                      onSubmit={(e) => handleReplySubmit(e, rev.id)}
                      className="flex gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={replyDrafts[rev.id] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                        }
                        placeholder="Write a public reply..."
                        className="h-9 flex-1 rounded-xl border border-surface-border bg-white px-3 text-xs"
                      />
                      <button
                        type="submit"
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Reply
                      </button>
                    </form>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
