'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  ImagePlus,
  MapPin,
  MoveLeft,
  MoveRight,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CATEGORIES, CATEGORY_MAP, CONDITION_LABELS } from '@/lib/categories';
import { formatNaira } from '@/lib/format';
import { ALL_STATES, getCitiesForState } from '@/lib/nigeria';
import { hasPermission } from '@/lib/rbac';
import type { CategorySlug, Listing, ListingCondition, ListingPhoto } from '@/lib/types';
import { useAuth } from './AuthProvider';
import { CategoryIcon } from './CategoryIcon';

const SAMPLE_PHOTOS: Record<CategorySlug, string> = {
  phones: '/seed/iphone-14-pro.svg',
  electronics: '/seed/macbook-pro.svg',
  vehicles: '/seed/toyota-corolla.svg',
  vehicle_parts: '/seed/toyota-corolla.svg',
  property: '/seed/abuja-flat.svg',
  furniture: '/seed/sofa.svg',
  fashion: '/seed/sneakers.svg',
  health_beauty: '/seed/sneakers.svg',
  babies_kids: '/seed/sofa.svg',
  agriculture: '/seed/power-station.svg',
  commercial_equipment: '/seed/ac-service.svg',
  jobs: '/seed/macbook-pro.svg',
  services: '/seed/ac-service.svg',
  other: '/seed/power-station.svg',
};

export function ListingForm({ existing }: { existing?: Listing }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [category, setCategory] = useState<CategorySlug>(existing?.category ?? 'phones');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [condition, setCondition] = useState<ListingCondition>(
    existing?.condition ?? 'nigerian_used'
  );
  const [attributes, setAttributes] = useState<Record<string, string>>(
    existing
      ? Object.fromEntries(
          Object.entries(existing.attributes).map(([k, v]) => [k, v === null ? '' : String(v)])
        )
      : {}
  );

  const [photos, setPhotos] = useState<ListingPhoto[]>(existing?.photos ?? []);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [priceNgn, setPriceNgn] = useState(existing ? String(existing.priceNgn) : '');
  const [minOfferNgn, setMinOfferNgn] = useState(
    existing?.minOfferNgn ? String(existing.minOfferNgn) : ''
  );
  const [isNegotiable, setIsNegotiable] = useState(existing?.isNegotiable ?? true);
  const [stateVal, setStateVal] = useState(existing?.state ?? user?.state ?? 'Lagos');
  const [cityVal, setCityVal] = useState(existing?.city ?? user?.city ?? 'Ikeja');
  const [areaVal, setAreaVal] = useState(existing?.area ?? user?.area ?? '');
  const [isPromoted, setIsPromoted] = useState(existing?.isPromoted ?? false);

  // AI-assisted grounded drafting
  const [aiNotes, setAiNotes] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<{
    suggestedTitle: string;
    suggestedCategory: CategorySlug;
    suggestedDescription: string;
    groundedNotice: string;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categoryDef = CATEGORY_MAP[category];
  const cities = useMemo(() => getCitiesForState(stateVal), [stateVal]);

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <h1 className="font-display text-2xl font-bold text-ink">Sign in to post on Marketly</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Create a free account or use a demo Nigerian seller account to publish listings and chat
          with buyers.
        </p>
        <Link
          href="/account"
          className="mt-5 inline-flex h-11 items-center justify-center rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  function handleCategoryChange(nextCat: CategorySlug) {
    setCategory(nextCat);
    const def = CATEGORY_MAP[nextCat];
    if (!def.supportsCondition) {
      setCondition('not_applicable');
    } else if (condition === 'not_applicable') {
      setCondition('nigerian_used');
    }
    setAttributes({});
  }

  async function compressImageForMobile(file: File): Promise<File> {
    if (file.type === 'image/svg+xml' || typeof window === 'undefined') return file;
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.82)
      );
      if (!blob) return file;
      const nextName = file.name.replace(/\.[^.]+$/, '') + '.webp';
      return new File([blob], nextName, { type: 'image/webp' });
    } catch {
      return file;
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      for (const rawFile of Array.from(files)) {
        const optimized = await compressImageForMobile(rawFile);
        const fd = new FormData();
        fd.append('file', optimized);
        const res = await fetch('/api/uploads', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed.');
        setPhotos((prev) => [
          ...prev,
          { id: data.id, url: data.url, caption: rawFile.name, order: prev.length },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload photo.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  function addSampleCategoryPhoto() {
    const url = SAMPLE_PHOTOS[category];
    setPhotos((prev) => [
      ...prev,
      {
        id: `sample-${Date.now()}`,
        url,
        caption: `${categoryDef.shortLabel} photo`,
        order: prev.length,
      },
    ]);
  }

  function movePhoto(index: number, direction: -1 | 1) {
    setPhotos((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy.map((p, i) => ({ ...p, order: i }));
    });
  }

  function removePhoto(index: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== index).map((p, i) => ({ ...p, order: i })));
  }

  async function handleRequestAiAssist() {
    setAiLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: aiNotes || description || title,
          photoNames: photos.map((p) => p.caption || ''),
          category,
          condition,
          state: stateVal,
          city: cityVal,
          attributes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assistant unavailable.');
      setAiSuggestion(data.suggestion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not draft suggestion.');
    } finally {
      setAiLoading(false);
    }
  }

  function applyAiSuggestion() {
    if (!aiSuggestion) return;
    setCategory(aiSuggestion.suggestedCategory);
    setTitle(aiSuggestion.suggestedTitle);
    setDescription(aiSuggestion.suggestedDescription);
    setAiSuggestion(null);
  }

  async function handleSubmit(status: 'draft' | 'active') {
    setError(null);
    const parsedPrice = Number(priceNgn);
    if (title.trim().length < 4) {
      setError('Enter a listing title of at least 4 characters.');
      setStep(1);
      return;
    }
    if (description.trim().length < 10) {
      setError('Enter a description of at least 10 characters.');
      setStep(1);
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || priceNgn === '') {
      setError('Enter a valid price in Nigerian Naira (₦).');
      setStep(3);
      return;
    }
    if (!areaVal.trim()) {
      setError('Enter your approximate area (e.g. Ikeja GRA, Wuse Zone 4).');
      setStep(3);
      return;
    }

    setSubmitting(true);
    try {
      const finalPhotos =
        photos.length > 0
          ? photos
          : [
              {
                id: `auto-${Date.now()}`,
                url: SAMPLE_PHOTOS[category],
                caption: categoryDef.shortLabel,
                order: 0,
              },
            ];

      const payload = {
        title: title.trim(),
        description: description.trim(),
        category,
        condition,
        priceNgn: parsedPrice,
        minOfferNgn: isNegotiable && minOfferNgn ? Number(minOfferNgn) : null,
        isNegotiable,
        state: stateVal,
        city: cityVal,
        area: areaVal.trim(),
        attributes,
        photos: finalPhotos,
        status,
        isPromoted,
      };

      const res = await fetch(existing ? `/api/listings/${existing.id}` : '/api/listings', {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save listing.');

      if (status === 'draft') {
        router.push('/account');
      } else {
        router.push(`/listings/${data.listing.id}`);
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save listing.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
            {existing ? 'Edit Listing' : 'Post on Marketly'}
          </h1>
          <p className="text-sm text-ink-muted">
            Fast mobile-friendly posting in 4 steps. Save a draft anytime.
          </p>
        </div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
          Step {step} of 4
        </span>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-4 gap-2">
        {[
          { n: 1, label: 'Category & Info' },
          { n: 2, label: 'Photos' },
          { n: 3, label: 'Price & Area' },
          { n: 4, label: 'Preview' },
        ].map((item) => (
          <button
            key={item.n}
            type="button"
            onClick={() => setStep(item.n as 1 | 2 | 3 | 4)}
            className={`rounded-xl border px-2 py-2.5 text-center text-xs font-semibold transition ${
              step === item.n
                ? 'border-brand-600 bg-brand-600 text-white'
                : step > item.n
                  ? 'border-brand-200 bg-brand-50 text-brand-800'
                  : 'border-surface-border bg-white text-ink-muted'
            }`}
          >
            {item.n}. {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
        {/* STEP 1: Category + Adaptive Fields + AI Assist */}
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-ink-muted">
                Choose Category
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => handleCategoryChange(cat.slug)}
                    className={`flex items-center gap-2 rounded-2xl border p-3 text-left text-xs font-semibold transition ${
                      category === cat.slug
                        ? 'border-brand-600 bg-brand-50 text-brand-800 ring-2 ring-brand-200'
                        : 'border-surface-border bg-surface text-ink hover:bg-surface-muted'
                    }`}
                  >
                    <CategoryIcon category={cat.slug} className="h-4 w-4 shrink-0 text-brand-600" />
                    <span>{cat.shortLabel}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* AI-Assisted Drafting Helper */}
            <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-brand-800">
                  <Sparkles className="h-4 w-4 text-accent-500" />
                  AI-Assisted Posting (Optional)
                </div>
                <span className="text-[11px] font-medium text-brand-700">
                  Seller confirmation required
                </span>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                Jot down rough notes about what you&apos;re selling. We&apos;ll structure a title
                and description strictly from your notes without inventing specs or condition.
              </p>
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={aiNotes}
                  onChange={(e) => setAiNotes(e.target.value)}
                  placeholder="e.g. Clean 2017 Honda Accord, 95k km, bought in Lekki, AC chilling"
                  className="h-10 flex-1 rounded-xl border border-brand-200 bg-white px-3 text-sm"
                />
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={handleRequestAiAssist}
                  className="h-10 shrink-0 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {aiLoading ? 'Drafting...' : 'Suggest Details'}
                </button>
              </div>

              {aiSuggestion && (
                <div className="mt-3 space-y-2 rounded-xl border border-brand-300 bg-white p-3 text-xs">
                  <p className="font-semibold text-accent-700">{aiSuggestion.groundedNotice}</p>
                  <p>
                    <strong>Suggested Category:</strong>{' '}
                    {CATEGORY_MAP[aiSuggestion.suggestedCategory].label}
                  </p>
                  <p>
                    <strong>Suggested Title:</strong> {aiSuggestion.suggestedTitle}
                  </p>
                  <p className="whitespace-pre-line">
                    <strong>Suggested Description:</strong> {aiSuggestion.suggestedDescription}
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={applyAiSuggestion}
                      className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Confirm &amp; Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiSuggestion(null)}
                      className="rounded-lg border border-surface-border px-3 py-1.5 font-semibold text-ink-muted"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="listing-title" className="mb-1 block text-xs font-bold text-ink">
                Listing Title *
              </label>
              <input
                id="listing-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`e.g. Clean ${categoryDef.shortLabel} in good condition`}
                className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>

            {categoryDef.supportsCondition && (
              <div>
                <label htmlFor="listing-condition" className="mb-1 block text-xs font-bold text-ink">
                  Condition *
                </label>
                <select
                  id="listing-condition"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as ListingCondition)}
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                >
                  {Object.entries(CONDITION_LABELS)
                    .filter(([k]) => k !== 'not_applicable')
                    .map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {/* Category-Adaptive Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {categoryDef.fields.map((field) => (
                <div key={field.key}>
                  <label className="mb-1 block text-xs font-bold text-ink">
                    {field.label}
                    {field.required ? ' *' : ''}
                  </label>
                  {field.type === 'select' && field.options ? (
                    <select
                      value={attributes[field.key] ?? ''}
                      onChange={(e) =>
                        setAttributes((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    >
                      <option value="">Select {field.label}</option>
                      {field.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                          {field.unit ? ` ${field.unit}` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type === 'number' ? 'number' : 'text'}
                      value={attributes[field.key] ?? ''}
                      onChange={(e) =>
                        setAttributes((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                      className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  )}
                </div>
              ))}
            </div>

            <div>
              <label htmlFor="listing-description" className="mb-1 block text-xs font-bold text-ink">
                Honest Description *
              </label>
              <textarea
                id="listing-description"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe key features, defects (if any), included accessories, and inspection preferences."
                className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
              >
                Next: Photos
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Photo Upload & Reorder */}
        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-bold text-ink">Upload &amp; Reorder Photos</h2>
              <p className="text-xs text-ink-muted">
                First photo is your cover image. Reorder photos with the arrows below. Max 5MB per
                photo.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
                <ImagePlus className="h-4 w-4" />
                {uploadingPhoto ? 'Uploading...' : 'Upload Photos'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/svg+xml"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={addSampleCategoryPhoto}
                className="inline-flex items-center gap-2 rounded-xl border border-surface-border bg-surface px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-muted"
              >
                Use Sample {categoryDef.shortLabel} Photo
              </button>
            </div>

            {photos.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-surface-border bg-surface p-8 text-center text-sm text-ink-muted">
                No photos added yet. Upload photos from your phone or click &ldquo;Use Sample
                Photo&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.map((photo, idx) => (
                  <div
                    key={photo.id}
                    className="overflow-hidden rounded-2xl border border-surface-border bg-surface"
                  >
                    <div className="relative aspect-[4/3]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url} alt="" className="h-full w-full object-cover" />
                      {idx === 0 && (
                        <span className="absolute left-2 top-2 rounded-md bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          Cover
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between p-2">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePhoto(idx, -1)}
                          aria-label="Move photo left"
                          className="rounded-lg border border-surface-border bg-white p-1.5 text-ink disabled:opacity-40"
                        >
                          <MoveLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === photos.length - 1}
                          onClick={() => movePhoto(idx, 1)}
                          aria-label="Move photo right"
                          className="rounded-lg border border-surface-border bg-white p-1.5 text-ink disabled:opacity-40"
                        >
                          <MoveRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePhoto(idx)}
                        aria-label="Remove photo"
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-surface-border px-4 text-sm font-semibold text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
              >
                Next: Price &amp; Location
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Price & Location */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="listing-price" className="mb-1 block text-xs font-bold text-ink">
                  Price (₦ Naira) *
                </label>
                <input
                  id="listing-price"
                  type="number"
                  min={0}
                  value={priceNgn}
                  onChange={(e) => setPriceNgn(e.target.value)}
                  placeholder="e.g. 250000"
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-base font-bold text-ink"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={isNegotiable}
                    onChange={(e) => setIsNegotiable(e.target.checked)}
                    className="h-4 w-4 rounded accent-brand-600"
                  />
                  Price is negotiable (allow offers)
                </label>
              </div>
            </div>

            {isNegotiable && (
              <div>
                <label htmlFor="listing-min-offer" className="mb-1 block text-xs font-bold text-ink">
                  Minimum Acceptable Offer (₦, optional)
                </label>
                <input
                  id="listing-min-offer"
                  type="number"
                  min={1}
                  value={minOfferNgn}
                  onChange={(e) => setMinOfferNgn(e.target.value)}
                  placeholder="Optional floor to block lowball offers automatically"
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm text-ink"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="listing-state" className="mb-1 block text-xs font-bold text-ink">
                  Nigerian State *
                </label>
                <select
                  id="listing-state"
                  value={stateVal}
                  onChange={(e) => {
                    const nextState = e.target.value;
                    setStateVal(nextState);
                    const nextCities = getCitiesForState(nextState);
                    setCityVal(nextCities[0] ?? '');
                  }}
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                >
                  {ALL_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="listing-city" className="mb-1 block text-xs font-bold text-ink">
                  City / LGA *
                </label>
                <select
                  id="listing-city"
                  value={cityVal}
                  onChange={(e) => setCityVal(e.target.value)}
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                >
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="listing-area" className="mb-1 block text-xs font-bold text-ink">
                  Approximate Area *
                </label>
                <input
                  id="listing-area"
                  type="text"
                  value={areaVal}
                  onChange={(e) => setAreaVal(e.target.value)}
                  placeholder="e.g. Admiralty Way, Lekki"
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                />
              </div>
            </div>

            {hasPermission(user?.role, 'promotions.manage') ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-surface-border bg-surface p-4">
                <input
                  type="checkbox"
                  checked={isPromoted}
                  onChange={(e) => setIsPromoted(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded accent-accent-500"
                />
                <div>
                  <span className="text-sm font-bold text-ink">
                    Enable Sponsored Placement (Moderator)
                  </span>
                  <p className="text-xs text-ink-muted">
                    Clearly displays a &ldquo;Sponsored&rdquo; badge at the top of search results.
                  </p>
                </div>
              </label>
            ) : (
              <div className="rounded-2xl border border-surface-border bg-surface p-4 text-xs text-ink-muted">
                <strong className="text-ink">Sponsored Placements:</strong> Promoted slots are
                activated by moderators or billing approval once payments are configured.
              </div>
            )}

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-surface-border px-4 text-sm font-semibold text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
              >
                Next: Preview &amp; Publish
                <Eye className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: Preview, Save Draft, Publish */}
        {step === 4 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">Preview Before Publishing</h2>
              <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-ink-muted">
                {categoryDef.label}
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl border border-surface-border bg-surface">
              <div className="aspect-[16/9] max-h-72 w-full bg-surface-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photos[0]?.url || SAMPLE_PHOTOS[category]}
                  alt="Preview"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-2xl font-extrabold text-brand-700">
                    {priceNgn ? formatNaira(Number(priceNgn)) : '₦0'}
                  </p>
                  {isNegotiable && (
                    <span className="rounded-full bg-brand-50 px-3 py-0.5 text-xs font-semibold text-brand-700">
                      Negotiable
                    </span>
                  )}
                </div>
                <h3 className="font-display text-xl font-bold text-ink">
                  {title || 'Untitled listing'}
                </h3>
                <p className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                  <MapPin className="h-3.5 w-3.5 text-accent-500" />
                  {areaVal || cityVal}, {cityVal}, {stateVal}
                </p>
                <p className="whitespace-pre-line text-sm text-ink-muted">
                  {description || 'No description provided yet.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-surface-border px-4 text-sm font-semibold text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit('draft')}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-surface-border bg-white px-4 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  Save as Draft
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit('active')}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent-500 px-6 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  {submitting ? 'Publishing...' : 'Publish Listing'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
