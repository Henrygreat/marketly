'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plane, ShieldCheck } from 'lucide-react';
import type { AdCampaign, BoostRequest } from '@/lib/advertising';
import { AbroadRequestForm } from '@/components/AbroadRequestForm';
import { BoostImpressionMarker, SponsorBannerSlot } from '@/components/AdPlacementWidgets';
import {
  ABROAD_CORRIDOR_NOTE,
  ABROAD_CUSTOMS_DISCLAIMER,
  ABROAD_ORIGIN_COUNTRIES,
  type AbroadOriginCountry,
} from '@/lib/abroad';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { AbroadRequest, OverseasAgentProfile } from '@/lib/server/domains/abroad';

export default function AbroadHubPage() {
  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [originFilter, setOriginFilter] = useState<'all' | AbroadOriginCountry>('all');
  const [agents, setAgents] = useState<OverseasAgentProfile[]>([]);
  const [requests, setRequests] = useState<AbroadRequest[]>([]);
  const [abroadAdBanner, setAbroadAdBanner] = useState<AdCampaign | null>(null);
  const [abroadBoostMap, setAbroadBoostMap] = useState<Map<string, BoostRequest>>(new Map());

  useEffect(() => {
    const qs = originFilter !== 'all' ? `?origin=${encodeURIComponent(originFilter)}` : '';
    fetch(`/api/abroad/requests${qs}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { featureEnabled: true, requests: [] }))
      .then((d) => {
        setFeatureEnabled(d.featureEnabled !== false);
        setRequests(d.requests ?? []);
      });
    fetch('/api/abroad/agents?scope=public', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { agents: [] }))
      .then((d) => setAgents(d.agents ?? []));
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

  const filteredAgents =
    originFilter === 'all' ? agents : agents.filter((a) => a.baseCountry === originFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-br from-indigo-700 to-brand-800 p-6 text-white shadow-card">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
            <Plane className="h-3.5 w-3.5" />
            Request from Abroad • UK, USA &amp; China to Nigeria
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">
            Buy Products from the UK, United States or China Safely
          </h1>
          <p className="mt-1 text-sm text-white/85">{ABROAD_CORRIDOR_NOTE}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/abroad/requests"
            className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-xs font-bold text-indigo-900"
          >
            Browse Abroad Requests ({requests.length})
          </Link>
          <Link
            href="/account/abroad"
            className="inline-flex h-10 items-center rounded-xl bg-accent-500 px-4 text-xs font-bold text-white"
          >
            My Abroad Requests
          </Link>
          <Link
            href="/account/purchasing-agent"
            className="inline-flex h-10 items-center rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-semibold text-white"
          >
            Purchasing Agent Portal
          </Link>
        </div>
      </div>

      {!featureEnabled && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-950">
          Marketly Abroad sourcing is currently disabled by administrator configuration (`MARKETLY_ENABLE_ABROAD=false`).
        </div>
      )}

      <SponsorBannerSlot campaign={abroadAdBanner} placementSlug="request_from_abroad" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <AbroadRequestForm />
        </div>

        <div className="space-y-5 lg:col-span-5">
          <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-ink">Filter by Origin Route</h2>
              <Link href="/abroad/requests" className="text-xs font-bold text-brand-700 hover:underline">
                View all →
              </Link>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setOriginFilter('all')}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  originFilter === 'all'
                    ? 'bg-brand-600 text-white'
                    : 'border border-surface-border bg-surface text-ink-muted'
                }`}
              >
                All Origins
              </button>
              {ABROAD_ORIGIN_COUNTRIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setOriginFilter(c)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    originFilter === c
                      ? 'bg-brand-600 text-white'
                      : 'border border-surface-border bg-surface text-ink-muted'
                  }`}
                >
                  {c} → Nigeria
                </button>
              ))}
            </div>

            {requests.length === 0 ? (
              <p className="rounded-2xl bg-surface p-4 text-xs text-ink-muted">
                No open requests on this route yet. Submit one using the form.
              </p>
            ) : (
              <div className="space-y-2">
                {[...requests.filter((r) => abroadBoostMap.has(r.id)), ...requests.filter((r) => !abroadBoostMap.has(r.id))]
                  .slice(0, 5)
                  .map((r) => {
                    const b = abroadBoostMap.get(r.id);
                    return (
                      <Link
                        key={r.id}
                        href={b ? `/abroad/requests/${r.id}?from_boost=${b.id}` : `/abroad/requests/${r.id}`}
                        className="block rounded-2xl border border-surface-border bg-surface p-3 text-xs transition hover:border-brand-300"
                      >
                        {b && <BoostImpressionMarker boostId={b.id} placementSlug="request_from_abroad" />}
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-ink">{r.productName}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            {b && (
                              <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                                Sponsored
                              </span>
                            )}
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-800">
                              {r.purchaseCountry}
                            </span>
                          </div>
                        </div>
                        <p className="mt-1 text-ink-muted">
                          Qty {r.quantity ?? 1} • Budget {formatNaira(r.maxBudgetNgn)} • {r.destinationCity}, {r.destinationState} • {formatRelativeTime(r.createdAt)}
                        </p>
                      </Link>
                    );
                  })}
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
            <h2 className="font-display text-base font-bold text-ink">
              Approved Purchasing Agents ({filteredAgents.length})
            </h2>
            {filteredAgents.length === 0 ? (
              <p className="text-xs text-ink-muted">
                No approved agents listed on this origin route yet. Professional buyers in the UK, USA or China can apply via the Purchasing Agent Portal.
              </p>
            ) : (
              <div className="space-y-2">
                {filteredAgents.map((a) => (
                  <div key={a.id} className="rounded-2xl border border-surface-border bg-surface p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-ink">{a.companyOrAgentName}</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 font-bold text-indigo-800">
                        <ShieldCheck className="h-3 w-3" />
                        {a.baseCountry}
                      </span>
                    </div>
                    <p className="mt-1 text-ink-muted">
                      {a.baseCity}, {a.baseCountry} • {a.feeStructure}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="rounded-2xl border border-surface-border bg-white p-4 text-xs text-ink-muted shadow-card">
            <strong className="text-ink">Customs Notice:</strong> {ABROAD_CUSTOMS_DISCLAIMER}
          </div>
        </div>
      </div>
    </div>
  );
}
