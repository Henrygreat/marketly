'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, MapPin, MessageSquare, Star, Zap } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { VerificationBadges } from '@/components/VerificationBadges';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import {
  getPricingTypeLabel,
  getServiceCategoryLabel,
  NON_PAYMENT_AGREEMENT_NOTICE,
} from '@/lib/jobs-services';
import type { ServiceOffering, ServiceReview } from '@/lib/types';

export default function ServiceDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [service, setService] = useState<ServiceOffering | null>(null);
  const [reviews, setReviews] = useState<ServiceReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/services/${params.id}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Service not found.');
      setService(data.service);
      setReviews(data.reviews ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load service.');
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function startEnquiry(e: React.FormEvent) {
    e.preventDefault();
    if (!service) return;
    if (!user) {
      router.push(`/account?next=/services/${service.id}`);
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientId: service.userId,
          contextType: 'SERVICE_OFFERING',
          contextId: service.id,
          contextTitle: service.title,
          initialMessage:
            message.trim() || `Hello, I would like to enquire about "${service.title}".`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start enquiry.');
      router.push(`/inbox/${data.conversation.conversation.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open chat.');
    } finally {
      setSending(false);
    }
  }

  if (loading) return <div className="h-60 animate-pulse rounded-3xl bg-white" />;
  if (error || !service) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-red-200 bg-white p-6 text-center shadow-card">
        <p className="text-sm font-semibold text-red-700">{error || 'Service not found.'}</p>
        <Link href="/services" className="mt-4 inline-block text-xs font-bold text-brand-700">
          ← Back to Services
        </Link>
      </div>
    );
  }

  const prov = service.provider;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/services"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Rundjob Services
      </Link>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <div className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
                {getServiceCategoryLabel(service.category)}
              </span>
              <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold uppercase text-ink-muted">
                {service.workMode.replace('_', ' ')}
              </span>
              {service.isEmergency && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1 text-xs font-bold text-accent-700">
                  <Zap className="h-3.5 w-3.5" />
                  Emergency Response
                </span>
              )}
            </div>

            <h1 className="mt-3 font-display text-2xl font-bold text-ink sm:text-3xl">
              {service.title}
            </h1>

            <p className="mt-2 text-lg font-extrabold text-brand-700">
              {service.pricingType === 'request_quote'
                ? 'Request a Custom Quote'
                : `${getPricingTypeLabel(service.pricingType)} • ${formatNaira(service.priceNgn || 0)}`}
            </p>

            <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
              <MapPin className="h-4 w-4 text-brand-600" />
              {service.city}, {service.state} • Covers:{' '}
              {service.locationsCovered.join(', ') || `${service.city}, ${service.state}`}
            </p>

            <div className="mt-5 border-t border-surface-border pt-4">
              <h2 className="text-sm font-bold text-ink">Scope &amp; Details</h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {service.description}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            {NON_PAYMENT_AGREEMENT_NOTICE}
          </div>

          {/* Service Reviews */}
          <div className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
            <h2 className="font-display text-lg font-bold text-ink">
              Verified Service &amp; Job Reviews ({reviews.length})
            </h2>
            {reviews.length === 0 ? (
              <p className="mt-2 text-xs text-ink-muted">No service reviews recorded yet.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {reviews.map((r) => (
                  <div key={r.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-ink">
                        {r.reviewerName || 'Verified Client'} ({r.contextType})
                      </span>
                      <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                        <Star className="h-3.5 w-3.5 fill-amber-400" />
                        {r.rating}/5
                      </span>
                    </div>
                    <p className="mt-1 text-ink-muted">{r.comment}</p>
                    <p className="mt-1 text-[10px] text-ink-subtle">{formatRelativeTime(r.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-4 lg:col-span-4">
          {prov && (
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                Service Provider
              </p>
              <h2 className="mt-1 font-display text-lg font-bold text-ink">
                {prov.user?.fullName || prov.headline}
              </h2>
              <p className="text-xs text-ink-muted">{prov.headline}</p>
              {prov.user && (
                <div className="mt-3">
                  <VerificationBadges
                    phoneVerified={prov.user.phoneVerified}
                    emailVerified={prov.user.emailVerified}
                    idVerified={prov.user.idVerified}
                    businessVerified={prov.user.businessVerified}
                    verifiedSeller={prov.user.verifiedSeller}
                    verifiedProvider={prov.user.verifiedProvider}
                    externalVerified={prov.user.externalVerified}
                  />
                </div>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-surface p-3 text-xs">
                <div>
                  <p className="text-ink-subtle">Experience</p>
                  <p className="font-bold text-ink">{prov.yearsExperience} yrs</p>
                </div>
                <div>
                  <p className="text-ink-subtle">Jobs Done</p>
                  <p className="font-bold text-ink">{prov.completedJobsCount}</p>
                </div>
              </div>
              <Link
                href={`/providers/${prov.slug}`}
                className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-xl border border-surface-border bg-white text-xs font-bold text-brand-700 hover:bg-surface-muted"
              >
                View Full Provider Profile →
              </Link>
            </div>
          )}

          <form
            onSubmit={startEnquiry}
            className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card"
          >
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <MessageSquare className="h-4 w-4 text-brand-600" />
              Message Provider in Inbox
            </h3>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe what you need, preferred date, and area..."
              className="w-full rounded-xl border border-surface-border bg-surface p-3 text-xs"
            />
            <button
              type="submit"
              disabled={sending}
              className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {sending ? 'Opening Inbox...' : 'Enquire in Inbox'}
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
}
