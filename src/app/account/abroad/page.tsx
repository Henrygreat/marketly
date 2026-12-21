'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { BoostPostModal } from '@/components/BoostPostModal';
import { OwnerBoostPanel } from '@/components/OwnerBoostPanel';
import { ABROAD_ORIGIN_COUNTRIES, type AbroadOriginCountry } from '@/lib/abroad';
import { formatNaira } from '@/lib/format';
import type { AbroadRequest } from '@/lib/server/domains/abroad';

export default function AccountAbroadPage() {
  const [requests, setRequests] = useState<AbroadRequest[]>([]);
  const [originFilter, setOriginFilter] = useState<'all' | AbroadOriginCountry>('all');
  const [boostTarget, setBoostTarget] = useState<{ id: string; title: string } | null>(null);
  const [boostRefreshKey, setBoostRefreshKey] = useState(0);

  useEffect(() => {
    const qs = originFilter !== 'all' ? `&origin=${encodeURIComponent(originFilter)}` : '';
    fetch(`/api/abroad/requests?mine=1${qs}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { requests: [] }))
      .then((d) => setRequests(d.requests ?? []));
  }, [originFilter]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">My Marketly Abroad Requests</h1>
        <Link href="/abroad" className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white">
          + Request from Abroad
        </Link>
      </div>

      <OwnerBoostPanel refreshKey={boostRefreshKey} />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setOriginFilter('all')}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            originFilter === 'all'
              ? 'bg-brand-600 text-white'
              : 'border border-surface-border bg-white text-ink-muted'
          }`}
        >
          All Origins
        </button>
        {ABROAD_ORIGIN_COUNTRIES.map((country) => (
          <button
            key={country}
            type="button"
            onClick={() => setOriginFilter(country)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              originFilter === country
                ? 'bg-brand-600 text-white'
                : 'border border-surface-border bg-white text-ink-muted'
            }`}
          >
            {country}
          </button>
        ))}
      </div>

      {requests.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center text-sm text-ink-muted">
          You have not posted any abroad sourcing requests for this filter yet.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-white p-4 text-xs shadow-card">
              <Link href={`/abroad/requests/${r.id}`} className="min-w-0 flex-1">
                <p className="font-bold text-ink hover:underline">
                  {r.productName} ({r.purchaseCountry} → Nigeria)
                </p>
                <p className="text-ink-muted">
                  Qty: {r.quantity ?? 1} • Budget: {formatNaira(r.maxBudgetNgn)} • Deliver to {r.destinationCity}, {r.destinationState}
                </p>
              </Link>
              <div className="flex items-center gap-2">
                {['OPEN', 'QUOTING'].includes(r.status) && (
                  <button
                    type="button"
                    onClick={() => setBoostTarget({ id: r.id, title: r.productName })}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-accent-200 bg-accent-50 px-3 font-semibold text-accent-800 hover:bg-accent-100"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Boost this request
                  </button>
                )}
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-bold text-indigo-800">{r.status}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {boostTarget && (
        <BoostPostModal
          open={Boolean(boostTarget)}
          onClose={() => setBoostTarget(null)}
          targetType="ABROAD_REQUEST"
          targetId={boostTarget.id}
          targetTitle={boostTarget.title}
          onSubmitted={() => setBoostRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
}
