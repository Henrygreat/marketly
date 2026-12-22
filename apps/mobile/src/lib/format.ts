import type { ListingCondition, ListingStatus } from '@/types/marketly';

export const CONDITION_LABELS: Record<ListingCondition, string> = {
  brand_new: 'Brand New',
  foreign_used: 'Foreign Used (Tokunbo)',
  nigerian_used: 'Nigerian Used',
  refurbished: 'Refurbished',
  not_applicable: 'Not Applicable',
};

export const STATUS_LABELS: Record<ListingStatus, string> = {
  draft: 'Draft',
  pending_review: 'In Review',
  active: 'Active',
  reserved: 'Reserved',
  sold: 'Sold',
  removed: 'Removed',
};

export function formatNaira(amount: number): string {
  if (!Number.isFinite(amount)) return '₦0';
  const rounded = Math.round(amount);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `₦${formatted}`;
}

export function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.max(1, Math.floor(diffMs / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
