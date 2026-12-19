import { notFound } from 'next/navigation';
import { Clock, Eye, MapPin, MessageSquare, PackageCheck, Store } from 'lucide-react';
import { formatMemberSince } from '@/lib/format';
import { getCurrentUserId } from '@/lib/server/auth';
import { getStore } from '@/lib/server/repository';
import { StorefrontClient } from '@/components/StorefrontClient';
import { VerificationBadges } from '@/components/VerificationBadges';

export const dynamic = 'force-dynamic';

export default async function StorefrontPage({ params }: { params: { slug: string } }) {
  const viewerId = await getCurrentUserId();
  const storefront = await getStore().getStorefrontBySlugOrId(params.slug, viewerId);
  if (!storefront) notFound();

  const { seller, listings, stats } = storefront;

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <Store className="h-3.5 w-3.5" />
              Verified Merchant Storefront
            </div>
            <h1 className="font-display text-3xl font-bold text-ink">
              {seller.businessName || seller.fullName}
            </h1>
            {seller.businessBio && (
              <p className="max-w-2xl text-sm text-ink-muted">{seller.businessBio}</p>
            )}
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-accent-500" />
                {seller.area || seller.city}, {seller.city}, {seller.state}
              </span>
              {seller.openingHours && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-brand-600" />
                  {seller.openingHours}
                </span>
              )}
              <span>Member since {formatMemberSince(seller.createdAt)}</span>
            </div>
            <VerificationBadges
              phoneVerified={seller.phoneVerified}
              emailVerified={seller.emailVerified}
              idVerified={seller.idVerified}
            />
          </div>

          <div className="grid grid-cols-3 gap-3 sm:min-w-[300px]">
            <div className="rounded-2xl bg-surface p-3.5 text-center">
              <PackageCheck className="mx-auto h-4 w-4 text-brand-600" />
              <p className="mt-1 text-xl font-extrabold text-ink">{stats.activeCount}</p>
              <p className="text-[11px] text-ink-muted">Active Items</p>
            </div>
            <div className="rounded-2xl bg-surface p-3.5 text-center">
              <MessageSquare className="mx-auto h-4 w-4 text-accent-500" />
              <p className="mt-1 text-xl font-extrabold text-ink">{stats.totalEnquiries}</p>
              <p className="text-[11px] text-ink-muted">Enquiries</p>
            </div>
            <div className="rounded-2xl bg-surface p-3.5 text-center">
              <Eye className="mx-auto h-4 w-4 text-brand-600" />
              <p className="mt-1 text-xl font-extrabold text-ink">{stats.totalViews}</p>
              <p className="text-[11px] text-ink-muted">Total Views</p>
            </div>
          </div>
        </div>
      </section>

      <StorefrontClient listings={listings} />
    </div>
  );
}
