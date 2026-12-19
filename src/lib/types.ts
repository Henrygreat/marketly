export type CategorySlug =
  | 'phones'
  | 'electronics'
  | 'vehicles'
  | 'property'
  | 'furniture'
  | 'fashion'
  | 'services'
  | 'other';

export type ListingCondition =
  | 'brand_new'
  | 'foreign_used'
  | 'nigerian_used'
  | 'refurbished'
  | 'not_applicable';

export type ListingStatus = 'draft' | 'active' | 'reserved' | 'sold' | 'removed';

export type OfferStatus = 'pending' | 'countered' | 'accepted' | 'declined' | 'withdrawn';

export interface ListingPhoto {
  id: string;
  url: string;
  caption?: string;
  order: number;
}

export interface Profile {
  id: string;
  fullName: string;
  email: string;
  phoneE164: string | null;
  phonePublic: boolean;
  accountType: 'individual' | 'business';
  businessName: string | null;
  businessSlug: string | null;
  businessBio: string | null;
  openingHours: string | null;
  state: string;
  city: string;
  area: string | null;
  avatarUrl: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  isAdmin: boolean;
  isSuspended: boolean;
  suspensionReason: string | null;
  createdAt: string;
}

export interface PublicSellerProfile {
  id: string;
  fullName: string;
  accountType: 'individual' | 'business';
  businessName: string | null;
  businessSlug: string | null;
  businessBio: string | null;
  openingHours: string | null;
  state: string;
  city: string;
  area: string | null;
  avatarUrl: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  isSuspended: boolean;
  createdAt: string;
  phoneE164?: string | null;
}

export interface Listing {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  category: CategorySlug;
  condition: ListingCondition;
  priceNgn: number;
  previousPriceNgn: number | null;
  isNegotiable: boolean;
  state: string;
  city: string;
  area: string;
  attributes: Record<string, string | number | boolean | null>;
  photos: ListingPhoto[];
  status: ListingStatus;
  viewsCount: number;
  savesCount: number;
  enquiriesCount: number;
  isPromoted: boolean;
  promotedUntil: string | null;
  renewedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListingWithSeller extends Listing {
  seller: PublicSellerProfile;
  isSaved?: boolean;
}

export interface Offer {
  id: string;
  conversationId: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  amountNgn: number;
  proposedBy: 'buyer' | 'seller';
  note: string | null;
  status: OfferStatus;
  parentOfferId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  kind: 'text' | 'offer' | 'collection_details' | 'system';
  body: string;
  offerId: string | null;
  createdAt: string;
}

export interface Conversation {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  collectionNote: string | null;
  shareSellerPhone: boolean;
  lastMessageAt: string;
  createdAt: string;
}

export interface ConversationDetail {
  conversation: Conversation;
  listing: Listing;
  buyer: PublicSellerProfile;
  seller: PublicSellerProfile;
  messages: ChatMessage[];
  offers: Offer[];
  blockedByMe: boolean;
  blockedByOther: boolean;
}

export interface SavedSearch {
  id: string;
  userId: string;
  name: string;
  query: string;
  category: CategorySlug | '';
  state: string;
  city: string;
  minPrice: number | null;
  maxPrice: number | null;
  condition: ListingCondition | '';
  attributes: Record<string, string>;
  notifyInApp: boolean;
  createdAt: string;
}

export interface MarketAlert {
  id: string;
  userId: string;
  type: 'saved_search_match' | 'price_drop' | 'buyer_request_match';
  title: string;
  body: string;
  listingId: string | null;
  savedSearchId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface BuyerRequest {
  id: string;
  buyerId: string;
  title: string;
  category: CategorySlug;
  maxBudgetNgn: number;
  state: string;
  city: string;
  description: string;
  status: 'open' | 'fulfilled' | 'closed';
  createdAt: string;
}

export interface BuyerRequestResponse {
  id: string;
  requestId: string;
  sellerId: string;
  listingId: string;
  message: string;
  createdAt: string;
}

export interface ModerationReport {
  id: string;
  reporterId: string;
  targetType: 'listing' | 'account' | 'conversation';
  targetListingId: string | null;
  targetUserId: string | null;
  conversationId: string | null;
  reason: string;
  details: string | null;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  reviewedBy: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationAuditLog {
  id: string;
  actorId: string;
  action:
    | 'remove_listing'
    | 'restore_listing'
    | 'suspend_account'
    | 'unsuspend_account'
    | 'resolve_report'
    | 'dismiss_report'
    | 'promote_listing'
    | 'unpromote_listing';
  targetListingId: string | null;
  targetUserId: string | null;
  reportId: string | null;
  reason: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}
