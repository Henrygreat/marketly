import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BuyerRequest,
  BuyerRequestResponse,
  CategorySlug,
  ChatMessage,
  ConversationDetail,
  Listing,
  ListingCondition,
  ListingPhoto,
  ListingStatus,
  ListingWithSeller,
  MarketAlert,
  ModerationAuditLog,
  ModerationReport,
  Offer,
  Profile,
  PublicSellerProfile,
  SavedSearch,
} from '@/lib/types';
import { formatNaira } from '@/lib/format';
import { normalizeNigerianPhone } from '@/lib/nigeria';
import { hashCode, hashPassword, verifyPassword } from './auth';
import { AppError } from './errors';
import { listingMatchesSavedSearch, matchesAttributeFilters } from './matching';
import { deliverVerificationCode } from './notifications';
import { RATE_LIMIT_RULES, RateLimitError, type RateLimitRule } from './rate-limit';
import { createInitialSeedDatabase, type LocalDatabase, type StoredProfile } from './seed-data';

export { AppError };

const DATA_DIR = path.join(process.cwd(), '.local-data');
const DB_FILE = path.join(DATA_DIR, 'marketly-db.json');

function ensureDbFile(): LocalDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seed = createInitialSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    return JSON.parse(raw) as LocalDatabase;
  } catch {
    const seed = createInitialSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
}

function saveDb(db: LocalDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tempFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, DB_FILE);
}

export function toPublicSeller(
  profile: StoredProfile | Profile,
  includePhone = false
): PublicSellerProfile {
  return {
    id: profile.id,
    fullName: profile.fullName,
    accountType: profile.accountType,
    businessName: profile.businessName,
    businessSlug: profile.businessSlug,
    businessBio: profile.businessBio,
    openingHours: profile.openingHours,
    state: profile.state,
    city: profile.city,
    area: profile.area,
    avatarUrl: profile.avatarUrl,
    phoneVerified: profile.phoneVerified,
    emailVerified: profile.emailVerified,
    idVerified: profile.idVerified,
    isSuspended: profile.isSuspended,
    createdAt: profile.createdAt,
    phoneE164: includePhone || profile.phonePublic ? profile.phoneE164 : null,
  };
}

export function stripPrivateProfile(profile: StoredProfile): Profile {
  const { passwordHash: _ignored, ...rest } = profile;
  return rest;
}

function enforceRateLimit(db: LocalDatabase, userId: string, action: RateLimitRule['action']): void {
  const rule = RATE_LIMIT_RULES[action];
  const cutoff = Date.now() - rule.windowMs;
  db.rateLimitEvents = db.rateLimitEvents.filter((ev) => new Date(ev.createdAt).getTime() > cutoff);
  const recentCount = db.rateLimitEvents.filter(
    (ev) => ev.userId === userId && ev.action === action
  ).length;
  if (recentCount >= rule.maxRequests) {
    throw new RateLimitError(
      `Too many requests for ${action.replace('_', ' ')}. Please wait a moment and try again.`,
      Math.ceil(rule.windowMs / 1000)
    );
  }
  db.rateLimitEvents.push({
    userId,
    action,
    createdAt: new Date().toISOString(),
  });
}

function requireActiveProfile(db: LocalDatabase, userId: string | null): StoredProfile {
  if (!userId) {
    throw new AppError('Authentication required. Please sign in to continue.', 401);
  }
  const user = db.profiles.find((p) => p.id === userId);
  if (!user) {
    throw new AppError('Account not found.', 401);
  }
  if (user.isSuspended) {
    throw new AppError(
      `Your account is suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
      403
    );
  }
  return user;
}

function requireAdmin(db: LocalDatabase, userId: string | null): StoredProfile {
  const user = requireActiveProfile(db, userId);
  if (!user.isAdmin) {
    throw new AppError('Moderator permissions required.', 403);
  }
  return user;
}

function triggerSavedSearchAlertsForListing(db: LocalDatabase, listing: Listing): void {
  for (const ss of db.savedSearches) {
    if (!ss.notifyInApp || ss.userId === listing.sellerId) continue;
    if (listingMatchesSavedSearch(listing, ss)) {
      const alreadyNotified = db.alerts.some(
        (a) =>
          a.userId === ss.userId &&
          a.listingId === listing.id &&
          a.savedSearchId === ss.id &&
          a.type === 'saved_search_match'
      );
      if (!alreadyNotified) {
        db.alerts.unshift({
          id: `alt-${crypto.randomUUID().slice(0, 8)}`,
          userId: ss.userId,
          type: 'saved_search_match',
          title: `New match for "${ss.name}"`,
          body: `${listing.title} — ${formatNaira(listing.priceNgn)} in ${listing.city}, ${listing.state}.`,
          listingId: listing.id,
          savedSearchId: ss.id,
          isRead: false,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
}

function triggerPriceDropAlerts(
  db: LocalDatabase,
  listing: Listing,
  oldPrice: number,
  newPrice: number
): void {
  if (newPrice >= oldPrice) return;
  const savers = db.savedListings.filter((s) => s.listingId === listing.id);
  for (const saver of savers) {
    if (saver.userId === listing.sellerId) continue;
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: saver.userId,
      type: 'price_drop',
      title: `Price dropped on ${listing.title}`,
      body: `Reduced from ${formatNaira(oldPrice)} to ${formatNaira(newPrice)}.`,
      listingId: listing.id,
      savedSearchId: null,
      isRead: false,
      createdAt: new Date().toISOString(),
    });
  }
}

export interface SearchListingsParams {
  query?: string;
  category?: CategorySlug | '';
  state?: string;
  city?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  condition?: ListingCondition | '';
  postedWithin?: '24h' | '7d' | '30d' | 'any';
  attributes?: Record<string, string>;
  sort?: 'newest' | 'price_asc' | 'price_desc';
  includeStatuses?: ListingStatus[];
  sellerId?: string;
  viewerId?: string | null;
}

export const localStore = {
  // ---- AUTH & PROFILES ----
  registerUser(input: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    state: string;
    city: string;
    area?: string;
    accountType?: 'individual' | 'business';
    businessName?: string;
    businessBio?: string;
    openingHours?: string;
  }): Profile {
    const db = ensureDbFile();
    const emailNorm = input.email.trim().toLowerCase();
    if (!emailNorm.includes('@')) {
      throw new AppError('Please provide a valid email address.', 400);
    }
    if (input.password.length < 6) {
      throw new AppError('Password must be at least 6 characters.', 400);
    }
    if (db.profiles.some((p) => p.email.toLowerCase() === emailNorm)) {
      throw new AppError('An account with this email already exists.', 409);
    }
    let phoneE164: string | null = null;
    if (input.phone && input.phone.trim()) {
      phoneE164 = normalizeNigerianPhone(input.phone.trim());
      if (!phoneE164) {
        throw new AppError('Enter a valid Nigerian +234 phone number (e.g. +2348031234567 or 08031234567).', 400);
      }
    }

    const businessName =
      input.accountType === 'business' && input.businessName?.trim()
        ? input.businessName.trim()
        : null;
    const baseSlug = businessName
      ? businessName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : null;
    const businessSlug = baseSlug
      ? db.profiles.some((p) => p.businessSlug === baseSlug)
        ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`
        : baseSlug
      : null;

    const newProfile: StoredProfile = {
      id: `user-${crypto.randomUUID().slice(0, 8)}`,
      fullName: input.fullName.trim(),
      email: emailNorm,
      phoneE164,
      phonePublic: false,
      accountType: input.accountType ?? 'individual',
      businessName,
      businessSlug,
      businessBio: input.businessBio?.trim() || null,
      openingHours: input.openingHours?.trim() || null,
      state: input.state,
      city: input.city,
      area: input.area?.trim() || input.city,
      avatarUrl: null,
      phoneVerified: false,
      emailVerified: false,
      idVerified: false,
      isAdmin: false,
      isSuspended: false,
      suspensionReason: null,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(input.password),
    };

    db.profiles.push(newProfile);
    saveDb(db);
    return stripPrivateProfile(newProfile);
  },

  loginWithCredentials(emailOrPhone: string, password: string): Profile {
    const db = ensureDbFile();
    const raw = emailOrPhone.trim();
    const normalizedPhone = normalizeNigerianPhone(raw);
    const user = db.profiles.find(
      (p) =>
        p.email.toLowerCase() === raw.toLowerCase() ||
        (normalizedPhone && p.phoneE164 === normalizedPhone)
    );
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new AppError('Invalid email/phone or password.', 401);
    }
    if (user.isSuspended) {
      throw new AppError(
        `This account has been suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
        403
      );
    }
    return stripPrivateProfile(user);
  },

  getProfile(userId: string): Profile | null {
    const db = ensureDbFile();
    const user = db.profiles.find((p) => p.id === userId);
    return user ? stripPrivateProfile(user) : null;
  },

  getDemoDirectory(): Array<{
    id: string;
    fullName: string;
    email: string;
    roleLabel: string;
    accountType: 'individual' | 'business';
    isAdmin: boolean;
  }> {
    const db = ensureDbFile();
    return db.profiles.slice(0, 5).map((p) => ({
      id: p.id,
      fullName: p.fullName,
      email: p.email,
      roleLabel: p.isAdmin
        ? 'Moderator / Admin'
        : p.businessName
          ? `Business Seller (${p.businessName})`
          : `Member (${p.city}, ${p.state})`,
      accountType: p.accountType,
      isAdmin: p.isAdmin,
    }));
  },

  updateOwnProfile(
    userId: string | null,
    updates: {
      fullName?: string;
      phone?: string;
      phonePublic?: boolean;
      state?: string;
      city?: string;
      area?: string;
      accountType?: 'individual' | 'business';
      businessName?: string | null;
      businessBio?: string | null;
      openingHours?: string | null;
    }
  ): Profile {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);

    if (updates.fullName !== undefined) user.fullName = updates.fullName.trim();
    if (updates.phone !== undefined) {
      if (!updates.phone.trim()) {
        user.phoneE164 = null;
        user.phoneVerified = false;
      } else {
        const parsed = normalizeNigerianPhone(updates.phone.trim());
        if (!parsed) {
          throw new AppError('Invalid Nigerian +234 phone number.', 400);
        }
        if (parsed !== user.phoneE164) {
          user.phoneE164 = parsed;
          user.phoneVerified = false; // Changing phone resets verification badge until re-verified
        }
      }
    }
    if (updates.phonePublic !== undefined) user.phonePublic = updates.phonePublic;
    if (updates.state !== undefined) user.state = updates.state;
    if (updates.city !== undefined) user.city = updates.city;
    if (updates.area !== undefined) user.area = updates.area.trim() || null;
    if (updates.accountType !== undefined) user.accountType = updates.accountType;
    if (updates.businessName !== undefined) {
      user.businessName = updates.businessName?.trim() || null;
      if (user.businessName && !user.businessSlug) {
        const baseSlug = user.businessName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        user.businessSlug = db.profiles.some((p) => p.businessSlug === baseSlug && p.id !== user.id)
          ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`
          : baseSlug;
      }
    }
    if (updates.businessBio !== undefined) user.businessBio = updates.businessBio?.trim() || null;
    if (updates.openingHours !== undefined) user.openingHours = updates.openingHours?.trim() || null;

    saveDb(db);
    return stripPrivateProfile(user);
  },

  // Verification challenges: badge is ONLY awarded after verification check passes
  async requestVerificationChallenge(
    userId: string | null,
    channel: 'phone' | 'email' | 'id',
    targetOverride?: string
  ): Promise<{
    challengeId: string;
    channel: string;
    target: string;
    deliveredExternally: boolean;
    provider: string;
    devHintCode?: string;
  }> {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    enforceRateLimit(db, user.id, 'request_verification');

    let target = '';
    if (channel === 'phone') {
      const candidate = targetOverride ? normalizeNigerianPhone(targetOverride) : user.phoneE164;
      if (!candidate) {
        throw new AppError('Add a valid Nigerian +234 phone number before requesting verification.', 400);
      }
      user.phoneE164 = candidate;
      target = candidate;
    } else if (channel === 'email') {
      target = user.email;
    } else {
      target = targetOverride?.trim() || `NIN/CAC Check for ${user.fullName}`;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const challenge = {
      id: `vch-${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      channel,
      target,
      codeHash: hashCode(code),
      devCodePreview: code,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      verifiedAt: null,
      createdAt: new Date().toISOString(),
    };
    db.verificationChallenges.push(challenge);
    saveDb(db);

    const delivery = await deliverVerificationCode({
      channel,
      target,
      code,
      fullName: user.fullName,
    });

    return {
      challengeId: challenge.id,
      channel,
      target,
      deliveredExternally: delivery.deliveredExternally,
      provider: delivery.provider,
      devHintCode: delivery.devHintCode,
    };
  },

  confirmVerificationChallenge(
    userId: string | null,
    challengeId: string,
    code: string
  ): Profile {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const challenge = db.verificationChallenges.find(
      (c) => c.id === challengeId && c.userId === user.id
    );
    if (!challenge) {
      throw new AppError('Verification challenge not found.', 404);
    }
    if (challenge.verifiedAt) {
      throw new AppError('This verification code was already used.', 400);
    }
    if (new Date(challenge.expiresAt).getTime() < Date.now()) {
      throw new AppError('Verification code expired. Request a new code.', 400);
    }
    if (hashCode(code.trim()) !== challenge.codeHash) {
      throw new AppError('Incorrect verification code.', 400);
    }

    challenge.verifiedAt = new Date().toISOString();
    if (challenge.channel === 'phone') user.phoneVerified = true;
    if (challenge.channel === 'email') user.emailVerified = true;
    if (challenge.channel === 'id') user.idVerified = true;

    saveDb(db);
    return stripPrivateProfile(user);
  },

  // ---- LISTINGS ----
  searchListings(params: SearchListingsParams): ListingWithSeller[] {
    const db = ensureDbFile();
    const statuses = params.includeStatuses ?? ['active'];
    const profileMap = new Map(db.profiles.map((p) => [p.id, p]));
    const savedSet = new Set(
      params.viewerId
        ? db.savedListings.filter((s) => s.userId === params.viewerId).map((s) => s.listingId)
        : []
    );

    const now = Date.now();
    const withinMs =
      params.postedWithin === '24h'
        ? 86_400_000
        : params.postedWithin === '7d'
          ? 7 * 86_400_000
          : params.postedWithin === '30d'
            ? 30 * 86_400_000
            : null;

    const results = db.listings.filter((l) => {
      if (!statuses.includes(l.status)) return false;
      const seller = profileMap.get(l.sellerId);
      if (!seller) return false;
      if (seller.isSuspended && l.sellerId !== params.viewerId) return false;
      if (params.sellerId && l.sellerId !== params.sellerId) return false;
      if (params.category && l.category !== params.category) return false;
      if (params.state && l.state !== params.state) return false;
      if (params.city && l.city !== params.city) return false;
      if (params.condition && l.condition !== params.condition) return false;
      if (params.minPrice !== null && params.minPrice !== undefined && l.priceNgn < params.minPrice)
        return false;
      if (params.maxPrice !== null && params.maxPrice !== undefined && l.priceNgn > params.maxPrice)
        return false;
      if (withinMs && now - new Date(l.renewedAt).getTime() > withinMs) return false;

      if (params.query?.trim()) {
        const q = params.query.trim().toLowerCase();
        const attrValues = Object.values(l.attributes).join(' ').toLowerCase();
        const hay = `${l.title} ${l.description} ${l.area} ${l.city} ${l.state} ${attrValues}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (!matchesAttributeFilters(l.attributes, params.attributes)) return false;

      return true;
    });

    const sortMode = params.sort ?? 'newest';
    results.sort((a, b) => {
      // Promoted listings appear first when active and not expired in newest sort
      if (sortMode === 'newest') {
        const aPromoted = a.isPromoted && (!a.promotedUntil || new Date(a.promotedUntil).getTime() > now);
        const bPromoted = b.isPromoted && (!b.promotedUntil || new Date(b.promotedUntil).getTime() > now);
        if (aPromoted !== bPromoted) return aPromoted ? -1 : 1;
        return new Date(b.renewedAt).getTime() - new Date(a.renewedAt).getTime();
      }
      if (sortMode === 'price_asc') return a.priceNgn - b.priceNgn;
      return b.priceNgn - a.priceNgn;
    });

    return results.map((l) => ({
      ...l,
      seller: toPublicSeller(profileMap.get(l.sellerId)!),
      isSaved: savedSet.has(l.id),
    }));
  },

  getListingById(listingId: string, viewerId?: string | null, incrementView = false): ListingWithSeller | null {
    const db = ensureDbFile();
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) return null;

    const viewer = viewerId ? db.profiles.find((p) => p.id === viewerId) : null;
    const isOwnerOrAdmin = viewer && (viewer.id === listing.sellerId || viewer.isAdmin);
    if ((listing.status === 'draft' || listing.status === 'removed') && !isOwnerOrAdmin) {
      return null;
    }

    const seller = db.profiles.find((p) => p.id === listing.sellerId);
    if (!seller) return null;
    if (seller.isSuspended && !isOwnerOrAdmin) return null;

    if (incrementView && listing.status === 'active' && viewerId !== listing.sellerId) {
      listing.viewsCount += 1;
      saveDb(db);
    }

    const isSaved = viewerId
      ? db.savedListings.some((s) => s.userId === viewerId && s.listingId === listing.id)
      : false;

    return {
      ...listing,
      seller: toPublicSeller(seller),
      isSaved,
    };
  },

  getRelatedListings(listing: Listing, viewerId?: string | null, limit = 4): ListingWithSeller[] {
    return this.searchListings({
      category: listing.category,
      viewerId,
    })
      .filter((item) => item.id !== listing.id)
      .slice(0, limit);
  },

  createListing(
    userId: string | null,
    input: {
      title: string;
      description: string;
      category: CategorySlug;
      condition: ListingCondition;
      priceNgn: number;
      isNegotiable: boolean;
      state: string;
      city: string;
      area: string;
      attributes: Record<string, string | number | boolean | null>;
      photos: ListingPhoto[];
      status: 'draft' | 'active';
      isPromoted?: boolean;
    }
  ): Listing {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    enforceRateLimit(db, user.id, 'create_listing');

    const now = new Date().toISOString();
    const allowPromoted = Boolean(input.isPromoted && user.isAdmin);
    const listing: Listing = {
      id: `lst-${crypto.randomUUID().slice(0, 8)}`,
      sellerId: user.id,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      condition: input.condition,
      priceNgn: Math.round(input.priceNgn),
      previousPriceNgn: null,
      isNegotiable: input.isNegotiable,
      state: input.state,
      city: input.city,
      area: input.area.trim(),
      attributes: input.attributes ?? {},
      photos: input.photos.map((p, idx) => ({ ...p, order: idx })),
      status: input.status,
      viewsCount: 0,
      savesCount: 0,
      enquiriesCount: 0,
      isPromoted: allowPromoted,
      promotedUntil: allowPromoted ? new Date(Date.now() + 7 * 86_400_000).toISOString() : null,
      renewedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    db.listings.unshift(listing);
    if (listing.status === 'active') {
      triggerSavedSearchAlertsForListing(db, listing);
    }
    saveDb(db);
    return listing;
  },

  updateListing(
    userId: string | null,
    listingId: string,
    updates: Partial<{
      title: string;
      description: string;
      category: CategorySlug;
      condition: ListingCondition;
      priceNgn: number;
      isNegotiable: boolean;
      state: string;
      city: string;
      area: string;
      attributes: Record<string, string | number | boolean | null>;
      photos: ListingPhoto[];
      status: ListingStatus;
      renew: boolean;
      isPromoted: boolean;
    }>
  ): Listing {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new AppError('Listing not found.', 404);
    }
    if (listing.sellerId !== user.id && !user.isAdmin) {
      throw new AppError('You can only edit your own listings.', 403);
    }
    if (listing.status === 'removed' && !user.isAdmin) {
      throw new AppError('Removed listings cannot be republished without moderator review.', 403);
    }

    const oldStatus = listing.status;
    const oldPrice = listing.priceNgn;

    if (updates.title !== undefined) listing.title = updates.title.trim();
    if (updates.description !== undefined) listing.description = updates.description.trim();
    if (updates.category !== undefined) listing.category = updates.category;
    if (updates.condition !== undefined) listing.condition = updates.condition;
    if (updates.priceNgn !== undefined) {
      const nextPrice = Math.round(updates.priceNgn);
      if (nextPrice < oldPrice && listing.status === 'active') {
        listing.previousPriceNgn = oldPrice;
        triggerPriceDropAlerts(db, listing, oldPrice, nextPrice);
      }
      listing.priceNgn = nextPrice;
    }
    if (updates.isNegotiable !== undefined) listing.isNegotiable = updates.isNegotiable;
    if (updates.state !== undefined) listing.state = updates.state;
    if (updates.city !== undefined) listing.city = updates.city;
    if (updates.area !== undefined) listing.area = updates.area.trim();
    if (updates.attributes !== undefined) listing.attributes = updates.attributes;
    if (updates.photos !== undefined) {
      listing.photos = updates.photos.map((p, idx) => ({ ...p, order: idx }));
    }
    if (updates.status !== undefined) {
      if (updates.status === 'removed' && !user.isAdmin) {
        throw new AppError('Only moderators can mark a listing as removed.', 403);
      }
      listing.status = updates.status;
    }
    if (updates.renew) {
      listing.renewedAt = new Date().toISOString();
    }
    if (updates.isPromoted !== undefined) {
      if (!user.isAdmin) {
        throw new AppError('Sponsored placements require moderator or billing approval.', 403);
      }
      listing.isPromoted = updates.isPromoted;
      listing.promotedUntil = updates.isPromoted
        ? new Date(Date.now() + 7 * 86_400_000).toISOString()
        : null;
    }

    listing.updatedAt = new Date().toISOString();
    if (oldStatus !== 'active' && listing.status === 'active') {
      listing.renewedAt = listing.updatedAt;
      triggerSavedSearchAlertsForListing(db, listing);
    }

    saveDb(db);
    return listing;
  },

  deleteDraftListing(userId: string | null, listingId: string): void {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const idx = db.listings.findIndex((l) => l.id === listingId);
    if (idx === -1) throw new AppError('Listing not found.', 404);
    const listing = db.listings[idx];
    if (listing.sellerId !== user.id) {
      throw new AppError('You can only delete your own listings.', 403);
    }
    if (listing.status !== 'draft') {
      throw new AppError('Only draft listings can be deleted permanently.', 400);
    }
    db.listings.splice(idx, 1);
    saveDb(db);
  },

  // ---- SAVED ITEMS, SEARCHES & ALERTS ----
  toggleSavedListing(userId: string | null, listingId: string): { saved: boolean; savesCount: number } {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) throw new AppError('Listing not found.', 404);

    const existingIdx = db.savedListings.findIndex(
      (s) => s.userId === user.id && s.listingId === listingId
    );
    let saved = false;
    if (existingIdx >= 0) {
      db.savedListings.splice(existingIdx, 1);
      listing.savesCount = Math.max(0, listing.savesCount - 1);
      saved = false;
    } else {
      db.savedListings.push({
        userId: user.id,
        listingId,
        createdAt: new Date().toISOString(),
      });
      listing.savesCount += 1;
      saved = true;
    }
    saveDb(db);
    return { saved, savesCount: listing.savesCount };
  },

  getSavedListings(userId: string | null): ListingWithSeller[] {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const savedIds = new Set(
      db.savedListings.filter((s) => s.userId === user.id).map((s) => s.listingId)
    );
    const profileMap = new Map(db.profiles.map((p) => [p.id, p]));
    return db.listings
      .filter((l) => savedIds.has(l.id) && l.status !== 'removed')
      .map((l) => ({
        ...l,
        seller: toPublicSeller(profileMap.get(l.sellerId)!),
        isSaved: true,
      }));
  },

  getSavedSearchesAndAlerts(userId: string | null): {
    savedSearches: SavedSearch[];
    alerts: MarketAlert[];
  } {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    return {
      savedSearches: db.savedSearches.filter((s) => s.userId === user.id),
      alerts: db.alerts.filter((a) => a.userId === user.id),
    };
  },

  createSavedSearch(
    userId: string | null,
    input: Omit<SavedSearch, 'id' | 'userId' | 'createdAt'>
  ): SavedSearch {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const created: SavedSearch = {
      id: `ss-${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      name: input.name.trim(),
      query: input.query.trim(),
      category: input.category,
      state: input.state,
      city: input.city,
      minPrice: input.minPrice,
      maxPrice: input.maxPrice,
      condition: input.condition,
      attributes: input.attributes ?? {},
      notifyInApp: input.notifyInApp,
      createdAt: new Date().toISOString(),
    };
    db.savedSearches.unshift(created);
    saveDb(db);
    return created;
  },

  deleteSavedSearch(userId: string | null, savedSearchId: string): void {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const idx = db.savedSearches.findIndex((s) => s.id === savedSearchId);
    if (idx === -1) throw new AppError('Saved search not found.', 404);
    if (db.savedSearches[idx].userId !== user.id) {
      throw new AppError('You can only delete your own saved searches.', 403);
    }
    db.savedSearches.splice(idx, 1);
    saveDb(db);
  },

  markAlertRead(userId: string | null, alertId: string): void {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    if (alertId === 'all') {
      for (const a of db.alerts) {
        if (a.userId === user.id) a.isRead = true;
      }
      saveDb(db);
      return;
    }
    const alert = db.alerts.find((a) => a.id === alertId);
    if (!alert) throw new AppError('Alert not found.', 404);
    if (alert.userId !== user.id) throw new AppError('Forbidden.', 403);
    alert.isRead = true;
    saveDb(db);
  },

  // ---- CONVERSATIONS, MESSAGES & STRUCTURED OFFERS ----
  listUserConversations(userId: string | null): ConversationDetail[] {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const convs = db.conversations
      .filter((c) => c.buyerId === user.id || c.sellerId === user.id)
      .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());

    return convs
      .map((conv) => this.buildConversationDetail(db, conv.id, user.id))
      .filter((item): item is ConversationDetail => item !== null);
  },

  buildConversationDetail(
    db: LocalDatabase,
    conversationId: string,
    viewerId: string
  ): ConversationDetail | null {
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv) return null;
    if (conv.buyerId !== viewerId && conv.sellerId !== viewerId) {
      throw new AppError('You do not have permission to view this conversation.', 403);
    }
    const listing = db.listings.find((l) => l.id === conv.listingId);
    const buyer = db.profiles.find((p) => p.id === conv.buyerId);
    const seller = db.profiles.find((p) => p.id === conv.sellerId);
    if (!listing || !buyer || !seller) return null;

    const messages = db.messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const offers = db.offers
      .filter((o) => o.conversationId === conv.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const otherId = conv.buyerId === viewerId ? conv.sellerId : conv.buyerId;
    const blockedByMe = db.blocks.some((b) => b.blockerId === viewerId && b.blockedId === otherId);
    const blockedByOther = db.blocks.some((b) => b.blockerId === otherId && b.blockedId === viewerId);

    return {
      conversation: conv,
      listing,
      buyer: toPublicSeller(buyer, false),
      seller: toPublicSeller(seller, conv.shareSellerPhone),
      messages,
      offers,
      blockedByMe,
      blockedByOther,
    };
  },

  getConversationDetail(userId: string | null, conversationId: string): ConversationDetail {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const detail = this.buildConversationDetail(db, conversationId, user.id);
    if (!detail) {
      throw new AppError('Conversation not found.', 404);
    }
    return detail;
  },

  startOrGetConversation(
    userId: string | null,
    input: {
      listingId: string;
      initialMessage?: string;
      offerAmountNgn?: number;
      offerNote?: string;
    }
  ): ConversationDetail {
    const db = ensureDbFile();
    const buyer = requireActiveProfile(db, userId);
    const listing = db.listings.find((l) => l.id === input.listingId);
    if (!listing || listing.status === 'draft' || listing.status === 'removed') {
      throw new AppError('Listing is not available.', 404);
    }
    if (listing.sellerId === buyer.id) {
      throw new AppError('You cannot start a buyer enquiry on your own listing.', 400);
    }
    const seller = db.profiles.find((p) => p.id === listing.sellerId);
    if (!seller || seller.isSuspended) {
      throw new AppError('Seller is unavailable.', 400);
    }

    const blocked = db.blocks.some(
      (b) =>
        (b.blockerId === buyer.id && b.blockedId === seller.id) ||
        (b.blockerId === seller.id && b.blockedId === buyer.id)
    );
    if (blocked) {
      throw new AppError('Messaging is unavailable because one account has blocked the other.', 403);
    }

    let conv = db.conversations.find(
      (c) => c.listingId === listing.id && c.buyerId === buyer.id
    );
    const now = new Date().toISOString();

    if (!conv) {
      conv = {
        id: `conv-${crypto.randomUUID().slice(0, 8)}`,
        listingId: listing.id,
        buyerId: buyer.id,
        sellerId: seller.id,
        collectionNote: null,
        shareSellerPhone: false,
        lastMessageAt: now,
        createdAt: now,
      };
      db.conversations.push(conv);
      listing.enquiriesCount += 1;
    }

    if (input.initialMessage?.trim()) {
      enforceRateLimit(db, buyer.id, 'send_message');
      db.messages.push({
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        conversationId: conv.id,
        senderId: buyer.id,
        kind: 'text',
        body: input.initialMessage.trim(),
        offerId: null,
        createdAt: now,
      });
      conv.lastMessageAt = now;
    }

    if (input.offerAmountNgn && input.offerAmountNgn > 0) {
      enforceRateLimit(db, buyer.id, 'create_offer');
      this.appendOfferInternal(db, conv, buyer.id, input.offerAmountNgn, input.offerNote);
    }

    saveDb(db);
    return this.buildConversationDetail(db, conv.id, buyer.id)!;
  },

  sendMessage(
    userId: string | null,
    conversationId: string,
    body: string,
    kind: 'text' | 'collection_details' = 'text'
  ): ConversationDetail {
    const db = ensureDbFile();
    const sender = requireActiveProfile(db, userId);
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.buyerId !== sender.id && conv.sellerId !== sender.id) {
      throw new AppError('You are not a participant in this conversation.', 403);
    }

    const otherId = conv.buyerId === sender.id ? conv.sellerId : conv.buyerId;
    const isBlocked = db.blocks.some(
      (b) =>
        (b.blockerId === sender.id && b.blockedId === otherId) ||
        (b.blockerId === otherId && b.blockedId === sender.id)
    );
    if (isBlocked) {
      throw new AppError('You cannot send messages in a blocked conversation.', 403);
    }

    enforceRateLimit(db, sender.id, 'send_message');

    const trimmed = body.trim();
    if (!trimmed) throw new AppError('Message cannot be empty.', 400);

    const now = new Date().toISOString();
    if (kind === 'collection_details') {
      if (conv.sellerId !== sender.id) {
        throw new AppError('Only the seller can share private collection details.', 403);
      }
      conv.collectionNote = trimmed;
    }

    db.messages.push({
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      conversationId: conv.id,
      senderId: sender.id,
      kind,
      body: trimmed,
      offerId: null,
      createdAt: now,
    });
    conv.lastMessageAt = now;
    saveDb(db);
    return this.buildConversationDetail(db, conv.id, sender.id)!;
  },

  toggleShareSellerPhone(userId: string | null, conversationId: string, share: boolean): ConversationDetail {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.sellerId !== user.id) {
      throw new AppError('Only the seller can choose to share their phone number.', 403);
    }
    conv.shareSellerPhone = share;
    const now = new Date().toISOString();
    db.messages.push({
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      conversationId: conv.id,
      senderId: user.id,
      kind: 'system',
      body: share
        ? 'Seller shared their +234 contact number for collection coordination.'
        : 'Seller hid their +234 contact number.',
      offerId: null,
      createdAt: now,
    });
    conv.lastMessageAt = now;
    saveDb(db);
    return this.buildConversationDetail(db, conv.id, user.id)!;
  },

  appendOfferInternal(
    db: LocalDatabase,
    conv: { id: string; listingId: string; buyerId: string; sellerId: string; lastMessageAt: string },
    actorId: string,
    amountNgn: number,
    note?: string,
    parentOfferId?: string | null
  ): Offer {
    const now = new Date().toISOString();
    const proposedBy: 'buyer' | 'seller' = actorId === conv.buyerId ? 'buyer' : 'seller';

    // Supersede any existing pending offer in this conversation if proposing new/counter
    for (const existing of db.offers) {
      if (existing.conversationId === conv.id && existing.status === 'pending') {
        existing.status = parentOfferId === existing.id ? 'countered' : 'declined';
        existing.updatedAt = now;
      }
    }

    const offer: Offer = {
      id: `off-${crypto.randomUUID().slice(0, 8)}`,
      conversationId: conv.id,
      listingId: conv.listingId,
      buyerId: conv.buyerId,
      sellerId: conv.sellerId,
      amountNgn: Math.round(amountNgn),
      proposedBy,
      note: note?.trim() || null,
      status: 'pending',
      parentOfferId: parentOfferId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    db.offers.push(offer);

    db.messages.push({
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      conversationId: conv.id,
      senderId: actorId,
      kind: 'offer',
      body:
        proposedBy === 'buyer'
          ? `Sent an offer of ${formatNaira(offer.amountNgn)}${offer.note ? ` — "${offer.note}"` : ''}`
          : `Sent a counter-offer of ${formatNaira(offer.amountNgn)}${offer.note ? ` — "${offer.note}"` : ''}`,
      offerId: offer.id,
      createdAt: now,
    });
    conv.lastMessageAt = now;
    return offer;
  },

  createOffer(
    userId: string | null,
    conversationId: string,
    amountNgn: number,
    note?: string
  ): ConversationDetail {
    const db = ensureDbFile();
    const actor = requireActiveProfile(db, userId);
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.buyerId !== actor.id && conv.sellerId !== actor.id) {
      throw new AppError('You are not a participant in this conversation.', 403);
    }
    if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
      throw new AppError('Offer amount must be greater than ₦0.', 400);
    }
    const otherId = conv.buyerId === actor.id ? conv.sellerId : conv.buyerId;
    if (
      db.blocks.some(
        (b) =>
          (b.blockerId === actor.id && b.blockedId === otherId) ||
          (b.blockerId === otherId && b.blockedId === actor.id)
      )
    ) {
      throw new AppError('Cannot send offers in a blocked conversation.', 403);
    }

    enforceRateLimit(db, actor.id, 'create_offer');
    this.appendOfferInternal(db, conv, actor.id, amountNgn, note);
    saveDb(db);
    return this.buildConversationDetail(db, conv.id, actor.id)!;
  },

  respondToOffer(
    userId: string | null,
    offerId: string,
    action: 'accept' | 'decline' | 'counter' | 'withdraw',
    counterAmountNgn?: number,
    note?: string
  ): ConversationDetail {
    const db = ensureDbFile();
    const actor = requireActiveProfile(db, userId);
    const offer = db.offers.find((o) => o.id === offerId);
    if (!offer) throw new AppError('Offer not found.', 404);
    if (offer.buyerId !== actor.id && offer.sellerId !== actor.id) {
      throw new AppError('You do not have permission to act on this offer.', 403);
    }

    const conv = db.conversations.find((c) => c.id === offer.conversationId);
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (offer.status !== 'pending') {
      throw new AppError('Only pending offers can be updated.', 400);
    }

    const actorSide: 'buyer' | 'seller' = actor.id === offer.buyerId ? 'buyer' : 'seller';
    const now = new Date().toISOString();

    if (action === 'withdraw') {
      if (offer.proposedBy !== actorSide) {
        throw new AppError('You can only withdraw your own offer.', 403);
      }
      offer.status = 'withdrawn';
      offer.updatedAt = now;
      db.messages.push({
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        conversationId: conv.id,
        senderId: actor.id,
        kind: 'system',
        body: `Withdrew offer of ${formatNaira(offer.amountNgn)}.`,
        offerId: offer.id,
        createdAt: now,
      });
    } else {
      if (offer.proposedBy === actorSide) {
        throw new AppError('Wait for the other party to respond to your offer.', 400);
      }
      if (action === 'accept') {
        offer.status = 'accepted';
        offer.updatedAt = now;
        db.messages.push({
          id: `msg-${crypto.randomUUID().slice(0, 8)}`,
          conversationId: conv.id,
          senderId: actor.id,
          kind: 'offer',
          body: `Accepted offer of ${formatNaira(offer.amountNgn)}. Agreement recorded — no payment is collected on Marketly.`,
          offerId: offer.id,
          createdAt: now,
        });
      } else if (action === 'decline') {
        offer.status = 'declined';
        offer.updatedAt = now;
        db.messages.push({
          id: `msg-${crypto.randomUUID().slice(0, 8)}`,
          conversationId: conv.id,
          senderId: actor.id,
          kind: 'offer',
          body: `Declined offer of ${formatNaira(offer.amountNgn)}.`,
          offerId: offer.id,
          createdAt: now,
        });
      } else if (action === 'counter') {
        if (!counterAmountNgn || counterAmountNgn <= 0) {
          throw new AppError('Provide a valid counter-offer amount in ₦.', 400);
        }
        enforceRateLimit(db, actor.id, 'create_offer');
        this.appendOfferInternal(db, conv, actor.id, counterAmountNgn, note, offer.id);
      }
    }

    conv.lastMessageAt = now;
    saveDb(db);
    return this.buildConversationDetail(db, conv.id, actor.id)!;
  },

  // ---- BLOCKS, REPORTS & MODERATION ----
  toggleBlockUser(userId: string | null, targetUserId: string, block: boolean): void {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    if (user.id === targetUserId) throw new AppError('You cannot block yourself.', 400);

    const existingIdx = db.blocks.findIndex(
      (b) => b.blockerId === user.id && b.blockedId === targetUserId
    );
    if (block && existingIdx === -1) {
      db.blocks.push({
        blockerId: user.id,
        blockedId: targetUserId,
        createdAt: new Date().toISOString(),
      });
    } else if (!block && existingIdx >= 0) {
      db.blocks.splice(existingIdx, 1);
    }
    saveDb(db);
  },

  submitReport(
    userId: string | null,
    input: {
      targetType: 'listing' | 'account' | 'conversation';
      targetListingId?: string | null;
      targetUserId?: string | null;
      conversationId?: string | null;
      reason: string;
      details?: string;
    }
  ): ModerationReport {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    enforceRateLimit(db, user.id, 'create_report');

    const now = new Date().toISOString();
    const report: ModerationReport = {
      id: `rep-${crypto.randomUUID().slice(0, 8)}`,
      reporterId: user.id,
      targetType: input.targetType,
      targetListingId: input.targetListingId ?? null,
      targetUserId: input.targetUserId ?? null,
      conversationId: input.conversationId ?? null,
      reason: input.reason.trim(),
      details: input.details?.trim() || null,
      status: 'open',
      reviewedBy: null,
      resolutionNote: null,
      createdAt: now,
      updatedAt: now,
    };
    db.reports.unshift(report);
    saveDb(db);
    return report;
  },

  getAdminModerationState(userId: string | null): {
    reports: Array<
      ModerationReport & {
        reporterName: string;
        targetListingTitle: string | null;
        targetUserName: string | null;
        targetUserSuspended: boolean;
      }
    >;
    auditLogs: Array<
      ModerationAuditLog & {
        actorName: string;
      }
    >;
    stats: {
      openReports: number;
      totalListings: number;
      removedListings: number;
      suspendedAccounts: number;
    };
  } {
    const db = ensureDbFile();
    requireAdmin(db, userId);

    const profileMap = new Map(db.profiles.map((p) => [p.id, p]));
    const listingMap = new Map(db.listings.map((l) => [l.id, l]));

    const reports = db.reports.map((r) => ({
      ...r,
      reporterName: profileMap.get(r.reporterId)?.fullName ?? 'Unknown',
      targetListingTitle: r.targetListingId ? listingMap.get(r.targetListingId)?.title ?? null : null,
      targetUserName: r.targetUserId ? profileMap.get(r.targetUserId)?.fullName ?? null : null,
      targetUserSuspended: r.targetUserId ? Boolean(profileMap.get(r.targetUserId)?.isSuspended) : false,
    }));

    const auditLogs = db.moderationAuditLogs.map((log) => ({
      ...log,
      actorName: profileMap.get(log.actorId)?.fullName ?? 'Moderator',
    }));

    return {
      reports,
      auditLogs,
      stats: {
        openReports: db.reports.filter((r) => r.status === 'open').length,
        totalListings: db.listings.length,
        removedListings: db.listings.filter((l) => l.status === 'removed').length,
        suspendedAccounts: db.profiles.filter((p) => p.isSuspended).length,
      },
    };
  },

  performAdminAction(
    userId: string | null,
    input: {
      action:
        | 'remove_listing'
        | 'restore_listing'
        | 'suspend_account'
        | 'unsuspend_account'
        | 'resolve_report'
        | 'dismiss_report'
        | 'promote_listing'
        | 'unpromote_listing';
      reportId?: string | null;
      targetListingId?: string | null;
      targetUserId?: string | null;
      reason: string;
    }
  ): void {
    const db = ensureDbFile();
    const admin = requireAdmin(db, userId);
    const now = new Date().toISOString();

    if ((input.action === 'remove_listing' || input.action === 'restore_listing') && input.targetListingId) {
      const listing = db.listings.find((l) => l.id === input.targetListingId);
      if (!listing) throw new AppError('Target listing not found.', 404);
      listing.status = input.action === 'remove_listing' ? 'removed' : 'active';
      listing.updatedAt = now;
    }

    if ((input.action === 'promote_listing' || input.action === 'unpromote_listing') && input.targetListingId) {
      const listing = db.listings.find((l) => l.id === input.targetListingId);
      if (!listing) throw new AppError('Target listing not found.', 404);
      const promoted = input.action === 'promote_listing';
      listing.isPromoted = promoted;
      listing.promotedUntil = promoted ? new Date(Date.now() + 7 * 86_400_000).toISOString() : null;
      listing.updatedAt = now;
    }

    if ((input.action === 'suspend_account' || input.action === 'unsuspend_account') && input.targetUserId) {
      const targetUser = db.profiles.find((p) => p.id === input.targetUserId);
      if (!targetUser) throw new AppError('Target user not found.', 404);
      if (targetUser.isAdmin) throw new AppError('Cannot suspend another administrator.', 400);
      targetUser.isSuspended = input.action === 'suspend_account';
      targetUser.suspensionReason = input.action === 'suspend_account' ? input.reason : null;
    }

    if (input.reportId) {
      const report = db.reports.find((r) => r.id === input.reportId);
      if (report) {
        report.status = input.action === 'dismiss_report' ? 'dismissed' : 'resolved';
        report.reviewedBy = admin.id;
        report.resolutionNote = input.reason;
        report.updatedAt = now;
      }
    }

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: admin.id,
      action: input.action,
      targetListingId: input.targetListingId ?? null,
      targetUserId: input.targetUserId ?? null,
      reportId: input.reportId ?? null,
      reason: input.reason.trim(),
      metadata: {},
      createdAt: now,
    });

    saveDb(db);
  },

  // ---- BUYER REQUESTS ("I'm looking for...") ----
  listBuyerRequests(): Array<
    BuyerRequest & {
      buyer: PublicSellerProfile;
      responses: Array<
        BuyerRequestResponse & {
          seller: PublicSellerProfile;
          listing: Listing | null;
        }
      >;
    }
  > {
    const db = ensureDbFile();
    const profileMap = new Map(db.profiles.map((p) => [p.id, p]));
    const listingMap = new Map(db.listings.map((l) => [l.id, l]));

    return db.buyerRequests
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((req) => ({
        ...req,
        buyer: toPublicSeller(profileMap.get(req.buyerId)!),
        responses: db.buyerRequestResponses
          .filter((r) => r.requestId === req.id)
          .map((r) => ({
            ...r,
            seller: toPublicSeller(profileMap.get(r.sellerId)!),
            listing: listingMap.get(r.listingId) ?? null,
          })),
      }));
  },

  createBuyerRequest(
    userId: string | null,
    input: {
      title: string;
      category: CategorySlug;
      maxBudgetNgn: number;
      state: string;
      city: string;
      description: string;
    }
  ): BuyerRequest {
    const db = ensureDbFile();
    const buyer = requireActiveProfile(db, userId);
    const created: BuyerRequest = {
      id: `req-${crypto.randomUUID().slice(0, 8)}`,
      buyerId: buyer.id,
      title: input.title.trim(),
      category: input.category,
      maxBudgetNgn: Math.round(input.maxBudgetNgn),
      state: input.state,
      city: input.city,
      description: input.description.trim(),
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    db.buyerRequests.unshift(created);
    saveDb(db);
    return created;
  },

  updateBuyerRequestStatus(
    userId: string | null,
    requestId: string,
    status: 'open' | 'fulfilled' | 'closed'
  ): BuyerRequest {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const req = db.buyerRequests.find((r) => r.id === requestId);
    if (!req) throw new AppError('Buyer request not found.', 404);
    if (req.buyerId !== user.id) {
      throw new AppError('You can only update your own buyer requests.', 403);
    }
    req.status = status;
    saveDb(db);
    return req;
  },

  respondToBuyerRequest(
    userId: string | null,
    requestId: string,
    listingId: string,
    message: string
  ): BuyerRequestResponse {
    const db = ensureDbFile();
    const seller = requireActiveProfile(db, userId);
    const req = db.buyerRequests.find((r) => r.id === requestId);
    if (!req) throw new AppError('Buyer request not found.', 404);
    if (req.status !== 'open') {
      throw new AppError('This buyer request is no longer accepting responses.', 400);
    }
    if (req.buyerId === seller.id) {
      throw new AppError('You cannot respond to your own buyer request.', 400);
    }
    const listing = db.listings.find((l) => l.id === listingId && l.sellerId === seller.id);
    if (!listing || listing.status !== 'active') {
      throw new AppError('Attach one of your active listings to respond.', 400);
    }

    const response: BuyerRequestResponse = {
      id: `rres-${crypto.randomUUID().slice(0, 8)}`,
      requestId: req.id,
      sellerId: seller.id,
      listingId: listing.id,
      message: message.trim(),
      createdAt: new Date().toISOString(),
    };
    db.buyerRequestResponses.push(response);

    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: req.buyerId,
      type: 'buyer_request_match',
      title: `Seller matched your request: ${req.title}`,
      body: `${seller.businessName || seller.fullName} attached "${listing.title}" (${formatNaira(listing.priceNgn)}).`,
      listingId: listing.id,
      savedSearchId: null,
      isRead: false,
      createdAt: new Date().toISOString(),
    });

    saveDb(db);
    return response;
  },

  // ---- STOREFRONTS ----
  getStorefrontBySlugOrId(slugOrId: string, viewerId?: string | null): {
    seller: PublicSellerProfile;
    listings: ListingWithSeller[];
    stats: {
      activeCount: number;
      soldCount: number;
      totalEnquiries: number;
      totalViews: number;
    };
  } | null {
    const db = ensureDbFile();
    const profile = db.profiles.find(
      (p) => (p.businessSlug === slugOrId || p.id === slugOrId) && !p.isSuspended
    );
    if (!profile) return null;

    const sellerListings = this.searchListings({
      sellerId: profile.id,
      includeStatuses: ['active', 'reserved', 'sold'],
      viewerId,
    });

    return {
      seller: toPublicSeller(profile),
      listings: sellerListings,
      stats: {
        activeCount: sellerListings.filter((l) => l.status === 'active').length,
        soldCount: sellerListings.filter((l) => l.status === 'sold').length,
        totalEnquiries: sellerListings.reduce((sum, l) => sum + l.enquiriesCount, 0),
        totalViews: sellerListings.reduce((sum, l) => sum + l.viewsCount, 0),
      },
    };
  },
};
