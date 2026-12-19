import type { Listing, SavedSearch } from '@/lib/types';

export function matchesAttributeFilters(
  listingAttributes: Record<string, string | number | boolean | null>,
  filters: Record<string, string> | undefined
): boolean {
  if (!filters) return true;
  for (const [key, val] of Object.entries(filters)) {
    if (!val || !val.trim()) continue;
    const trimmed = val.trim();
    if (key === 'mileage_km') {
      const maxKm = Number(trimmed);
      const actualKm = Number(listingAttributes.mileage_km ?? Infinity);
      if (Number.isFinite(maxKm) && actualKm > maxKm) return false;
    } else if (key === 'year') {
      const minYear = Number(trimmed);
      const actualYear = Number(listingAttributes.year ?? 0);
      if (Number.isFinite(minYear) && actualYear < minYear) return false;
    } else {
      const actual = String(listingAttributes[key] ?? '').toLowerCase();
      if (!actual.includes(trimmed.toLowerCase())) return false;
    }
  }
  return true;
}

export function listingMatchesSavedSearch(listing: Listing, ss: SavedSearch): boolean {
  if (listing.status !== 'active') return false;
  if (ss.category && listing.category !== ss.category) return false;
  if (ss.state && listing.state !== ss.state) return false;
  if (ss.city && listing.city !== ss.city) return false;
  if (ss.condition && listing.condition !== ss.condition) return false;
  if (ss.minPrice !== null && listing.priceNgn < ss.minPrice) return false;
  if (ss.maxPrice !== null && listing.priceNgn > ss.maxPrice) return false;
  if (ss.query.trim()) {
    const q = ss.query.trim().toLowerCase();
    const attrValues = Object.values(listing.attributes).join(' ').toLowerCase();
    const hay = `${listing.title} ${listing.description} ${listing.area} ${listing.city} ${listing.state} ${attrValues}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (!matchesAttributeFilters(listing.attributes, ss.attributes)) return false;
  return true;
}
