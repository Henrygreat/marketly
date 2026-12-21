'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  HandHelping,
  MapPin,
  MessageSquare,
  PlusCircle,
  Search,
  Send,
  Share2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { AdCampaign, BoostRequest } from '@/lib/advertising';
import { CATEGORIES, CATEGORY_MAP } from '@/lib/categories';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { ALL_STATES, getCitiesForState } from '@/lib/nigeria';
import type {
  BuyerRequest,
  BuyerRequestResponse,
  CategorySlug,
  Listing,
  ListingWithSeller,
  PublicSellerProfile,
} from '@/lib/types';
import { BoostImpressionMarker, SponsorBannerSlot } from '@/components/AdPlacementWidgets';
import { useAuth } from '@/components/AuthProvider';
import { BoostPostModal } from '@/components/BoostPostModal';
import { OwnerBoostPanel } from '@/components/OwnerBoostPanel';
import { ShareSheetModal, SharedVisitTracker } from '@/components/ShareSheetModal';

type HydratedRequest = BuyerRequest & {
  buyer: PublicSellerProfile;
  responses: Array<
    BuyerRequestResponse & {
      seller: PublicSellerProfile;
      listing: Listing | null;
    }
  >;
};

export default function BuyerRequestsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [requests, setRequests] = useState<HydratedRequest[]>([]);
  const [myActiveListings, setMyActiveListings] = useState<ListingWithSeller[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<CategorySlug | ''>('');
  const [filterState, setFilterState] = useState('');
  const [filterStatus, setFilterStatus] = useState<'open' | 'all'>('open');

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CategorySlug>('phones');
  const [maxBudget, setMaxBudget] = useState('');
  const [stateVal, setStateVal] = useState('Lagos');
  const [cityVal, setCityVal] = useState('Ikeja');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [respondingToId, setRespondingToId] = useState<string | null>(null);
  const [attachListingId, setAttachListingId] = useState('');
  const [responseMsg, setResponseMsg] = useState('');
  const [startingChatFor, setStartingChatFor] = useState<string | null>(null);
  const [boostTarget, setBoostTarget] = useState<{ id: string; title: string } | null>(null);
  const [boostRefreshKey, setBoostRefreshKey] = useState(0);
  const [shareTarget, setShareTarget] = useState<HydratedRequest | null>(null);
  const [adData, setAdData] = useState<{
    banner?: AdCampaign | null;
    boostMap: Map<string, BoostRequest>;
  }>({ banner: null, boostMap: new Map() });

  useEffect(() => {
    const qs = new URLSearchParams({ surface: 'buyer_requests' });
    if (filterCategory) qs.set('category', filterCategory);
    if (filterState) qs.set('state', filterState);
    fetch(`/api/advertising/placements?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (!d) return;
        const list = (d.boosts?.buyerRequestBoosts ?? []) as BoostRequest[];
        setAdData({
          banner: d.banners?.buyer_requests?.[0] ?? null,
          boostMap: new Map(list.map((b) => [b.targetId, b])),
        });
      })
      .catch(() => {});
  }, [filterCategory, filterState, requests]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/requests', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setRequests(data.requests ?? []);
      }
      if (user) {
        const mineRes = await fetch('/api/listings?mine=1', { cache: 'no-store' });
        if (mineRes.ok) {
          const mineData = await mineRes.json();
          setMyActiveListings(
            (mineData.listings ?? []).filter((l: ListingWithSeller) => l.status === 'active')
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRequests = useMemo(() => {
    const base = requests.filter((req) => {
      if (filterStatus === 'open' && req.status !== 'open') return false;
      if (filterCategory && req.category !== filterCategory) return false;
      if (filterState && req.state !== filterState) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${req.title} ${req.description} ${req.city} ${req.state}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sponsored = base.filter((r) => adData.boostMap.has(r.id));
    const organic = base.filter((r) => !adData.boostMap.has(r.id));
    return [...sponsored, ...organic];
  }, [requests, filterStatus, filterCategory, filterState, searchQuery, adData.boostMap]);

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        category,
        maxBudgetNgn: Number(maxBudget),
        state: stateVal,
        city: cityVal,
        description,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFormError(data.error || 'Could not post buyer request.');
      return;
    }
    setShowCreate(false);
    setTitle('');
    setMaxBudget('');
    setDescription('');
    await loadData();
  }

  async function handleUpdateStatus(requestId: string, status: 'open' | 'fulfilled' | 'closed') {
    setFormError(null);
    const res = await fetch('/api/requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_status', requestId, status }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFormError(data.error || 'Could not update request status.');
      return;
    }
    await loadData();
  }

  async function handleRespond(e: React.FormEvent, requestId: string) {
    e.preventDefault();
    setFormError(null);
    const res = await fetch('/api/requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId,
        listingId: attachListingId,
        message: responseMsg,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFormError(data.error || 'Could not send response.');
      return;
    }
    setRespondingToId(null);
    setAttachListingId('');
    setResponseMsg('');
    await loadData();
  }

  async function handleChatFromResponse(listingId: string, requestTitle: string) {
    if (!user) {
      router.push('/account');
      return;
    }
    setStartingChatFor(listingId);
    setFormError(null);
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId,
          initialMessage: `Hi, following up on your match for my request: "${requestTitle}".`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to open chat.');
      router.push(`/inbox/${data.conversation.conversation.id}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to start conversation.');
    } finally {
      setStartingChatFor(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
            Buyer Requests — &ldquo;I&apos;m looking for…&rdquo;
          </h1>
          <p className="text-sm text-ink-muted">
            Post what you want to buy with your ₦ budget and location. Sellers respond by attaching
            matching listings.
          </p>
        </div>

        {user ? (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <PlusCircle className="h-4 w-4" />
            {showCreate ? 'Close Form' : 'Post Request'}
          </button>
        ) : (
          <Link
            href="/account"
            className="inline-flex h-11 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
          >
            Sign In to Post
          </Link>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-surface-border bg-white p-3.5 shadow-card sm:grid-cols-12">
        <div className="relative sm:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter requests (e.g. Camry, iPhone)..."
            aria-label="Filter buyer requests"
            className="h-10 w-full rounded-xl border border-surface-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            aria-label="Filter by category"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value as CategorySlug | '')}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            <option value="">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.shortLabel}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            aria-label="Filter by state"
            value={filterState}
            onChange={(e) => setFilterState(e.target.value)}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            <option value="">All States</option>
            {ALL_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            aria-label="Filter by status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'open' | 'all')}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            <option value="open">Open Only</option>
            <option value="all">All Statuses</option>
          </select>
        </div>
      </div>

      {formError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          {formError}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateRequest}
          className="space-y-4 rounded-3xl border border-brand-200 bg-white p-5 shadow-card"
        >
          <h2 className="font-display text-lg font-bold text-ink">Post a Buyer Request</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">
                What are you looking for?
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Looking for iPhone 13 128GB in Surulere"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Max Budget (₦)</label>
              <input
                type="number"
                required
                min={100}
                value={maxBudget}
                onChange={(e) => setMaxBudget(e.target.value)}
                placeholder="e.g. 550000"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CategorySlug)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">State</label>
                <select
                  value={stateVal}
                  onChange={(e) => {
                    setStateVal(e.target.value);
                    setCityVal(getCitiesForState(e.target.value)[0] ?? '');
                  }}
                  className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                >
                  {ALL_STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">City</label>
                <select
                  value={cityVal}
                  onChange={(e) => setCityVal(e.target.value)}
                  className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                >
                  {getCitiesForState(stateVal).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Details</label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Preferred condition, specs, and when you'd like to inspect..."
              className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
            />
          </div>

          <button
            type="submit"
            className="h-10 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
          >
            Publish Buyer Request
          </button>
        </form>
      )}

      {/* Requests Feed */}
      <SponsorBannerSlot campaign={adData.banner} placementSlug="buyer_requests" />
      {user && <OwnerBoostPanel refreshKey={boostRefreshKey} />}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-3xl bg-white" />
          ))}
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center text-sm text-ink-muted">
          No buyer requests match these filters.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const isOwner = user?.id === req.buyerId;
            const activeBoost = adData.boostMap.get(req.id);
            return (
              <article
                key={req.id}
                id={`req-${req.id}`}
                className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card"
              >
                {activeBoost && (
                  <BoostImpressionMarker boostId={activeBoost.id} placementSlug="buyer_requests" />
                )}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeBoost && (
                        <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                          Sponsored
                        </span>
                      )}
                      <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-700">
                        {CATEGORY_MAP[req.category].shortLabel}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                          req.status === 'open'
                            ? 'bg-emerald-50 text-emerald-700'
                            : req.status === 'fulfilled'
                              ? 'bg-brand-600 text-white'
                              : 'bg-surface-muted text-ink-muted'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <h2 className="mt-1.5 font-display text-lg font-bold text-ink">{req.title}</h2>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                      <MapPin className="h-3.5 w-3.5 text-accent-500" />
                      {req.city}, {req.state} • Posted by {req.buyer.fullName} •{' '}
                      {formatRelativeTime(req.createdAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] font-medium text-ink-muted">Max Budget</span>
                    <p className="text-lg font-extrabold text-brand-700">
                      {formatNaira(req.maxBudgetNgn)}
                    </p>
                  </div>
                </div>

                <p className="text-sm text-ink-muted">{req.description}</p>

                {/* Owner & Share Controls */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {isOwner && req.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => setBoostTarget({ id: req.id, title: req.title })}
                      className="inline-flex h-8 items-center gap-1 rounded-xl border border-accent-200 bg-accent-50 px-3 text-xs font-semibold text-accent-800 hover:bg-accent-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Boost this request
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShareTarget(req)}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-surface-border bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Share
                  </button>
                  {isOwner && (
                    req.status === 'open' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(req.id, 'fulfilled')}
                          className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark Fulfilled
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(req.id, 'closed')}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-surface-border bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-ink"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Close Request
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(req.id, 'open')}
                        className="inline-flex h-8 items-center gap-1 rounded-xl border border-brand-300 bg-brand-50 px-3 text-xs font-semibold text-brand-800"
                      >
                        Reopen Request
                      </button>
                    )
                  )}
                </div>

                {/* Existing Responses */}
                {req.responses.length > 0 && (
                  <div className="space-y-2 border-t border-surface-border pt-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                      Matched Seller Listings ({req.responses.length})
                    </p>
                    {req.responses.map((resp) => (
                      <div
                        key={resp.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-ink">
                            {resp.seller.businessName || resp.seller.fullName}
                          </p>
                          <p className="text-ink-muted">{resp.message}</p>
                        </div>
                        {resp.listing && (
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/listings/${resp.listing.id}`}
                              className="rounded-xl bg-brand-600 px-3 py-1.5 font-semibold text-white"
                            >
                              View: {resp.listing.title.slice(0, 24)} (
                              {formatNaira(resp.listing.priceNgn)})
                            </Link>
                            {user && user.id !== resp.sellerId && (
                              <button
                                type="button"
                                disabled={startingChatFor === resp.listing.id}
                                onClick={() =>
                                  handleChatFromResponse(resp.listing!.id, req.title)
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-brand-300 bg-white px-3 py-1.5 font-semibold text-brand-800 hover:bg-brand-50"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                                Chat Seller
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Seller Respond Trigger */}
                {user && !isOwner && req.status === 'open' && (
                  <div className="pt-1">
                    {respondingToId === req.id ? (
                      <form
                        onSubmit={(e) => handleRespond(e, req.id)}
                        className="space-y-2.5 rounded-2xl border border-brand-200 bg-brand-50/50 p-3.5"
                      >
                        <select
                          required
                          value={attachListingId}
                          onChange={(e) => setAttachListingId(e.target.value)}
                          className="h-10 w-full rounded-xl border border-surface-border bg-white px-3 text-sm"
                        >
                          <option value="">Select one of your active listings...</option>
                          {myActiveListings.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title} — {formatNaira(l.priceNgn)}
                            </option>
                          ))}
                        </select>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            required
                            value={responseMsg}
                            onChange={(e) => setResponseMsg(e.target.value)}
                            placeholder="Pitch your item & inspection location..."
                            className="h-10 flex-1 rounded-xl border border-surface-border bg-white px-3 text-sm"
                          />
                          <button
                            type="submit"
                            disabled={myActiveListings.length === 0}
                            className="inline-flex h-10 items-center gap-1 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Attach &amp; Send
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRespondingToId(req.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                      >
                        <HandHelping className="h-4 w-4" />
                        I Have This — Attach Listing
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {boostTarget && (
        <BoostPostModal
          open={Boolean(boostTarget)}
          onClose={() => setBoostTarget(null)}
          targetType="BUYER_REQUEST"
          targetId={boostTarget.id}
          targetTitle={boostTarget.title}
          onSubmitted={() => setBoostRefreshKey((k) => k + 1)}
        />
      )}

      {shareTarget && (
        <ShareSheetModal
          open={Boolean(shareTarget)}
          onClose={() => setShareTarget(null)}
          entityType="BUYER_REQUEST"
          entityId={shareTarget.id}
          title={shareTarget.title}
          priceText={`Budget ${formatNaira(shareTarget.maxBudgetNgn)}`}
          locationText={`${shareTarget.city}, ${shareTarget.state}`}
          shareUrl={
            typeof window !== 'undefined'
              ? `${window.location.origin}/requests#req-${shareTarget.id}`
              : `/requests#req-${shareTarget.id}`
          }
          kindLabel="Buyer Request"
        />
      )}

      <SharedVisitTracker entityType="BUYER_REQUEST" entityId="requests-feed" />
    </div>
  );
}
