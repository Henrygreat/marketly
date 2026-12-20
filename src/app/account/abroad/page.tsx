'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ABROAD_ORIGIN_COUNTRIES, type AbroadOriginCountry } from '@/lib/abroad';
import { formatNaira } from '@/lib/format';
import type { AbroadRequest } from '@/lib/server/domains/abroad';

export default function AccountAbroadPage() {
  const [requests, setRequests] = useState<AbroadRequest[]>([]);
  const [originFilter, setOriginFilter] = useState<'all' | AbroadOriginCountry>('all');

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
            <Link key={r.id} href={`/abroad/requests/${r.id}`} className="flex items-center justify-between rounded-2xl border border-surface-border bg-white p-4 text-xs shadow-card">
              <div>
                <p className="font-bold text-ink">
                  {r.productName} ({r.purchaseCountry} → Nigeria)
                </p>
                <p className="text-ink-muted">
                  Qty: {r.quantity ?? 1} • Budget: {formatNaira(r.maxBudgetNgn)} • Deliver to {r.destinationCity}, {r.destinationState}
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-bold text-indigo-800">{r.status}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
