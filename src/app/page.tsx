import { getCurrentUserId } from '@/lib/server/auth';
import { getStore } from '@/lib/server/repository';
import { BrowseMarketplace } from '@/components/BrowseMarketplace';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const viewerId = await getCurrentUserId();
  const initialListings = await getStore().searchListings({ viewerId });
  return <BrowseMarketplace initialListings={initialListings} />;
}
