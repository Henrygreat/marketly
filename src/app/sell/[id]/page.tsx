import { notFound, redirect } from 'next/navigation';
import { getCurrentUserId } from '@/lib/server/auth';
import { getStore } from '@/lib/server/repository';
import { ListingForm } from '@/components/ListingForm';

export const dynamic = 'force-dynamic';

export default async function EditListingPage({ params }: { params: { id: string } }) {
  const userId = await getCurrentUserId();
  if (!userId) redirect('/account');
  const listing = await getStore().getListingById(params.id, userId, false);
  if (!listing || listing.sellerId !== userId) notFound();
  return <ListingForm existing={listing} />;
}
