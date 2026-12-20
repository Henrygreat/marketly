'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatNaira } from '@/lib/format';
import type { AbroadRequest } from '@/lib/server/domains/abroad';

export default function AccountAbroadPage() {
  const [requests, setRequests] = useState<AbroadRequest[]>([]);

  useEffect(() => {
    fetch('/api/abroad/requests?mine=1', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { requests: [] }))
      .then((d) => setRequests(d.requests ?? []));
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold text-ink">My Marketly Abroad Requests</h1>
        <Link href="/abroad/post" className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white">
          + New UK Request
        </Link>
      </div>
      {requests.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center text-sm text-ink-muted">
          You have not posted any UK sourcing requests yet.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <Link key={r.id} href={`/abroad/requests/${r.id}`} className="flex items-center justify-between rounded-2xl border border-surface-border bg-white p-4 text-xs shadow-card">
              <div>
                <p className="font-bold text-ink">{r.productName}</p>
                <p className="text-ink-muted">Budget: {formatNaira(r.maxBudgetNgn)}</p>
              </div>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-bold text-indigo-800">{r.status}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
