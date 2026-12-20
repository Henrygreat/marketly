import crypto from 'node:crypto';
import type {
  BuyerRequest,
  BuyerRequestResponse,
  CallbackRequest,
  ChatMessage,
  Conversation,
  Listing,
  MarketAlert,
  ModerationAppeal,
  ModerationAuditLog,
  ModerationReport,
  Offer,
  Profile,
  SavedSearch,
  SellerReview,
  SystemSettingsConfig,
  VerificationBadgeType,
} from '@/lib/types';
import { hashPassword } from './password';

export interface StoredProfile extends Profile {
  passwordHash: string;
  tokenVersion?: number;
}

export interface VerificationChallengeRecord {
  id: string;
  userId: string;
  channel: 'phone' | 'email' | 'id';
  target: string;
  codeHash: string;
  devCodePreview?: string;
  expiresAt: string;
  verifiedAt: string | null;
  createdAt: string;
}

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface RateLimitEvent {
  userId: string;
  action: string;
  createdAt: string;
}

export interface LocalDatabase {
  adminBootstrapCompletedAt?: string | null;
  sessionEpoch?: string | null;
  systemSettings?: SystemSettingsConfig;
  profiles: StoredProfile[];
  verificationChallenges: VerificationChallengeRecord[];
  verificationDecisions?: Array<{
    id: string;
    targetUserId: string;
    actorId: string | null;
    verificationType: VerificationBadgeType;
    action: 'grant' | 'revoke' | 'review';
    reason: string;
    referenceId: string | null;
    createdAt: string;
  }>;
  passwordResetTokens?: PasswordResetRecord[];
  listings: Listing[];
  savedListings: Array<{ userId: string; listingId: string; createdAt: string }>;
  savedSearches: SavedSearch[];
  alerts: MarketAlert[];
  conversations: Conversation[];
  messages: ChatMessage[];
  offers: Offer[];
  sellerReviews: SellerReview[];
  callbackRequests: CallbackRequest[];
  blocks: Array<{ blockerId: string; blockedId: string; createdAt: string }>;
  reports: ModerationReport[];
  appeals: ModerationAppeal[];
  moderationAuditLogs: ModerationAuditLog[];
  buyerRequests: BuyerRequest[];
  buyerRequestResponses: BuyerRequestResponse[];
  rateLimitEvents: RateLimitEvent[];
}

export function createInitialSeedDatabase(options?: { demoPassword?: string }): LocalDatabase {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();
  const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();

  // Never embed a static shared password; generate random per-seed hashes unless caller injects a test-only value.
  const demoPasswordHash = hashPassword(
    options?.demoPassword || crypto.randomBytes(24).toString('hex')
  );

  const profiles: StoredProfile[] = [
    {
      id: 'user-chinedu',
      fullName: 'Chinedu Okafor',
      email: 'chinedu@techhubikeja.ng',
      phoneE164: '+2348034567890',
      phonePublic: false,
      accountType: 'business',
      businessName: 'TechHub Ikeja',
      businessSlug: 'techhub-ikeja',
      businessBio:
        'Trusted Apple, Samsung, and laptop store at Computer Village, Ikeja. Every device is tested in front of you before payment.',
      openingHours: 'Mon–Sat: 9:00 AM – 6:30 PM',
      websiteUrl: 'https://techhubikeja.ng',
      instagramHandle: '@techhubikeja',
      state: 'Lagos',
      city: 'Ikeja',
      area: 'Otigba Street, Computer Village',
      avatarUrl: null,
      phoneVerified: true,
      emailVerified: true,
      idVerified: true,
      businessVerified: true,
      verifiedSeller: true,
      verifiedProvider: false,
      verifiedLogisticsPartner: false,
      verifiedOverseasAgent: false,
      externalVerified: true,
      externalVerifiedAt: daysAgo(30),
      externalVerificationRef: 'EXT-PARTNER-001',
      role: 'USER',
      isSuspended: false,
      suspensionReason: null,
      lastLoginAt: null,
      lastReauthenticatedAt: null,
      mfaEnabled: false,
      lastActiveAt: hoursAgo(1),
      createdAt: daysAgo(410),
      passwordHash: demoPasswordHash,
      tokenVersion: 1,
    },
    {
      id: 'user-amina',
      fullName: 'Amina Bello',
      email: 'amina.bello@example.ng',
      phoneE164: '+2348091122334',
      phonePublic: false,
      accountType: 'individual',
      businessName: null,
      businessSlug: null,
      businessBio: null,
      openingHours: null,
      websiteUrl: null,
      instagramHandle: null,
      state: 'Abuja (FCT)',
      city: 'Wuse',
      area: 'Wuse Zone 4',
      avatarUrl: null,
      phoneVerified: true,
      emailVerified: true,
      idVerified: false,
      businessVerified: false,
      verifiedSeller: false,
      verifiedProvider: false,
      verifiedLogisticsPartner: false,
      verifiedOverseasAgent: false,
      externalVerified: false,
      externalVerifiedAt: null,
      externalVerificationRef: null,
      role: 'USER',
      isSuspended: false,
      suspensionReason: null,
      lastLoginAt: null,
      lastReauthenticatedAt: null,
      mfaEnabled: false,
      lastActiveAt: hoursAgo(4),
      createdAt: daysAgo(240),
      passwordHash: demoPasswordHash,
      tokenVersion: 1,
    },
    {
      id: 'user-tunde',
      fullName: 'Tunde Adeyemi',
      email: 'tunde@lekkiwheels.ng',
      phoneE164: '+2348023344556',
      phonePublic: false,
      accountType: 'business',
      businessName: 'Lekki Wheels & Motors',
      businessSlug: 'lekki-wheels',
      businessBio:
        'Clean Nigerian-used and Tokunbo cars around Lekki Phase 1 and Chevron. Full VIN check and mechanic inspection welcome.',
      openingHours: 'Mon–Sat: 8:30 AM – 6:00 PM',
      websiteUrl: 'https://lekkiwheels.ng',
      instagramHandle: '@lekkiwheels',
      state: 'Lagos',
      city: 'Lekki',
      area: 'Lekki Phase 1',
      avatarUrl: null,
      phoneVerified: true,
      emailVerified: true,
      idVerified: true,
      businessVerified: true,
      verifiedSeller: false,
      verifiedProvider: false,
      verifiedLogisticsPartner: false,
      verifiedOverseasAgent: false,
      externalVerified: false,
      externalVerifiedAt: null,
      externalVerificationRef: null,
      role: 'USER',
      isSuspended: false,
      suspensionReason: null,
      lastLoginAt: null,
      lastReauthenticatedAt: null,
      mfaEnabled: false,
      lastActiveAt: hoursAgo(2),
      createdAt: daysAgo(520),
      passwordHash: demoPasswordHash,
      tokenVersion: 1,
    },
    {
      id: 'user-funke',
      fullName: 'Funke Balogun',
      email: 'funke.balogun@example.ng',
      phoneE164: '+2348187766554',
      phonePublic: false,
      accountType: 'individual',
      businessName: null,
      businessSlug: null,
      businessBio: null,
      openingHours: null,
      websiteUrl: null,
      instagramHandle: null,
      state: 'Lagos',
      city: 'Yaba',
      area: 'Sabo, Yaba',
      avatarUrl: null,
      phoneVerified: true,
      emailVerified: false,
      idVerified: false,
      businessVerified: false,
      verifiedSeller: false,
      verifiedProvider: false,
      verifiedLogisticsPartner: false,
      verifiedOverseasAgent: false,
      externalVerified: false,
      externalVerifiedAt: null,
      externalVerificationRef: null,
      role: 'USER',
      isSuspended: false,
      suspensionReason: null,
      lastLoginAt: null,
      lastReauthenticatedAt: null,
      mfaEnabled: false,
      lastActiveAt: hoursAgo(6),
      createdAt: daysAgo(95),
      passwordHash: demoPasswordHash,
      tokenVersion: 1,
    },
  ];

  const listings: Listing[] = [
    {
      id: 'lst-iphone-14-pro',
      sellerId: 'user-chinedu',
      title: 'iPhone 14 Pro 256GB Factory Unlocked (Deep Purple)',
      description:
        'Clean UK-used iPhone 14 Pro with 92% battery health, Face ID intact, True Tone working, zero cracks or screen replacement. Comes with original USB-C cable and 7-day shop test warranty at Computer Village.',
      category: 'phones',
      condition: 'foreign_used',
      priceNgn: 920000,
      previousPriceNgn: 965000,
      minOfferNgn: 850000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Ikeja',
      area: 'Computer Village, Ikeja',
      attributes: {
        brand: 'Apple',
        model: 'iPhone 14 Pro',
        storage_gb: '256',
        ram_gb: '6',
        battery_health: 92,
      },
      photos: [
        { id: 'p-1', url: '/seed/iphone-14-pro.svg', caption: 'Front & rear view', order: 0 },
        { id: 'p-2', url: '/seed/phone-box.svg', caption: 'Battery & Face ID check', order: 1 },
      ],
      status: 'active',
      moderationNote: null,
      viewsCount: 284,
      savesCount: 19,
      enquiriesCount: 6,
      isPromoted: true,
      promotedUntil: new Date(now + 7 * 86_400_000).toISOString(),
      renewedAt: hoursAgo(3),
      createdAt: daysAgo(2),
      updatedAt: hoursAgo(3),
    },
    {
      id: 'lst-toyota-corolla-2016',
      sellerId: 'user-tunde',
      title: '2016 Toyota Corolla LE — Tokunbo, Low Mileage',
      description:
        'Accident-free 2016 Toyota Corolla LE cleared through Tin Can port with complete customs papers. Ice-cold AC, reverse camera, smooth automatic gear, fabric interior, ready for inspection with your mechanic in Lekki.',
      category: 'vehicles',
      condition: 'foreign_used',
      priceNgn: 16800000,
      previousPriceNgn: null,
      minOfferNgn: 15800000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Lekki',
      area: 'Lekki Phase 1',
      attributes: {
        make: 'Toyota',
        model: 'Corolla LE',
        year: 2016,
        mileage_km: 84000,
        transmission: 'Automatic',
        fuel_type: 'Petrol',
      },
      photos: [
        { id: 'p-3', url: '/seed/toyota-corolla.svg', caption: 'Exterior front 3/4', order: 0 },
        { id: 'p-4', url: '/seed/car-interior.svg', caption: 'Dashboard & interior', order: 1 },
      ],
      status: 'active',
      moderationNote: null,
      viewsCount: 412,
      savesCount: 31,
      enquiriesCount: 9,
      isPromoted: true,
      promotedUntil: new Date(now + 5 * 86_400_000).toISOString(),
      renewedAt: hoursAgo(5),
      createdAt: daysAgo(3),
      updatedAt: hoursAgo(5),
    },
    {
      id: 'lst-macbook-pro-m2',
      sellerId: 'user-chinedu',
      title: 'MacBook Pro 14" M2 Pro (16GB RAM / 512GB SSD)',
      description:
        'Space Grey MacBook Pro 14-inch M2 Pro in mint condition. Cycle count 46, comes with original 67W MagSafe charger. Great for developers, video editors, and designers.',
      category: 'electronics',
      condition: 'foreign_used',
      priceNgn: 1750000,
      previousPriceNgn: null,
      minOfferNgn: 1600000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Ikeja',
      area: 'Ikeja GRA / Otigba',
      attributes: {
        brand: 'Apple',
        subcategory: 'Laptop',
        warranty: 'Seller 7-day check',
      },
      photos: [{ id: 'p-5', url: '/seed/macbook-pro.svg', caption: 'MacBook Pro 14"', order: 0 }],
      status: 'active',
      moderationNote: null,
      viewsCount: 167,
      savesCount: 14,
      enquiriesCount: 4,
      isPromoted: false,
      promotedUntil: null,
      renewedAt: hoursAgo(9),
      createdAt: daysAgo(4),
      updatedAt: hoursAgo(9),
    },
    {
      id: 'lst-wuse-2bed-flat',
      sellerId: 'user-amina',
      title: 'Spacious 2-Bedroom Apartment in Wuse Zone 4',
      description:
        'Well-maintained 2-bedroom upstairs flat in a serene gated compound. Treated borehole water, prepaid AEDC meter, spacious kitchen with cabinets, and ample parking.',
      category: 'property',
      condition: 'not_applicable',
      priceNgn: 4200000,
      previousPriceNgn: null,
      minOfferNgn: null,
      isNegotiable: true,
      state: 'Abuja (FCT)',
      city: 'Wuse',
      area: 'Wuse Zone 4',
      attributes: {
        listing_purpose: 'For Rent (Yearly)',
        property_type: 'Apartment / Flat',
        bedrooms: '2',
        servicing: 'Prepaid meter, borehole, gated security',
      },
      photos: [{ id: 'p-6', url: '/seed/abuja-flat.svg', caption: 'Living room & exterior', order: 0 }],
      status: 'active',
      moderationNote: null,
      viewsCount: 205,
      savesCount: 22,
      enquiriesCount: 5,
      isPromoted: false,
      promotedUntil: null,
      renewedAt: hoursAgo(14),
      createdAt: daysAgo(5),
      updatedAt: hoursAgo(14),
    },
    {
      id: 'lst-lshape-sofa',
      sellerId: 'user-amina',
      title: '6-Seater L-Shape Fabric Sofa + Center Rug',
      description:
        'Locally handcrafted sturdy mahogany-frame L-shape sofa in warm olive linen fabric. Used for 9 months in a pet-free apartment. Selling because of relocation.',
      category: 'furniture',
      condition: 'nigerian_used',
      priceNgn: 380000,
      previousPriceNgn: 430000,
      minOfferNgn: 340000,
      isNegotiable: true,
      state: 'Abuja (FCT)',
      city: 'Wuse',
      area: 'Wuse II',
      attributes: {
        material: 'Mahogany wood & woven linen',
        dimensions: '260cm x 180cm (6-seater)',
      },
      photos: [{ id: 'p-7', url: '/seed/sofa.svg', caption: 'L-shape sofa', order: 0 }],
      status: 'active',
      moderationNote: null,
      viewsCount: 118,
      savesCount: 9,
      enquiriesCount: 3,
      isPromoted: false,
      promotedUntil: null,
      renewedAt: daysAgo(1),
      createdAt: daysAgo(6),
      updatedAt: daysAgo(1),
    },
    {
      id: 'lst-ecoflow-delta',
      sellerId: 'user-funke',
      title: 'EcoFlow Delta 2 Portable Power Station (1024Wh)',
      description:
        'Brand new sealed EcoFlow Delta 2 LiFePO4 portable power station. Charges 0–80% in 50 minutes, powers laptop, TV, standing fan, and router quietly.',
      category: 'electronics',
      condition: 'brand_new',
      priceNgn: 1150000,
      previousPriceNgn: null,
      minOfferNgn: null,
      isNegotiable: false,
      state: 'Lagos',
      city: 'Yaba',
      area: 'Sabo, Yaba',
      attributes: {
        brand: 'EcoFlow',
        subcategory: 'Power & Solar',
        warranty: '1 year manufacturer',
      },
      photos: [{ id: 'p-8', url: '/seed/power-station.svg', caption: 'EcoFlow Delta 2', order: 0 }],
      status: 'active',
      moderationNote: null,
      viewsCount: 193,
      savesCount: 17,
      enquiriesCount: 4,
      isPromoted: false,
      promotedUntil: null,
      renewedAt: daysAgo(1),
      createdAt: daysAgo(4),
      updatedAt: daysAgo(1),
    },
    {
      id: 'lst-ac-technician',
      sellerId: 'user-tunde',
      title: 'Split & Inverter AC Installation, Gas Refill & Servicing',
      description:
        'Same-day residential and office AC servicing across Lekki, VI, Ikoyi, and Ikeja. Includes coil wash, pressure test, and R410a/R32 refrigerant top-up.',
      category: 'services',
      condition: 'not_applicable',
      priceNgn: 25000,
      previousPriceNgn: null,
      minOfferNgn: null,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Lekki',
      area: 'Lekki / Victoria Island',
      attributes: {
        service_mode: 'On-site (Home / Office)',
        availability: 'Mon–Sat, 8:00 AM – 6:00 PM',
      },
      photos: [{ id: 'p-9', url: '/seed/ac-service.svg', caption: 'AC servicing', order: 0 }],
      status: 'active',
      moderationNote: null,
      viewsCount: 84,
      savesCount: 6,
      enquiriesCount: 2,
      isPromoted: false,
      promotedUntil: null,
      renewedAt: daysAgo(2),
      createdAt: daysAgo(7),
      updatedAt: daysAgo(2),
    },
    {
      id: 'lst-nike-airmax',
      sellerId: 'user-funke',
      title: 'Nike Air Max 90 Essential — EU 43 / UK 8.5',
      description:
        'Original Nike Air Max 90 bought from JD Sports UK. Worn twice indoors, clean sole and original box included.',
      category: 'fashion',
      condition: 'foreign_used',
      priceNgn: 95000,
      previousPriceNgn: null,
      minOfferNgn: 80000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Yaba',
      area: 'Alagomeji, Yaba',
      attributes: {
        brand: 'Nike',
        size: 'EU 43',
      },
      photos: [{ id: 'p-10', url: '/seed/sneakers.svg', caption: 'Nike Air Max 90', order: 0 }],
      status: 'active',
      moderationNote: null,
      viewsCount: 72,
      savesCount: 5,
      enquiriesCount: 1,
      isPromoted: false,
      promotedUntil: null,
      renewedAt: daysAgo(2),
      createdAt: daysAgo(5),
      updatedAt: daysAgo(2),
    },
  ];

  const buyerRequests: BuyerRequest[] = [
    {
      id: 'req-1',
      buyerId: 'user-funke',
      title: 'Looking for clean Toyota Camry 2014–2016 in Lagos',
      category: 'vehicles',
      maxBudgetNgn: 14500000,
      state: 'Lagos',
      city: 'Ikeja',
      description:
        'Need a registered or Tokunbo Toyota Camry with verified mileage under 120,000 km and intact airbags. Ready to inspect this weekend.',
      status: 'open',
      createdAt: daysAgo(1),
    },
    {
      id: 'req-2',
      buyerId: 'user-amina',
      title: 'Need 256GB Samsung Galaxy S23 or iPhone 13 Pro in Abuja',
      category: 'phones',
      maxBudgetNgn: 780000,
      state: 'Abuja (FCT)',
      city: 'Wuse',
      description:
        'Must have zero screen replacement, strong battery health, and receipt or verifiable seller profile.',
      status: 'open',
      createdAt: hoursAgo(12),
    },
  ];

  const savedSearches: SavedSearch[] = [
    {
      id: 'ss-1',
      userId: 'user-funke',
      name: 'iPhones in Lagos under ₦1M',
      query: 'iPhone',
      category: 'phones',
      state: 'Lagos',
      city: '',
      minPrice: null,
      maxPrice: 1000000,
      condition: '',
      attributes: {},
      notifyInApp: true,
      createdAt: daysAgo(3),
    },
  ];

  const alerts: MarketAlert[] = [
    {
      id: 'alt-1',
      userId: 'user-funke',
      type: 'price_drop',
      title: 'Price drop on iPhone 14 Pro 256GB',
      body: 'TechHub Ikeja reduced the price from ₦965,000 to ₦920,000.',
      listingId: 'lst-iphone-14-pro',
      savedSearchId: null,
      isRead: false,
      createdAt: hoursAgo(3),
    },
  ];

  const conversations: Conversation[] = [
    {
      id: 'conv-seed-1',
      listingId: 'lst-iphone-14-pro',
      buyerId: 'user-amina',
      sellerId: 'user-chinedu',
      collectionNote: 'Shop 14, Otigba Street, Computer Village, Ikeja (10am–5pm).',
      shareSellerPhone: false,
      lastMessageAt: daysAgo(1),
      createdAt: daysAgo(2),
    },
  ];

  const messages: ChatMessage[] = [
    {
      id: 'msg-seed-1',
      conversationId: 'conv-seed-1',
      senderId: 'user-amina',
      kind: 'text',
      body: 'Hello, can I check the battery health and Face ID in your shop tomorrow?',
      offerId: null,
      createdAt: daysAgo(2),
    },
    {
      id: 'msg-seed-2',
      conversationId: 'conv-seed-1',
      senderId: 'user-chinedu',
      kind: 'text',
      body: 'Yes ma, available in stock. Come to Otigba Street and test everything before paying.',
      offerId: null,
      createdAt: new Date(new Date(daysAgo(2)).getTime() + 18 * 60_000).toISOString(),
    },
  ];

  const sellerReviews: SellerReview[] = [
    {
      id: 'rev-seed-1',
      sellerId: 'user-chinedu',
      reviewerId: 'user-amina',
      reviewerName: 'Amina Bello',
      conversationId: 'conv-seed-1',
      listingId: 'lst-iphone-14-pro',
      listingTitle: 'iPhone 14 Pro 256GB Factory Unlocked (Deep Purple)',
      rating: 5,
      comment:
        'Device matched the exact battery health advertised and Chinedu let me test Face ID and network before payment.',
      sellerReply: 'Thank you for visiting TechHub Ikeja!',
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1),
    },
  ];

  return {
    adminBootstrapCompletedAt: null,
    profiles,
    verificationChallenges: [],
    passwordResetTokens: [],
    listings,
    savedListings: [{ userId: 'user-funke', listingId: 'lst-iphone-14-pro', createdAt: daysAgo(1) }],
    savedSearches,
    alerts,
    conversations,
    messages,
    offers: [],
    sellerReviews,
    callbackRequests: [],
    blocks: [],
    reports: [],
    appeals: [],
    moderationAuditLogs: [],
    buyerRequests,
    buyerRequestResponses: [],
    rateLimitEvents: [],
  };
}
