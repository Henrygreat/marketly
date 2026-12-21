'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plane } from 'lucide-react';
import type { AdCampaign, BoostRequest } from '@/lib/advertising';
import { BoostImpressionMarker, SponsorBannerSlot } from '@/components/AdPlacementWidgets';
import { ABROAD_ORIGIN_COUNTRIES, type AbroadOriginCountry } from '@/lib/abroad';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { AbroadRequest } from '@/lib/server/domains/abroad';

export default function AbroadRequestsPage() {
  const [requests, setRequests] = useState<AbroadRequest[]>([]);
  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [originFilter, setOriginFilter] = useState<'all' | AbroadOriginCountry>('all');
  const [abroadAdBanner, setAbroadAdBanner] = useState<AdCampaign | null>(null);
  const [abroadBoostMap, setAbroadBoostMap] = useState<Map<string, BoostRequest>>(new Map());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paramCountry = (params.get('country') || params.get('origin') || '').trim();
    if ((ABROAD_ORIGIN_COUNTRIES as readonly string[]).includes(paramCountry)) {
      setOriginFilter(paramCountry as AbroadOriginCountry);
    }
  }, []);

  useEffect(() => {
    const qs = originFilter !== 'all' ? `?origin=${encodeURIComponent(originFilter)}` : '';
    fetch(`/api/abroad/requests${qs}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { featureEnabled: true, requests: [] }))
      .then((d) => {
        setFeatureEnabled(d.featureEnabled !== false);
        setRequests(d.requests ?? []);
      });
    const adQs = new URLSearchParams({ surface: 'abroad' });
    if (originFilter !== 'all') adQs.set('originCountry', originFilter);
    fetch(`/api/advertising/placements?${adQs.toString()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (!d) return;
        setAbroadAdBanner(d.banners?.request_from_abroad?.[0] ?? null);
        const list = (d.boosts?.abroadRequestBoosts ?? []) as BoostRequest[];
        setAbroadBoostMap(new Map(list.map((b) => [b.targetId, b])));
      })
      .catch(() => {});
  }, [originFilter]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
            <Plane className="h-3.5 w-3.5" />
            UK, United States &amp; China to Nigeria
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">Abroad Requests ({requests.length})</h1>
        </div>
        <Link
          href="/abroad"
          className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white"
        >
          + Request from Abroad
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOriginFilter('all')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
            originFilter === 'all'
              ? 'bg-brand-600 text-white'
              : 'border border-surface-border bg-white text-ink-muted hover:text-ink'
          }`}
        >
          All Origins
        </button>
        {ABROAD_ORIGIN_COUNTRIES.map((country) => (
          <button
            key={country}
            type="button"
            onClick={() => setOriginFilter(country)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              originFilter === country
                ? 'bg-brand-600 text-white'
                : 'border border-surface-border bg-white text-ink-muted hover:text-ink'
            }`}
          >
            {country} → Nigeria
          </button>
        ))}
      </div>

      {!featureEnabled && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
          Marketly Abroad is currently disabled by administrator setting (`MARKETLY_ENABLE_ABROAD=false`).
        </div>
      )}

      <SponsorBannerSlot campaign={abroadAdBanner} placementSlug="request_from_abroad" />

      {requests.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center text-sm text-ink-muted">
          No abroad product requests found for this origin filter.
        </div>
      ) : (
        <div className="space-y-3">
          {[...requests.filter((r) => abroadBoostMap.has(r.id)), ...requests.filter((r) => !abroadBoostMap.has(r.id))].map(
            (r) => {
              const b = abroadBoostMap.get(r.id);
              return (
                <Link
                  key={r.id}
                  href={b ? `/abroad/requests/${r.id}?from_boost=${b.id}` : `/abroad/requests/${r.id}`}
                  className="block rounded-3xl border border-surface-border bg-white p-5 shadow-card transition hover:border-brand-300"
                >
                  {b && <BoostImpressionMarker boostId={b.id} placementSlug="request_from_abroad" />}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {b && (
                          <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                            Sponsored
                          </span>
                        )}
                        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-800">
                          {r.purchaseCountry} → Nigeria
                        </span>
                        <p className="font-display text-base font-bold text-ink">{r.productName}</p>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {r.brand} {r.model} • Qty: {r.quantity ?? 1} • Max Budget: {formatNaira(r.maxBudgetNgn)} • Deliver to {r.destinationCity}, {r.destinationState}
                      </p>
                    </div>
                    <div className="text-right text-xs">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-bold uppercase text-indigo-800">
                        {r.status}
                      </span>
                      <p className="mt-1 text-ink-subtle">{formatRelativeTime(r.createdAt)}</p>
                    </div>
                  </div>
                </Link>
              );
            }
          )}
        </div>
      )}
    </div>
  );
}
