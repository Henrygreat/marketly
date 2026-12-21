export const AD_PLACEMENT_SLUGS = [
  'homepage_sponsor_banner',
  'homepage_featured_listings',
  'category_sponsor_banner',
  'category_search_results',
  'buyer_requests',
  'request_from_abroad',
  'video_sponsor',
] as const;

export type AdPlacementSlug = (typeof AD_PLACEMENT_SLUGS)[number];

export type AdPlacementKind = 'BANNER' | 'CAROUSEL' | 'FEED_CARD' | 'VIDEO';
export type AdCampaignMediaType = 'IMAGE' | 'VIDEO';
export type AdCampaignStatus = 'DRAFT' | 'SCHEDULED' | 'ACTIVE' | 'PAUSED' | 'ENDED';
export type BoostTargetType = 'LISTING' | 'BUYER_REQUEST' | 'ABROAD_REQUEST';
export type BoostRequestStatus =
  | 'PENDING_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'APPROVED_AWAITING_PAYMENT'
  | 'PAYMENT_PENDING'
  | 'SCHEDULED'
  | 'ACTIVE'
  | 'PAUSED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'ENDED'
  | 'CANCELLED';

export interface AdPlacement {
  id: string;
  slug: AdPlacementSlug;
  name: string;
  description: string;
  placementKind: AdPlacementKind;
  supportsListing: boolean;
  supportsBuyerRequest: boolean;
  supportsAbroadRequest: boolean;
  supportsCampaign: boolean;
  isEnabled: boolean;
  maxVisibleAds: number;
  rotationMode: 'ROTATE' | 'FIXED' | 'RECENCY';
  frequencyEveryN: number;
  updatedAt: string;
}

export interface AdCampaign {
  id: string;
  advertiserName: string;
  placementSlug: AdPlacementSlug;
  mediaType: AdCampaignMediaType;
  mediaUrl: string;
  mobileMediaUrl: string;
  posterUrl: string;
  altText: string;
  headline: string;
  ctaLabel: string;
  destinationUrl: string;
  targetCategory: string;
  targetState: string;
  targetOriginCountry: string;
  status: AdCampaignStatus;
  startsAt: string | null;
  endsAt: string | null;
  impressionsCount: number;
  clicksCount: number;
  videoPlaysCount: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoostPackage {
  id: string;
  slug: string;
  name: string;
  description: string;
  priceNgn: number;
  durationDays: number;
  carouselDays: number;
  eligiblePlacements: AdPlacementSlug[];
  compatibleTargetTypes: BoostTargetType[];
  isActive: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface BoostRequest {
  id: string;
  ownerUserId: string;
  targetType: BoostTargetType;
  targetId: string;
  targetTitle?: string;
  ownerName?: string;
  packageId: string;
  packageNameSnapshot: string;
  agreedPriceNgn: number;
  currency: 'NGN';
  agreedDurationDays: number;
  agreedCarouselDays: number;
  agreedPlacements: AdPlacementSlug[];
  status: BoostRequestStatus;
  adminNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  paymentProvider: string;
  paymentOrderRef: string;
  paymentVerifiedAt: string | null;
  preferredStartAt: string | null;
  startedAt: string | null;
  endsAt: string | null;
  carouselEndsAt: string | null;
  remainingSeconds: number | null;
  carouselRemainingSeconds: number | null;
  pausedReason: string;
  impressionsCount: number;
  opensCount: number;
  enquiriesCount: number;
  createdAt: string;
  updatedAt: string;
}

export type AdShareEventKind =
  | 'CAMPAIGN_IMPRESSION'
  | 'CAMPAIGN_CLICK'
  | 'CAMPAIGN_VIDEO_PLAY'
  | 'BOOST_IMPRESSION'
  | 'BOOST_OPEN'
  | 'BOOST_ENQUIRY'
  | 'SHARE_TAP'
  | 'SHARED_VISIT';

export const DEFAULT_AD_PLACEMENTS: AdPlacement[] = [
  {
    id: 'plc-homepage-banner',
    slug: 'homepage_sponsor_banner',
    name: 'Homepage Sponsor Banner',
    description: 'Image banner below search and category shortcuts.',
    placementKind: 'BANNER',
    supportsListing: false,
    supportsBuyerRequest: false,
    supportsAbroadRequest: false,
    supportsCampaign: true,
    isEnabled: true,
    maxVisibleAds: 1,
    rotationMode: 'ROTATE',
    frequencyEveryN: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plc-homepage-featured',
    slug: 'homepage_featured_listings',
    name: 'Homepage Featured Listings',
    description: 'Rotating sponsored listing cards on the homepage.',
    placementKind: 'CAROUSEL',
    supportsListing: true,
    supportsBuyerRequest: false,
    supportsAbroadRequest: false,
    supportsCampaign: false,
    isEnabled: true,
    maxVisibleAds: 4,
    rotationMode: 'ROTATE',
    frequencyEveryN: 4,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plc-category-banner',
    slug: 'category_sponsor_banner',
    name: 'Category Sponsor Banner',
    description: 'Image banner for a selected category.',
    placementKind: 'BANNER',
    supportsListing: false,
    supportsBuyerRequest: false,
    supportsAbroadRequest: false,
    supportsCampaign: true,
    isEnabled: true,
    maxVisibleAds: 1,
    rotationMode: 'ROTATE',
    frequencyEveryN: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plc-category-search',
    slug: 'category_search_results',
    name: 'Category and Search Results',
    description: 'Sponsored cards matching the active category, location, search query, and filters.',
    placementKind: 'FEED_CARD',
    supportsListing: true,
    supportsBuyerRequest: false,
    supportsAbroadRequest: false,
    supportsCampaign: false,
    isEnabled: true,
    maxVisibleAds: 2,
    rotationMode: 'ROTATE',
    frequencyEveryN: 6,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plc-buyer-requests',
    slug: 'buyer_requests',
    name: 'Buyer Requests',
    description: 'Sponsored buyer request cards in the buyer requests feed.',
    placementKind: 'FEED_CARD',
    supportsListing: false,
    supportsBuyerRequest: true,
    supportsAbroadRequest: false,
    supportsCampaign: true,
    isEnabled: true,
    maxVisibleAds: 2,
    rotationMode: 'ROTATE',
    frequencyEveryN: 5,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plc-abroad',
    slug: 'request_from_abroad',
    name: 'Request from Abroad',
    description: 'Sponsored request cards and a separate sponsor banner targeting UK, USA, or China routes.',
    placementKind: 'FEED_CARD',
    supportsListing: false,
    supportsBuyerRequest: false,
    supportsAbroadRequest: true,
    supportsCampaign: true,
    isEnabled: true,
    maxVisibleAds: 2,
    rotationMode: 'ROTATE',
    frequencyEveryN: 5,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'plc-video-sponsor',
    slug: 'video_sponsor',
    name: 'Video Sponsor',
    description: 'Tap-to-play placement below the first group of results on homepage or eligible category pages.',
    placementKind: 'VIDEO',
    supportsListing: false,
    supportsBuyerRequest: false,
    supportsAbroadRequest: false,
    supportsCampaign: true,
    isEnabled: true,
    maxVisibleAds: 1,
    rotationMode: 'ROTATE',
    frequencyEveryN: 4,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_BOOST_PACKAGES: BoostPackage[] = [
  {
    id: 'pkg-quick-boost',
    slug: 'quick_boost',
    name: 'Quick Boost',
    description: 'Rotation in the relevant category or request feed for 3 days.',
    priceNgn: 1000,
    durationDays: 3,
    carouselDays: 0,
    eligiblePlacements: ['category_search_results', 'buyer_requests', 'request_from_abroad'],
    compatibleTargetTypes: ['LISTING', 'BUYER_REQUEST', 'ABROAD_REQUEST'],
    isActive: true,
    sortOrder: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'pkg-featured',
    slug: 'featured',
    name: 'Featured',
    description: 'Higher-visibility rotation plus eligible search placement for 7 days.',
    priceNgn: 2500,
    durationDays: 7,
    carouselDays: 0,
    eligiblePlacements: ['category_search_results', 'buyer_requests', 'request_from_abroad'],
    compatibleTargetTypes: ['LISTING', 'BUYER_REQUEST', 'ABROAD_REQUEST'],
    isActive: true,
    sortOrder: 2,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'pkg-spotlight',
    slug: 'spotlight',
    name: 'Spotlight',
    description: 'Featured placements for 14 days and 7 days in the Homepage Featured Listings carousel.',
    priceNgn: 5000,
    durationDays: 14,
    carouselDays: 7,
    eligiblePlacements: ['homepage_featured_listings', 'category_search_results'],
    compatibleTargetTypes: ['LISTING'],
    isActive: true,
    sortOrder: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function sameOptionalTimestamp(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta === tb;
  return a === b;
}

export function isPackageCompatibleWithTarget(
  pkg: Pick<BoostPackage, 'compatibleTargetTypes'>,
  targetType: BoostTargetType
): boolean {
  return pkg.compatibleTargetTypes.includes(targetType);
}

export function isCampaignEligibleAt(
  campaign: Pick<
    AdCampaign,
    'status' | 'startsAt' | 'endsAt' | 'targetCategory' | 'targetState' | 'targetOriginCountry'
  >,
  nowMs: number,
  filters?: { category?: string; state?: string; originCountry?: string }
): boolean {
  if (campaign.status !== 'ACTIVE' && campaign.status !== 'SCHEDULED') return false;
  const startsMs = campaign.startsAt ? Date.parse(campaign.startsAt) : null;
  const endsMs = campaign.endsAt ? Date.parse(campaign.endsAt) : null;
  if (campaign.status === 'SCHEDULED' && (startsMs === null || startsMs > nowMs)) return false;
  if (startsMs !== null && startsMs > nowMs) return false;
  if (endsMs !== null && endsMs <= nowMs) return false;

  if (campaign.targetCategory) {
    if (!filters?.category || campaign.targetCategory !== filters.category) return false;
  }
  if (campaign.targetState) {
    if (!filters?.state || campaign.targetState !== filters.state) return false;
  }
  if (campaign.targetOriginCountry) {
    if (!filters?.originCountry || campaign.targetOriginCountry !== filters.originCountry) {
      return false;
    }
  }
  return true;
}

export function appendShareTrackingParam(url: string, channel: string): string {
  try {
    const u = new URL(url, 'https://marketly.ng');
    u.searchParams.set('sh', channel);
    return url.startsWith('http') ? u.toString() : `${u.pathname}${u.search}`;
  } catch {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}sh=${encodeURIComponent(channel)}`;
  }
}

export function buildSocialShareCaption(input: {
  title: string;
  priceText: string;
  locationText: string;
  shareUrl: string;
  kindLabel: string;
}): string {
  return `${input.title} — ${input.priceText} (${input.locationText}) on Marketly Nigeria.\nCheck it out safely: ${input.shareUrl}\n\n#MarketlyNigeria #NigeriaMarketplace #${input.kindLabel.replace(/[^a-zA-Z0-9]/g, '')}`;
}
