'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Plane, Trash2 } from 'lucide-react';
import {
  ABROAD_CUSTOMS_DISCLAIMER,
  ABROAD_ORIGIN_COUNTRIES,
  ABROAD_ORIGIN_META,
  type AbroadOriginCountry,
} from '@/lib/abroad';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';

export function AbroadRequestForm({
  defaultOrigin = 'United Kingdom',
  onCreated,
}: {
  defaultOrigin?: AbroadOriginCountry;
  onCreated?: (id: string) => void;
}) {
  const router = useRouter();
  const [purchaseCountry, setPurchaseCountry] = useState<AbroadOriginCountry>(defaultOrigin);
  const [productName, setProductName] = useState('');
  const [productUrl, setProductUrl] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [specifications, setSpecifications] = useState('');
  const [itemCategory, setItemCategory] = useState('Phones & Electronics');
  const [condition, setCondition] = useState<'brand_new' | 'refurbished' | 'used_grade_a'>('brand_new');
  const [maxBudgetNgn, setMaxBudgetNgn] = useState('');
  const [stateName, setStateName] = useState('Lagos');
  const [city, setCity] = useState('Ikeja');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not upload item photo.');
      setPhotos((prev) => [...prev, data.url].slice(0, 6));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/abroad/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purchaseCountry,
          productName,
          productUrl: productUrl.trim() || undefined,
          photos,
          quantity: Math.max(1, Number(quantity) || 1),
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
        if (res.status === 401) {
          router.push('/account?next=/abroad');
          return;
        }
        throw new Error(d.error || `Could not post ${purchaseCountry}-to-Nigeria request.`);
      }
      if (onCreated) {
        onCreated(d.request.id);
      } else {
        router.push(`/abroad/requests/${d.request.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post buying request.');
    } finally {
      setSubmitting(false);
    }
  }

  const cities = NIGERIA_LOCATIONS.find((s) => s.state === stateName)?.cities ?? ['Ikeja'];
  const meta = ABROAD_ORIGIN_META[purchaseCountry];

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
            <Plane className="h-3.5 w-3.5" />
            {purchaseCountry} → Nigeria Sourcing
          </span>
          <h2 className="mt-2 font-display text-xl font-bold text-ink">
            Request an Item from Abroad
          </h2>
          <p className="text-xs text-ink-muted">
            Get help buying items from the UK, USA or China and delivered to your city in Nigeria.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      <div>
        <label className="mb-1.5 block text-xs font-bold text-ink">Purchase Origin Country *</label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {ABROAD_ORIGIN_COUNTRIES.map((country) => {
            const active = purchaseCountry === country;
            return (
              <button
                key={country}
                type="button"
                onClick={() => setPurchaseCountry(country)}
                className={`rounded-2xl border px-3.5 py-2.5 text-left text-xs transition ${
                  active
                    ? 'border-brand-600 bg-brand-50 font-bold text-brand-900 ring-1 ring-brand-600'
                    : 'border-surface-border bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                <span className="block font-bold text-ink">{country}</span>
                <span className="text-[11px] text-ink-muted">
                  {ABROAD_ORIGIN_META[country].shortLabel} → Nigeria
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-bold text-ink">Item Name *</label>
        <input
          type="text"
          required
          value={productName}
          onChange={(e) => setProductName(e.target.value)}
          placeholder={`e.g. Apple iPhone 15 Pro 256GB (${meta.shortLabel})`}
          className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">
            Product Link (optional)
          </label>
          <input
            type="url"
            value={productUrl}
            onChange={(e) => setProductUrl(e.target.value)}
            placeholder={meta.retailHint}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">
            Product Photo (optional)
          </label>
          <div className="flex items-center gap-2">
            <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-surface-border bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted">
              <ImagePlus className="h-4 w-4 text-brand-600" />
              {uploadingPhoto ? 'Uploading...' : 'Attach Photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoUpload}
                className="sr-only"
              />
            </label>
            <span className="text-[11px] text-ink-muted">{photos.length}/6 attached</span>
          </div>
        </div>
      </div>

      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((url) => (
            <div
              key={url}
              className="relative h-16 w-16 overflow-hidden rounded-xl border border-surface-border bg-surface"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="Requested item" className="h-full w-full object-cover" />
              <button
                type="button"
                aria-label="Remove item photo"
                onClick={() => setPhotos((prev) => prev.filter((p) => p !== url))}
                className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-red-700 shadow"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Quantity *</label>
          <input
            type="number"
            min={1}
            max={1000}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Max Budget (₦) *</label>
          <input
            type="number"
            required
            min={1000}
            value={maxBudgetNgn}
            onChange={(e) => setMaxBudgetNgn(e.target.value)}
            placeholder="e.g. 1200000"
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Condition</label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as 'brand_new' | 'refurbished' | 'used_grade_a')}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            <option value="brand_new">Brand New Sealed</option>
            <option value="refurbished">Manufacturer Refurbished</option>
            <option value="used_grade_a">Grade A Used</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Category</label>
          <input
            type="text"
            required
            value={itemCategory}
            onChange={(e) => setItemCategory(e.target.value)}
            placeholder="Category"
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Delivery State (Nigeria) *</label>
          <select
            value={stateName}
            onChange={(e) => {
              setStateName(e.target.value);
              setCity(NIGERIA_LOCATIONS.find((s) => s.state === e.target.value)?.cities[0] ?? 'City');
            }}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            {NIGERIA_LOCATIONS.map((s) => (
              <option key={s.state} value={s.state}>
                {s.state}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Delivery City in Nigeria *</label>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          type="text"
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
          placeholder="Brand (optional)"
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        />
        <input
          type="text"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder="Model / Storage / Size (optional)"
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        />
      </div>

      <textarea
        rows={3}
        value={specifications}
        onChange={(e) => setSpecifications(e.target.value)}
        placeholder="Exact colour, voltage/plug spec, network unlock, or inspection notes..."
        className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
      />

      <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{ABROAD_CUSTOMS_DISCLAIMER}</p>

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {submitting ? 'Submitting...' : `Submit ${meta.shortLabel}-to-Nigeria Request`}
      </button>
    </form>
  );
}
