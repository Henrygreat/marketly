'use client';

import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { ABROAD_ORIGIN_COUNTRIES, type AbroadOriginCountry } from '@/lib/abroad';
import type { OverseasAgentProfile } from '@/lib/server/domains/abroad';

export default function PurchasingAgentAccountPage() {
  const [myAgents, setMyAgents] = useState<OverseasAgentProfile[]>([]);
  const [companyOrAgentName, setCompanyOrAgentName] = useState('');
  const [baseCountry, setBaseCountry] = useState<AbroadOriginCountry>('United Kingdom');
  const [baseCity, setBaseCity] = useState('London');
  const [ukCompanyOrIdRef, setUkCompanyOrIdRef] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [feeStructure, setFeeStructure] = useState('5% sourcing fee + flat inspection');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/abroad/agents?scope=mine', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { agents: [] }))
      .then((d) => setMyAgents(d.agents ?? []));
  }, []);

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/abroad/agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'apply',
        companyOrAgentName,
        baseCountry,
        baseCity,
        ukCompanyOrIdRef,
        bankAccountNumber,
        specialityCategories: ['Phones & Electronics', 'Laptops', 'Luxury Goods'],
        feeStructure,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setNotice(d.error || 'Application failed.');
      return;
    }
    setNotice(`Application submitted (${d.agent.status}). Pending Verification Officer review.`);
    setMyAgents([d.agent]);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="font-display text-2xl font-bold text-ink">Overseas Purchasing Agent Portal</h1>
      {notice && <div className="rounded-2xl border border-brand-200 bg-brand-50 p-3 text-xs font-semibold text-brand-800">{notice}</div>}

      {myAgents.map((a) => (
        <div key={a.id} className="rounded-2xl border border-surface-border bg-white p-5 text-xs shadow-card">
          <div className="flex items-center justify-between">
            <span className="font-bold text-ink">{a.companyOrAgentName} ({a.baseCity}, {a.baseCountry})</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 font-bold text-indigo-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              {a.status}
            </span>
          </div>
          <p className="mt-1 text-ink-muted">Reg Ref: {a.ukCompanyOrIdRef} • Fee: {a.feeStructure}</p>
        </div>
      ))}

      <form onSubmit={apply} className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card text-sm">
        <h2 className="font-display text-lg font-bold text-ink">Apply as an Approved Overseas Purchasing Agent</h2>
        <input type="text" required value={companyOrAgentName} onChange={(e) => setCompanyOrAgentName(e.target.value)} placeholder="Registered Agent / Business Name" className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            value={baseCountry}
            onChange={(e) => {
              const next = e.target.value as AbroadOriginCountry;
              setBaseCountry(next);
              setBaseCity(next === 'United Kingdom' ? 'London' : next === 'United States' ? 'New York' : 'Guangzhou');
            }}
            className="h-10 rounded-xl border border-surface-border bg-surface px-3"
          >
            {ABROAD_ORIGIN_COUNTRIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input type="text" required value={baseCity} onChange={(e) => setBaseCity(e.target.value)} placeholder="Operating City (e.g. London, Houston, Guangzhou)" className="h-10 rounded-xl border border-surface-border bg-surface px-3" />
          <input type="text" required value={ukCompanyOrIdRef} onChange={(e) => setUkCompanyOrIdRef(e.target.value)} placeholder="Business / Tax / ID Registration Ref" className="h-10 rounded-xl border border-surface-border bg-surface px-3" />
        </div>
        <input type="text" required value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} placeholder="Payout Bank / Account Number" className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3" />
        <input type="text" required value={feeStructure} onChange={(e) => setFeeStructure(e.target.value)} placeholder="Fee structure" className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3" />
        <button type="submit" className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white">
          Submit Overseas Agent Application
        </button>
      </form>
    </div>
  );
}
