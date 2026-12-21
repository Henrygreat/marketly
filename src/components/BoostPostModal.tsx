'use client';

import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { BoostPackage, BoostTargetType } from '@/lib/advertising';
import { formatNaira } from '@/lib/format';

export function BoostPostModal({
  open,
  onClose,
  targetType,
  targetId,
  targetTitle,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  targetType: BoostTargetType;
  targetId: string;
  targetTitle: string;
  onSubmitted?: () => void;
}) {
  const [packages, setPackages] = useState<BoostPackage[]>([]);
  const [spotlightAvail, setSpotlightAvail] = useState<{
    availableFromIso: string;
    queuePosition: number;
  } | null>(null);
  const [selectedPkgId, setSelectedPkgId] = useState('');
  const [preferredStart, setPreferredStart] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    setDoneMsg(null);
    const qs = preferredStart
      ? `&preferredStartAt=${encodeURIComponent(new Date(preferredStart).toISOString())}`
      : '';
    fetch(`/api/advertising/placements?scope=packages${qs}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { packages: [] }))
      .then((data) => {
        const compatible = ((data.packages ?? []) as BoostPackage[]).filter(
          (p) => p.isActive && p.compatibleTargetTypes.includes(targetType)
        );
        setPackages(compatible);
        if (compatible.length > 0 && !compatible.some((p) => p.id === selectedPkgId)) {
          setSelectedPkgId(compatible[0].id);
        }
        setSpotlightAvail(data.spotlightAvailability ?? null);
      })
      .finally(() => setLoading(false));
  }, [open, preferredStart, selectedPkgId, targetType]);

  if (!open) return null;

  const selectedPkg = packages.find((p) => p.id === selectedPkgId);
  const effectiveStartDate =
    selectedPkg && selectedPkg.carouselDays > 0 && spotlightAvail
      ? new Date(spotlightAvail.availableFromIso).toLocaleDateString('en-NG', {
          dateStyle: 'medium',
        })
      : preferredStart
        ? new Date(preferredStart).toLocaleDateString('en-NG', { dateStyle: 'medium' })
        : 'Immediately after admin approval & payment';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPkg) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/advertising/boosts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType,
          targetId,
          packageId: selectedPkg.id,
          preferredStartAt: preferredStart ? new Date(preferredStart).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit boost request.');
      setDoneMsg(
        `Submitted "${selectedPkg.name}" (${formatNaira(selectedPkg.priceNgn)}) for Admin review.`
      );
      onSubmitted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-elevated sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-2.5 py-0.5 text-[11px] font-bold text-accent-700">
              <Sparkles className="h-3 w-3" />
              Paid Boost
            </span>
            <h3 className="mt-1 font-display text-lg font-bold text-ink">
              Boost: {targetTitle}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close boost dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
            {error}
          </div>
        )}
        {doneMsg && (
          <div className="mt-3 space-y-2 rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-900">
            <p className="flex items-center gap-1.5 font-bold">
              <CheckCircle2 className="h-4 w-4 text-brand-700" />
              {doneMsg}
            </p>
            <p>
              Once approved in moderation, complete payment in your dashboard to start delivery.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white"
            >
              Done
            </button>
          </div>
        )}

        {!doneMsg && (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {loading ? (
              <div className="h-32 animate-pulse rounded-2xl bg-surface-muted" />
            ) : (
              <div className="space-y-2.5">
                {packages.map((pkg) => {
                  const selected = pkg.id === selectedPkgId;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkgId(pkg.id)}
                      className={`w-full rounded-2xl border p-3.5 text-left text-xs transition ${
                        selected
                          ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                          : 'border-surface-border bg-surface hover:border-brand-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-ink">{pkg.name}</span>
                        <span className="text-sm font-extrabold text-brand-700">
                          {formatNaira(pkg.priceNgn)}
                        </span>
                      </div>
                      <p className="mt-1 text-ink-muted">{pkg.description}</p>
                      <p className="mt-1.5 text-[11px] font-medium text-ink">
                        Duration: {pkg.durationDays} days
                        {pkg.carouselDays > 0 ? ` (${pkg.carouselDays} days Homepage Carousel)` : ''} •
                        Placements: {pkg.eligiblePlacements.join(', ')}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-ink">
                <Calendar className="h-3.5 w-3.5 text-brand-600" />
                Preferred Start Date (optional)
              </label>
              <input
                type="date"
                value={preferredStart}
                onChange={(e) => setPreferredStart(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-xs"
              />
            </div>

            {selectedPkg && (
              <div className="rounded-2xl border border-surface-border bg-surface p-3.5 text-xs space-y-1">
                <p className="font-bold text-ink">Summary &amp; Agreed Package Terms</p>
                <p className="text-ink-muted">
                  Price locked at submission: <strong className="text-ink">{formatNaira(selectedPkg.priceNgn)}</strong> for{' '}
                  <strong className="text-ink">{selectedPkg.durationDays} days</strong>
                </p>
                <p className="text-ink-muted">
                  Expected delivery start: <strong className="text-ink">{effectiveStartDate}</strong>
                </p>
                <p className="text-[11px] text-ink-subtle">
                  Paid clock pauses if your post enters moderation review and stops automatically if sold, fulfilled, removed, or expired.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !selectedPkg}
              className="h-11 w-full rounded-xl bg-brand-600 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {submitting ? 'Submitting Request...' : 'Submit Boost Request for Review'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
