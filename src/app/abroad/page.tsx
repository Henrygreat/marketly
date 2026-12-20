'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plane, ShieldCheck } from 'lucide-react';
import { ABROAD_CORRIDOR_NOTE, ABROAD_CUSTOMS_DISCLAIMER } from '@/lib/abroad';
import type { OverseasAgentProfile } from '@/lib/server/domains/abroad';

export default function AbroadHubPage() {
  const [featureEnabled, setFeatureEnabled] = useState(false);
  const [agents, setAgents] = useState<OverseasAgentProfile[]>([]);

  useEffect(() => {
    fetch('/api/abroad/requests', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { featureEnabled: false }))
      .then((d) => setFeatureEnabled(Boolean(d.featureEnabled)));
    fetch('/api/abroad/agents?scope=public', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { agents: [] }))
      .then((d) => setAgents(d.agents ?? []));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-br from-indigo-700 to-brand-800 p-6 text-white shadow-card">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
            <Plane className="h-3.5 w-3.5" />
            Marketly Abroad • UK to Nigeria
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">
            Request Verified UK Products Through Approved Purchasing Agents
          </h1>
          <p className="mt-1 text-sm text-white/85">{ABROAD_CORRIDOR_NOTE}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/abroad/post"
            className="inline-flex h-10 items-center rounded-xl bg-accent-500 px-4 text-xs font-bold text-white"
          >
            Request UK Product
          </Link>
          <Link
            href="/abroad/requests"
            className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-xs font-bold text-indigo-900"
          >
            Browse Abroad Requests
          </Link>
          <Link
            href="/account/purchasing-agent"
            className="inline-flex h-10 items-center rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-semibold text-white"
          >
            UK Purchasing Agent Portal
          </Link>
        </div>
      </div>

      {!featureEnabled && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-950">
          Feature Flag Status: <strong>DISABLED</strong> (`MARKETLY_ENABLE_ABROAD=false`). Submissions stay locked until operations and customs compliance approvals are enabled.
        </div>
      )}

      <div className="rounded-2xl border border-surface-border bg-white p-4 text-xs text-ink-muted shadow-card">
        <strong className="text-ink">Customs Notice:</strong> {ABROAD_CUSTOMS_DISCLAIMER}
      </div>

      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Approved UK Purchasing Agents ({agents.length})
        </h2>
        {agents.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No approved UK agents listed yet. Professional UK sourcing companies can apply via the Purchasing Agent Portal.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {agents.map((a) => (
              <div key={a.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-ink">{a.companyOrAgentName}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 font-bold text-indigo-800">
                    <ShieldCheck className="h-3 w-3" />
                    Approved Agent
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
    </div>
  );
}
