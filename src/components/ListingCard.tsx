'use client';

import Link from 'next/link';
import { Bookmark, MapPin, ShieldCheck, Star } from 'lucide-react';
import { useState } from 'react';
import type { AdPlacementSlug } from '@/lib/advertising';
import { CONDITION_LABELS } from '@/lib/categories';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { ListingWithSeller } from '@/lib/types';
import { BoostImpressionMarker } from './AdPlacementWidgets';

export function ListingCard({
  listing,
  onSaveChanged,
  boostId,
  placementSlug = 'category_search_results',
  forceSponsored = false,
}: {
  listing: ListingWithSeller;
  onSaveChanged?: (listingId: string, saved: boolean) => void;
  boostId?: string;
  placementSlug?: AdPlacementSlug;
  forceSponsored?: boolean;
}) {
  const [saved, setSaved] = useState(Boolean(listing.isSaved));
  const [saving, setSaving] = useState(false);

  const coverUrl = listing.photos[0]?.url || '/seed/iphone-14-pro.svg';
  const isVerified =
    listing.seller.externalVerified ||
    listing.seller.phoneVerified ||
    listing.seller.idVerified;
  const showSponsored =
    forceSponsored ||
    Boolean(boostId) ||
    (listing.isPromoted &&
      (!listing.promotedUntil || new Date(listing.promotedUntil).getTime() > Date.now()));

  async function handleToggleSave(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/listings/${listing.id}/save`, { method: 'POST' });
      if (res.status === 401) {
        window.location.href = '/account';
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setSaved(Boolean(data.saved));
        onSaveChanged?.(listing.id, Boolean(data.saved));
      }
    } finally {
      setSaving(false);
    }
  }

  const href = boostId
    ? `/listings/${listing.id}?from_boost=${encodeURIComponent(boostId)}`
    : `/listings/${listing.id}`;

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-surface-border bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-elevated">
      {boostId && <BoostImpressionMarker boostId={boostId} placementSlug={placementSlug} />}
      <Link href={href} className="flex flex-1 flex-col">
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl}
            alt={listing.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
          />

          <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
            {showSponsored && (
              <span className="rounded-md bg-ink/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white backdrop-blur-sm">
                Sponsored
              </span>
            )}
            {listing.status !== 'active' && (
              <span className="rounded-md bg-accent-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                {listing.status}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleSave}
            aria-label={saved ? 'Remove from saved' : 'Save listing'}
            className={`absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full border transition ${
              saved
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-white/60 bg-white/90 text-ink hover:bg-white'
            }`}
          >
            <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
          </button>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-lg font-extrabold tracking-tight text-brand-700">
                {formatNaira(listing.priceNgn)}
              </p>
              {listing.previousPriceNgn && listing.previousPriceNgn > listing.priceNgn && (
                <span className="text-xs text-ink-subtle line-through">
                  {formatNaira(listing.previousPriceNgn)}
                </span>
              )}
            </div>

            <h3 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-ink">
              {listing.title}
            </h3>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
              {listing.condition !== 'not_applicable' && (
                <span className="rounded-md bg-surface-muted px-2 py-0.5 font-medium text-ink">
                  {CONDITION_LABELS[listing.condition]}
                </span>
              )}
              {listing.isNegotiable && (
                <span className="rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-700">
                  Negotiable
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1 truncate">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-500" />
                <span className="truncate">
                  {listing.city}, {listing.state}
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-ink-subtle">
                {formatRelativeTime(listing.renewedAt)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-surface-border/70 pt-2 text-[11px] text-ink-muted">
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                {listing.seller.avatarUrl ? (
                  <span className="h-4 w-4 shrink-0 overflow-hidden rounded-full bg-brand-100 ring-1 ring-surface-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={listing.seller.avatarUrl}
                      alt={listing.seller.businessName || listing.seller.fullName}
                      className="h-full w-full object-cover"
                    />
                  </span>
                ) : (
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[9px] font-bold text-brand-700">
                    {(listing.seller.businessName || listing.seller.fullName).charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="truncate">
                  {listing.seller.businessName || listing.seller.fullName}
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {listing.seller.avgRating !== null && (
                  <span className="inline-flex items-center gap-0.5 font-semibold text-accent-700">
                    <Star className="h-3 w-3 fill-accent-500 text-accent-500" />
                    {listing.seller.avgRating}
                  </span>
                )}
                {isVerified && (
                  <span className="inline-flex items-center gap-0.5 font-semibold text-brand-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {listing.seller.externalVerified ? 'Verified' : 'ID'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Link>
    </article>
  );
}
