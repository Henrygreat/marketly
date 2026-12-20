'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plane } from 'lucide-react';
import { ABROAD_CUSTOMS_DISCLAIMER } from '@/lib/abroad';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';

export default function AbroadPostPage() {
  const router = useRouter();
  const [productName, setProductName] = useState('');
  const [productUrl, setProductUrl] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [specifications, setSpecifications] = useState('');
  const [itemCategory, setItemCategory] = useState('Phones & Electronics');
  const [condition, setCondition] = useState<'brand_new' | 'refurbished' | 'used_grade_a'>('brand_new');
  const [maxBudgetNgn, setMaxBudgetNgn] = useState('');
  const [stateName, setStateName] = useState('Lagos');
  const [city, setCity] = useState('Ikeja');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch('/api/abroad/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productName,
        productUrl,
        brand,
        model,
        specifications,
        itemCategory,
        condition,
        maxBudgetNgn: Number(maxBudgetNgn),
        destinationState: stateName,
        destinationCity: city,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Could not post UK-to-Nigeria request.');
      return;
    }
    router.push(`/abroad/requests/${d.request.id}`);
  }

  const cities = NIGERIA_LOCATIONS.find((s) => s.state === stateName)?.cities ?? ['Ikeja'];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
          <Plane className="h-3.5 w-3.5" />
          UK-to-Nigeria Sourcing
        </span>
        <h1 className="mt-2 font-display text-2xl font-bold text-ink">Request a Product from the UK</h1>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <input type="text" required value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Product Name (e.g. iPhone 15 Pro 256GB UK Unlocked)" className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm" />
        <input type="url" value={productUrl} onChange={(e) => setProductUrl(e.target.value)} placeholder="UK Retail Link (Apple UK, John Lewis, Amazon UK, Currys...)" className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input type="text" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Brand" className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm" />
          <input type="text" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model / Storage" className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm" />
          <select value={condition} onChange={(e) => setCondition(e.target.value as 'brand_new' | 'refurbished' | 'used_grade_a')} className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm">
            <option value="brand_new">Brand New Sealed</option>
            <option value="refurbished">UK Manufacturer Refurbished</option>
            <option value="used_grade_a">Grade A UK Used</option>
          </select>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input type="text" value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} placeholder="Category" className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm" />
          <input type="number" required value={maxBudgetNgn} onChange={(e) => setMaxBudgetNgn(e.target.value)} placeholder="Max Budget (₦)" className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm" />
          <select value={stateName} onChange={(e) => { setStateName(e.target.value); setCity(NIGERIA_LOCATIONS.find((s) => s.state === e.target.value)?.cities[0] ?? 'City'); }} className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm">
            {NIGERIA_LOCATIONS.map((s) => <option key={s.state} value={s.state}>{s.state}</option>)}
          </select>
        </div>
        <select value={city} onChange={(e) => setCity(e.target.value)} className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm">
          {cities.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <textarea rows={3} value={specifications} onChange={(e) => setSpecifications(e.target.value)} placeholder="Exact colour, UK plug type, network unlock, or warranty requirements..." className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm" />
        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{ABROAD_CUSTOMS_DISCLAIMER}</p>
        <button type="submit" className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white">
          Submit UK Sourcing Request
        </button>
      </form>
    </div>
  );
}
