'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Award, Briefcase, MapPin, Star, Zap } from 'lucide-react';
import { UserAvatar } from '@/components/UserAvatar';
import { VerificationBadges } from '@/components/VerificationBadges';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { getPricingTypeLabel, getServiceCategoryLabel } from '@/lib/jobs-services';
import type { ProviderProfile, ServiceOffering, ServiceReview } from '@/lib/types';

export default function ProviderPublicProfilePage() {
  const params = useParams<{ slug: string }>();
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [services, setServices] = useState<ServiceOffering[]>([]);
  const [reviews, setReviews] = useState<ServiceReview[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/providers/${params.slug}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setProvider(data.provider);
        setServices(data.services ?? []);
        setReviews(data.reviews ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [params.slug]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <div className="h-64 animate-pulse rounded-3xl bg-white" />;
  if (!provider) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-8 text-center">
        <p className="font-display text-lg font-bold text-ink">Provider profile not found</p>
        <Link href="/services" className="mt-3 inline-block text-xs font-bold text-brand-700">
          ← Browse Services
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
              <Briefcase className="h-3.5 w-3.5" />
              Rundjob Verified Skills Profile
            </span>
            <div className="mt-2 flex items-center gap-3">
              <UserAvatar
                src={provider.user?.avatarUrl}
                name={provider.user?.businessName || provider.user?.fullName || provider.headline}
                size="lg"
              />
              <div>
                <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
                  {provider.user?.businessName || provider.user?.fullName || provider.headline}
                </h1>
                <p className="mt-0.5 text-sm font-medium text-brand-700">{provider.headline}</p>
              </div>
            </div>
            {provider.user && (
              <div className="mt-3">
                <VerificationBadges
                  phoneVerified={provider.user.phoneVerified}
                  emailVerified={provider.user.emailVerified}
                  idVerified={provider.user.idVerified}
                  businessVerified={provider.user.businessVerified}
                  verifiedSeller={provider.user.verifiedSeller}
                  verifiedProvider={provider.user.verifiedProvider}
                  externalVerified={provider.user.externalVerified}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-2xl bg-surface p-3 text-center text-xs">
            <div>
              <p className="text-ink-subtle">Experience</p>
              <p className="text-base font-extrabold text-ink">{provider.yearsExperience} yrs</p>
            </div>
            <div>
              <p className="text-ink-subtle">Completed</p>
              <p className="text-base font-extrabold text-brand-700">{provider.completedJobsCount}</p>
            </div>
            <div>
              <p className="text-ink-subtle">Rating</p>
              <p className="text-base font-extrabold text-amber-600">
                {provider.avgRating ? `${provider.avgRating} ★` : 'New'}
              </p>
            </div>
          </div>
        </div>

        <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink-muted">
          {provider.description}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-surface-border pt-4 text-xs sm:grid-cols-2">
          <div>
            <p className="font-bold text-ink">Categories &amp; Skills</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {provider.categories.map((cat) => (
                <span key={cat} className="rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-800">
                  {getServiceCategoryLabel(cat)}
                </span>
              ))}
              {provider.skills.map((sk) => (
                <span key={sk} className="rounded-full bg-surface-muted px-2.5 py-0.5 text-ink-muted">
                  {sk}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 text-ink-muted">
            <p className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-brand-600" />
              Locations: {provider.locationsCovered.join(', ') || `${provider.user?.city}, ${provider.user?.state}`}
            </p>
            <p>
              Mode: <strong className="uppercase text-ink">{provider.workMode.replace('_', ' ')}</strong> • Availability:{' '}
              <strong className="text-ink">{provider.availability}</strong>
            </p>
            {provider.startingPriceNgn != null && (
              <p>
                Starting from: <strong className="text-brand-700">{formatNaira(provider.startingPriceNgn)}</strong>
              </p>
            )}
            {provider.emergencyAvailable && (
              <p className="inline-flex items-center gap-1 font-bold text-accent-700">
                <Zap className="h-3.5 w-3.5" />
                Available for emergency call-outs
              </p>
            )}
          </div>
        </div>

        {(provider.qualifications.length > 0 || provider.portfolio.length > 0) && (
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-surface-border pt-4 sm:grid-cols-2">
            {provider.qualifications.length > 0 && (
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-ink">
                  <Award className="h-4 w-4 text-brand-600" />
                  Qualifications &amp; Certifications
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-ink-muted">
                  {provider.qualifications.map((q, idx) => (
                    <li key={idx}>{q}</li>
                  ))}
                </ul>
              </div>
            )}
            {provider.portfolio.length > 0 && (
              <div>
                <p className="text-xs font-bold text-ink">Portfolio Highlights</p>
                <div className="mt-2 space-y-2">
                  {provider.portfolio.map((item) => (
                    <div key={item.id} className="rounded-xl border border-surface-border bg-surface p-3 text-xs">
                      <p className="font-bold text-ink">{item.title}</p>
                      <p className="text-ink-muted">{item.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Offerings */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-ink">
          Service Offerings ({services.length})
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {services.map((sv) => (
            <Link
              key={sv.id}
              href={`/services/${sv.id}`}
              className="rounded-2xl border border-surface-border bg-white p-4 shadow-card transition hover:border-brand-300"
            >
              <h3 className="font-bold text-ink">{sv.title}</h3>
              <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{sv.description}</p>
              <p className="mt-2 text-xs font-extrabold text-brand-700">
                {sv.pricingType === 'request_quote'
                  ? 'Request a Quote'
                  : `${getPricingTypeLabel(sv.pricingType)}: ${formatNaira(sv.priceNgn || 0)}`}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* Reviews */}
      <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Verified Job &amp; Service Reviews ({reviews.length})
        </h2>
        {reviews.length === 0 ? (
          <p className="mt-2 text-xs text-ink-muted">No completed job/service reviews yet.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {reviews.map((r) => (
              <div key={r.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-ink">
                    {r.reviewerName || 'Verified Party'} ({r.reviewerRole})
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
      </section>
    </div>
  );
}
