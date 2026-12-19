import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatNaira } from '@/lib/format';
import { getCurrentUserId } from '@/lib/server/auth';
import { getStore } from '@/lib/server/repository';
import { ListingDetailClient } from '@/components/ListingDetailClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: { id: string };
}): Promise<Metadata> {
  const listing = await getStore().getListingById(params.id, null, false);
  if (!listing) {
    return { title: 'Listing Not Found' };
  }
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const cover = listing.photos[0]?.url || '/seed/iphone-14-pro.svg';
  const imageUrl = cover.startsWith('http') ? cover : `${baseUrl}${cover}`;
  const title = `${listing.title} — ${formatNaira(listing.priceNgn)}`;
  const description = `${listing.city}, ${listing.state} • ${listing.description.slice(0, 140)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${baseUrl}/listings/${listing.id}`,
      siteName: 'Marketly Nigeria',
      images: [{ url: imageUrl, alt: listing.title }],
      type: 'article',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [imageUrl],
    },
  };
}

export default async function ListingDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const store = getStore();
  const viewerId = await getCurrentUserId();
  const listing = await store.getListingById(params.id, viewerId, true);
  if (!listing) notFound();

  const related = await store.getRelatedListings(listing, viewerId, 4);
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const shareUrl = `${baseUrl}/listings/${listing.id}`;

  return <ListingDetailClient listing={listing} related={related} shareUrl={shareUrl} />;
}
