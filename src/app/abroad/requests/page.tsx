'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plane } from 'lucide-react';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { AbroadRequest } from '@/lib/server/domains/abroad';

export default function AbroadRequestsPage() {
  const [requests, setRequests] = useState<AbroadRequest[]>([]);
  const [featureEnabled, setFeatureEnabled] = useState(false);

  useEffect(() => {
    fetch('/api/abroad/requests', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { featureEnabled: false, requests: [] }))
      .then((d) => {
        setFeatureEnabled(Boolean(d.featureEnabled));
        setRequests(d.requests ?? []);
      });
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
            <Plane className="h-3.5 w-3.5" />
            UK-to-Nigeria Product Requests
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">Abroad Requests ({requests.length})</h1>
        </div>
        <Link
          href="/abroad/post"
          className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white"
        >
          + Request UK Product
        </Link>
      </div>

      {!featureEnabled && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
          Marketly Abroad is currently feature-flagged off (`MARKETLY_ENABLE_ABROAD=false`).
        </div>
      )}

      {requests.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center text-sm text-ink-muted">
          No UK product requests posted yet.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <Link
              key={r.id}
              href={`/abroad/requests/${r.id}`}
              className="block rounded-3xl border border-surface-border bg-white p-5 shadow-card transition hover:border-brand-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-display text-base font-bold text-ink">{r.productName}</p>
                  <p className="text-xs text-ink-muted">
                    {r.brand} {r.model} • Max Budget: {formatNaira(r.maxBudgetNgn)} • To {r.destinationCity}, {r.destinationState}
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
          ))}
        </div>
      )}
    </div>
  );
}
