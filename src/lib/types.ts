import type { Permission, UserRole } from './rbac';

export type { Permission, UserRole };

export type CategorySlug =
  | 'phones'
  | 'electronics'
  | 'vehicles'
  | 'vehicle_parts'
  | 'property'
  | 'furniture'
  | 'fashion'
  | 'health_beauty'
  | 'babies_kids'
  | 'agriculture'
  | 'commercial_equipment'
  | 'jobs'
  | 'services'
  | 'other';

export type ListingCondition =
  | 'brand_new'
  | 'foreign_used'
  | 'nigerian_used'
  | 'refurbished'
  | 'not_applicable';

export type ListingStatus =
  | 'draft'
  | 'pending_review'
  | 'active'
  | 'reserved'
  | 'sold'
  | 'removed';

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
  websiteUrl: string | null;
  instagramHandle: string | null;
  state: string;
  city: string;
  area: string | null;
  avatarUrl: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  businessVerified: boolean;
  verifiedSeller: boolean;
  verifiedProvider: boolean;
  verifiedLogisticsPartner: boolean;
  verifiedOverseasAgent: boolean;
  externalVerified: boolean;
  externalVerifiedAt: string | null;
  externalVerificationRef: string | null;
  role: UserRole;
  isSuspended: boolean;
  suspensionReason: string | null;
  lastLoginAt: string | null;
  lastReauthenticatedAt: string | null;
  mfaEnabled: boolean;
  lastActiveAt: string;
  createdAt: string;
}

export interface SystemSettingsConfig {
  maxSponsoredSlots: number;
  requirePhoneForHighRisk: boolean;
  maintenanceBanner: string;
}

export interface AdminUserSummary {
  id: string;
  fullName: string;
  email: string;
  phoneE164: string | null;
  accountType: 'individual' | 'business';
  businessName: string | null;
  state: string;
  city: string;
  role: UserRole;
  isSuspended: boolean;
  suspensionReason: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  businessVerified: boolean;
  verifiedSeller: boolean;
  verifiedProvider: boolean;
  verifiedLogisticsPartner: boolean;
  verifiedOverseasAgent: boolean;
  externalVerified: boolean;
  externalVerificationRef: string | null;
  lastLoginAt: string | null;
  lastActiveAt: string;
  mfaEnabled: boolean;
  createdAt: string;
}

export type VerificationBadgeType =
  | 'id_verified'
  | 'business_verified'
  | 'verified_seller'
  | 'verified_provider'
  | 'verified_logistics_partner'
  | 'verified_overseas_agent';

export interface PaginatedAdminUsers {
  items: AdminUserSummary[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PublicSellerProfile {
  id: string;
  fullName: string;
  accountType: 'individual' | 'business';
  businessName: string | null;
  businessSlug: string | null;
  businessBio: string | null;
  openingHours: string | null;
  websiteUrl: string | null;
  instagramHandle: string | null;
  state: string;
  city: string;
  area: string | null;
  avatarUrl: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  businessVerified: boolean;
  verifiedSeller: boolean;
  verifiedProvider: boolean;
  verifiedLogisticsPartner: boolean;
  verifiedOverseasAgent: boolean;
  externalVerified: boolean;
  isSuspended: boolean;
  lastActiveAt: string;
  avgRating: number | null;
  reviewCount: number;
  responseRatePct: number | null;
  avgResponseMinutes: number | null;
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
  expiresAt: string | null;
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

export type ConversationContextType =
  | 'PRODUCT_LISTING'
  | 'SERVICE_OFFERING'
  | 'JOB_POST'
  | 'SHIPMENT'
  | 'ABROAD_REQUEST';

export interface Conversation {
  id: string;
  listingId: string | null;
  contextType?: ConversationContextType;
  contextId?: string | null;
  contextTitle?: string | null;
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

// ---- PHASE 2: MARKETLY JOBS & SERVICES, POWERED BY RUNDJOB ----

export interface ProviderPortfolioItem {
  id: string;
  title: string;
  description: string;
  imageUrl?: string | null;
}

export interface ProviderProfile {
  id: string;
  userId: string;
  slug: string;
  headline: string;
  description: string;
  skills: string[];
  categories: string[];
  yearsExperience: number;
  locationsCovered: string[];
  workMode: 'on_site' | 'remote' | 'both';
  availability: string;
  startingPriceNgn: number | null;
  emergencyAvailable: boolean;
  portfolio: ProviderPortfolioItem[];
  qualifications: string[];
  avgRating: number | null;
  reviewCount: number;
  completedJobsCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  user?: PublicSellerProfile;
}

export interface ServiceOffering {
  id: string;
  providerId: string;
  userId: string;
  title: string;
  description: string;
  category: string;
  pricingType: 'fixed' | 'starting_from' | 'hourly' | 'daily' | 'request_quote';
  priceNgn: number | null;
  workMode: 'on_site' | 'remote' | 'both';
  state: string;
  city: string;
  locationsCovered: string[];
  isEmergency: boolean;
  photos: string[];
  status: 'draft' | 'active' | 'paused' | 'removed';
  moderationNote?: string | null;
  createdAt: string;
  updatedAt: string;
  provider?: ProviderProfile;
}

export type JobPostStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'OPEN'
  | 'QUOTING'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'COMPLETION_REQUESTED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DISPUTED'
  | 'REMOVED';

export interface JobPost {
  id: string;
  customerId: string;
  title: string;
  description: string;
  category: string;
  requiredSkills: string[];
  budgetType: 'fixed' | 'range' | 'quote';
  budgetMinNgn: number | null;
  budgetMaxNgn: number | null;
  state: string;
  city: string;
  area: string;
  workMode: 'on_site' | 'remote' | 'both';
  desiredStartDate: string | null;
  quoteDeadline: string | null;
  urgency: 'low' | 'medium' | 'high' | 'urgent';
  attachments: string[];
  status: JobPostStatus;
  assignedProviderId: string | null;
  acceptedQuoteId: string | null;
  moderationNote?: string | null;
  createdAt: string;
  updatedAt: string;
  customer?: PublicSellerProfile;
  quoteCount?: number;
}

export interface JobQuoteMilestone {
  title: string;
  amountNgn: number;
  dueWhen?: string;
}

export interface JobQuote {
  id: string;
  jobId: string;
  providerId: string;
  providerUserId: string;
  priceNgn: number;
  message: string;
  estimatedDuration: string;
  proposedStartDate: string | null;
  milestones: JobQuoteMilestone[];
  expiresAt: string | null;
  status: 'PENDING' | 'SHORTLISTED' | 'REVISION_REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  revisionNote: string | null;
  createdAt: string;
  updatedAt: string;
  provider?: ProviderProfile;
}

export interface JobStatusHistoryEntry {
  id: string;
  jobId: string;
  actorId: string | null;
  fromStatus: string | null;
  toStatus: string;
  note: string;
  createdAt: string;
}

export interface ServiceReview {
  id: string;
  contextType: 'SERVICE' | 'JOB';
  targetUserId: string;
  reviewerId: string;
  reviewerName?: string;
  reviewerRole: 'customer' | 'provider';
  jobId: string | null;
  serviceId: string | null;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface SellerReview {
  id: string;
  sellerId: string;
  reviewerId: string;
  reviewerName: string;
  conversationId: string;
  listingId: string;
  listingTitle: string;
  rating: number;
  comment: string;
  sellerReply: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CallbackRequest {
  id: string;
  listingId: string;
  sellerId: string;
  requesterId: string | null;
  requesterName: string;
  phoneE164: string;
  preferredTime: string | null;
  status: 'pending' | 'called' | 'dismissed';
  createdAt: string;
}

export interface ModerationAppeal {
  id: string;
  userId: string;
  userName?: string;
  listingId: string | null;
  reason: string;
  message: string;
  status: 'open' | 'approved' | 'rejected';
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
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
  type: 'saved_search_match' | 'price_drop' | 'buyer_request_match' | 'callback_request' | 'moderation';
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
    | 'approve_listing'
    | 'suspend_account'
    | 'unsuspend_account'
    | 'resolve_report'
    | 'dismiss_report'
    | 'promote_listing'
    | 'unpromote_listing'
    | 'external_verify'
    | 'external_revoke'
    | 'verification_reviewed'
    | 'verification_badge_granted'
    | 'verification_badge_revoked'
    | 'job_moderated'
    | 'logistics_partner_verified'
    | 'dispute_resolved'
    | 'payment_reconciled'
    | 'abroad_moderated'
    | 'campaign_managed'
    | 'placement_updated'
    | 'boost_reviewed'
    | 'boost_package_updated'
    | 'resolve_appeal'
    | 'role_changed'
    | 'settings_updated'
    | 'security_admin_recovery';
  targetListingId: string | null;
  targetUserId: string | null;
  reportId: string | null;
  reason: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

// ---- PHASE 3: MARKETLY LOGISTICS ----

export interface LogisticsPartner {
  id: string;
  ownerUserId: string;
  companyName: string;
  slug: string;
  cacNumber: string;
  taxId: string;
  registeredAddress: string;
  representativeName: string;
  licences: string[];
  insurancePolicy: string;
  bankName: string;
  bankAccountMasked: string;
  vehicleTypes: string[];
  serviceCapabilities: string[];
  customsCapable: boolean;
  workingHours: string;
  maxWeightKg: number;
  parcelLimits: string;
  pricingModel: string;
  lossDamagePolicy: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  completedDeliveriesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LogisticsPartnerMember {
  id: string;
  partnerId: string;
  userId: string;
  memberName?: string;
  memberEmail?: string;
  memberRole: 'OWNER' | 'MANAGER' | 'DISPATCHER' | 'RIDER';
  isActive: boolean;
  createdAt: string;
}

export interface LogisticsCoverage {
  id: string;
  partnerId: string;
  originCountry: 'Nigeria' | 'United Kingdom' | 'United States' | 'China';
  originState: string;
  originCity: string;
  destinationState: string;
  destinationCity: string;
  routeType: string;
  estimatedHours: number;
  isActive: boolean;
}

export interface DeliveryRoutePartnerMatch {
  id: string;
  companyName: string;
  slug: string;
  estimatedHours: number | null;
  customsCapable: boolean;
}

export interface DeliveryRequest {
  id: string;
  customerId: string;
  referenceType: 'LISTING' | 'JOB_POST' | 'ABROAD_REQUEST' | 'STANDALONE';
  referenceId: string | null;
  scope: 'within_nigeria' | 'international';
  originCountry: 'Nigeria' | 'United Kingdom' | 'United States' | 'China';
  pickupState: string;
  pickupCity: string;
  pickupArea: string;
  exactPickupAddress: string | null;
  destinationState: string;
  destinationCity: string;
  destinationArea: string;
  exactDestinationAddress: string | null;
  parcelCategory: string;
  itemDescription: string;
  weightKg: number;
  dimensionsCm: string;
  declaredValueNgn: number;
  isFragileOrHighValue: boolean;
  preferredCollectionDate: string | null;
  urgency: 'same_day' | 'scheduled' | 'standard' | 'express';
  insuranceRequired: boolean;
  photos: string[];
  specialInstructions: string;
  status: 'QUOTE_REQUESTED' | 'QUOTE_ACCEPTED' | 'CANCELLED';
  appointedPartnerId: string | null;
  acceptedQuoteId: string | null;
  matchingPartners?: DeliveryRoutePartnerMatch[];
  coverageStatus?: 'MATCHED' | 'AWAITING_PROVIDER';
  createdAt: string;
  updatedAt: string;
}

export interface LogisticsQuote {
  id: string;
  requestId: string;
  partnerId: string;
  partnerName?: string;
  submittedByUserId: string;
  baseChargeNgn: number;
  distanceChargeNgn: number;
  weightChargeNgn: number;
  handlingFeeNgn: number;
  insuranceFeeNgn: number;
  customsEstimateNgn: number;
  totalCostNgn: number;
  dutiesMode: 'INCLUDED' | 'PAYABLE_ON_ARRIVAL' | 'NOT_APPLICABLE';
  expectedCollection: string;
  estimatedDelivery: string;
  note: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  createdAt: string;
  updatedAt: string;
}

export interface Shipment {
  id: string;
  requestId: string;
  quoteId: string;
  customerId: string;
  partnerId: string;
  partnerName?: string;
  trackingCode: string;
  status:
    | 'QUOTE_REQUESTED'
    | 'QUOTE_ACCEPTED'
    | 'AWAITING_COLLECTION'
    | 'COLLECTED'
    | 'EXPORT_PROCESSING'
    | 'IN_TRANSIT'
    | 'ARRIVED_IN_NIGERIA'
    | 'CUSTOMS_CLEARANCE'
    | 'OUT_FOR_DELIVERY'
    | 'DELIVERED'
    | 'DISPUTED'
    | 'RETURNED'
    | 'LOST_OR_DAMAGED';
  collectionOtpPreview?: string | null;
  deliveryOtpPreview?: string | null;
  collectionPhotos: string[];
  deliveryPhotos: string[];
  packageConditionNotes: string;
  recipientConfirmed: boolean;
  podNote: string;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentEvent {
  id: string;
  shipmentId: string;
  actorId: string | null;
  status: string;
  custodyLocation: string;
  conditionNote: string;
  note: string;
  createdAt: string;
}

export interface ShipmentDispute {
  id: string;
  shipmentId: string;
  raisedBy: string;
  reason: string;
  claimAmountNgn: number;
  details: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED';
  resolutionNote: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LogisticsReview {
  id: string;
  shipmentId: string;
  partnerId: string;
  reviewerId: string;
  rating: number;
  comment: string;
  createdAt: string;
}
