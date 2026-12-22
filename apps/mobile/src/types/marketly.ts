export type ListingCondition =
  | 'brand_new'
  | 'foreign_used'
  | 'nigerian_used'
  | 'refurbished'
  | 'not_applicable';

export type ListingStatus = 'draft' | 'pending_review' | 'active' | 'reserved' | 'sold' | 'removed';

export type OfferStatus =
  | 'pending'
  | 'countered'
  | 'accepted'
  | 'declined'
  | 'withdrawn'
  | 'expired';

export interface ListingPhoto {
  id: string;
  url: string;
  caption?: string;
  order: number;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phoneE164: string | null;
  phonePublic: boolean;
  accountType: 'individual' | 'business';
  businessName: string | null;
  businessSlug: string | null;
  state: string;
  city: string;
  area: string | null;
  avatarUrl: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  businessVerified: boolean;
  verifiedSeller: boolean;
  externalVerified: boolean;
  role: string;
  isSuspended: boolean;
  createdAt: string;
}

export interface SellerSummary {
  id: string;
  fullName: string;
  accountType: 'individual' | 'business';
  businessName: string | null;
  businessSlug: string | null;
  state: string;
  city: string;
  area: string | null;
  avatarUrl?: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  businessVerified: boolean;
  verifiedSeller: boolean;
  externalVerified: boolean;
  createdAt: string;
}

export interface ListingItem {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  category: string;
  condition: ListingCondition;
  priceNgn: number;
  previousPriceNgn: number | null;
  minOfferNgn: number | null;
  isNegotiable: boolean;
  state: string;
  city: string;
  area: string;
  attributes: Record<string, string | number | boolean | null>;
  photos: ListingPhoto[];
  status: ListingStatus;
  moderationNote?: string | null;
  viewsCount: number;
  savesCount: number;
  enquiriesCount: number;
  isPromoted: boolean;
  promotedUntil: string | null;
  renewedAt: string;
  createdAt: string;
  updatedAt: string;
  seller: SellerSummary;
  isSaved?: boolean;
  activeBoostId?: string | null;
}

export interface CategoryFieldDefinition {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  placeholder?: string;
  options?: string[];
  unit?: string;
  required?: boolean;
  filterable?: boolean;
}

export interface CategoryDefinition {
  slug: string;
  label: string;
  shortLabel: string;
  description: string;
  supportsCondition: boolean;
  fields: CategoryFieldDefinition[];
}

export interface NigeriaStateLocation {
  state: string;
  cities: string[];
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  kind: 'text' | 'offer' | 'collection_details' | 'system';
  offerId?: string | null;
  createdAt: string;
}

export interface Offer {
  id: string;
  conversationId: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  proposedBy: 'buyer' | 'seller';
  amountNgn: number;
  note: string | null;
  status: OfferStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetail {
  conversation: {
    id: string;
    listingId: string | null;
    contextType?: string;
    contextId?: string | null;
    contextTitle?: string | null;
    buyerId: string;
    sellerId: string;
    collectionNote: string | null;
    shareSellerPhone: boolean;
    lastMessageAt: string;
    createdAt: string;
  };
  listing: ListingItem | null;
  buyer: SellerSummary;
  seller: SellerSummary;
  messages: ChatMessage[];
  offers: Offer[];
  blockedByMe: boolean;
  blockedByOther: boolean;
}

export interface BootstrapPayload {
  apiVersion: string;
  minSupportedMobileVersion: string;
  recommendedMobileVersion: string;
  upgradeRequired: boolean;
  backend: string;
  user: UserProfile | null;
  counts: {
    savedListings: number;
    conversations: number;
  };
  features: {
    abroad: boolean;
    protectedPayments: boolean;
  };
  categories: CategoryDefinition[];
  locations: NigeriaStateLocation[];
}
