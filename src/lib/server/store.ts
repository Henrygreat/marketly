import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AdminUserSummary,
  BuyerRequest,
  BuyerRequestResponse,
  CallbackRequest,
  CategorySlug,
  ChatMessage,
  Conversation,
  ConversationContextType,
  ConversationDetail,
  Listing,
  ListingCondition,
  ListingPhoto,
  ListingStatus,
  ListingWithSeller,
  MarketAlert,
  ModerationAppeal,
  ModerationAuditLog,
  ModerationReport,
  Offer,
  PaginatedAdminUsers,
  Permission,
  Profile,
  PublicSellerProfile,
  SavedSearch,
  SellerReview,
  SystemSettingsConfig,
  UserRole,
  VerificationBadgeType,
} from '@/lib/types';
import { maskEmail, maskPhone } from '@/lib/privacy';
import { sameOptionalTimestamp } from '@/lib/advertising';
import { syncLocalBoostsOnTargetChange } from './boost-sync';
import {
  canActOnTargetRole,
  getPermissionsForRole,
  getRoleLabel,
  hasAnyAdminAccess,
  hasPermission,
  isRecentReauthentication,
  normalizeRole,
} from '@/lib/rbac';
import { formatNaira } from '@/lib/format';
import { normalizeNigerianPhone } from '@/lib/nigeria';
import { hashCode, hashPassword, verifyPassword } from './password';
import { assertProductionSecurityConfig } from './production-guard';
import { AppError } from './errors';
import { listingMatchesSavedSearch, matchesAttributeFilters } from './matching';
import { deliverPasswordResetCode, deliverVerificationCode } from './notifications';
import { RATE_LIMIT_RULES, RateLimitError, type RateLimitRule } from './rate-limit';
import { createInitialSeedDatabase, type LocalDatabase, type StoredProfile } from './seed-data';
import {
  applySponsoredSlotCap,
  computeSellerMetrics,
  evaluateListingPublishGuard,
} from './trust-rules';

export { AppError };

function getDataDir(): string {
  return process.env.MARKETLY_DATA_DIR || path.join(process.cwd(), '.local-data');
}

function getDbFile(): string {
  return path.join(getDataDir(), 'marketly-db.json');
}

function defaultSystemSettings(input?: Partial<SystemSettingsConfig>): SystemSettingsConfig {
  return {
    maxSponsoredSlots:
      typeof input?.maxSponsoredSlots === 'number' && input.maxSponsoredSlots >= 0
        ? Math.min(input.maxSponsoredSlots, 6)
        : 2,
    requirePhoneForHighRisk: input?.requirePhoneForHighRisk !== false,
    maintenanceBanner: typeof input?.maintenanceBanner === 'string' ? input.maintenanceBanner : '',
  };
}

function createEmptyDatabase(): LocalDatabase {
  return {
    adminBootstrapCompletedAt: null,
    sessionEpoch: null,
    systemSettings: defaultSystemSettings(),
    profiles: [],
    verificationChallenges: [],
    passwordResetTokens: [],
    listings: [],
    savedListings: [],
    savedSearches: [],
    alerts: [],
    conversations: [],
    messages: [],
    offers: [],
    sellerReviews: [],
    callbackRequests: [],
    blocks: [],
    reports: [],
    appeals: [],
    moderationAuditLogs: [],
    buyerRequests: [],
    buyerRequestResponses: [],
    rateLimitEvents: [],
  };
}

function ensureDbFile(): LocalDatabase {
  assertProductionSecurityConfig();
  const dataDir = getDataDir();
  const dbFile = getDbFile();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const emptyFallback = () =>
    process.env.NODE_ENV === 'production' ? createEmptyDatabase() : createInitialSeedDatabase();

  if (!fs.existsSync(dbFile)) {
    const seed = emptyFallback();
    fs.writeFileSync(dbFile, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(dbFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
    const base = emptyFallback();
    return {
      ...base,
      ...parsed,
      adminBootstrapCompletedAt: parsed.adminBootstrapCompletedAt ?? null,
      sessionEpoch: parsed.sessionEpoch ?? null,
      systemSettings: defaultSystemSettings(parsed.systemSettings),
      profiles: (parsed.profiles ?? base.profiles).map((p) => {
        const role = normalizeRole(p.role);
        return {
          ...p,
          websiteUrl: p.websiteUrl ?? null,
          instagramHandle: p.instagramHandle ?? null,
          externalVerified: Boolean(p.externalVerified),
          externalVerifiedAt: p.externalVerifiedAt ?? null,
          externalVerificationRef: p.externalVerificationRef ?? null,
          role,
          lastLoginAt: p.lastLoginAt ?? null,
          lastReauthenticatedAt: p.lastReauthenticatedAt ?? null,
          mfaEnabled: Boolean(p.mfaEnabled),
          tokenVersion: Number(p.tokenVersion ?? 1),
          lastActiveAt: p.lastActiveAt ?? p.createdAt,
        };
      }),
      listings: (parsed.listings ?? base.listings).map((l) => ({
        ...l,
        minOfferNgn: l.minOfferNgn ?? null,
        moderationNote: l.moderationNote ?? null,
      })),
      sellerReviews: parsed.sellerReviews ?? base.sellerReviews,
      callbackRequests: parsed.callbackRequests ?? [],
      appeals: parsed.appeals ?? [],
      verificationDecisions: parsed.verificationDecisions ?? [],
      passwordResetTokens: parsed.passwordResetTokens ?? [],
    } as LocalDatabase;
  } catch {
    const seed = emptyFallback();
    fs.writeFileSync(getDbFile(), JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
}

function saveDb(db: LocalDatabase): void {
  const dataDir = getDataDir();
  const dbFile = getDbFile();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const serialized = JSON.stringify(db, null, 2);
  const tempFile = `${dbFile}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  fs.writeFileSync(tempFile, serialized, 'utf8');
  try {
    fs.renameSync(tempFile, dbFile);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EPERM' || code === 'EBUSY') {
      fs.writeFileSync(dbFile, serialized, 'utf8');
      try {
        fs.unlinkSync(tempFile);
      } catch {
        // Ignore cleanup failure
      }
      return;
    }
    throw err;
  }
}

export function readLocalDb(): LocalDatabase {
  return ensureDbFile();
}

export function writeLocalDb(db: LocalDatabase): void {
  saveDb(db);
}

export function requireActiveLocalProfile(db: LocalDatabase, userId: string | null): StoredProfile {
  return requireActiveProfile(db, userId);
}

export function enforceLocalRateLimit(
  db: LocalDatabase,
  userId: string,
  action: RateLimitRule['action']
): void {
  enforceRateLimit(db, userId, action);
}

export function buildVirtualContextListing(
  conv: Conversation,
  seller: PublicSellerProfile
): Listing {
  return {
    id: conv.contextId || conv.id,
    sellerId: conv.sellerId,
    title: conv.contextTitle || 'Marketplace Thread',
    description: `${(conv.contextType || 'PRODUCT_LISTING').replace(/_/g, ' ')} discussion`,
    category: conv.contextType === 'JOB_POST' ? 'jobs' : 'services',
    condition: 'not_applicable',
    priceNgn: 0,
    previousPriceNgn: null,
    minOfferNgn: null,
    isNegotiable: false,
    state: seller.state,
    city: seller.city,
    area: seller.area || seller.city,
    attributes: { contextType: conv.contextType || 'PRODUCT_LISTING' },
    photos: [{ id: 'ctx-ph', url: '/icon.svg', order: 0 }],
    status: 'active',
    viewsCount: 0,
    savesCount: 0,
    enquiriesCount: 0,
    isPromoted: false,
    promotedUntil: null,
    renewedAt: conv.createdAt,
    createdAt: conv.createdAt,
    updatedAt: conv.lastMessageAt,
  };
}

export function toPublicSeller(
  profile: StoredProfile | Profile,
  includePhone = false,
  db?: LocalDatabase
): PublicSellerProfile {
  const metrics = db
    ? computeSellerMetrics(profile.id, db.sellerReviews, db.conversations, db.messages)
    : { avgRating: null, reviewCount: 0, responseRatePct: null, avgResponseMinutes: null };

  return {
    id: profile.id,
    fullName: profile.fullName,
    accountType: profile.accountType,
    businessName: profile.businessName,
    businessSlug: profile.businessSlug,
    businessBio: profile.businessBio,
    openingHours: profile.openingHours,
    websiteUrl: profile.websiteUrl ?? null,
    instagramHandle: profile.instagramHandle ?? null,
    state: profile.state,
    city: profile.city,
    area: profile.area,
    avatarUrl: profile.avatarUrl,
    phoneVerified: profile.phoneVerified,
    emailVerified: profile.emailVerified,
    idVerified: profile.idVerified,
    businessVerified: Boolean(profile.businessVerified),
    verifiedSeller: Boolean(profile.verifiedSeller || profile.externalVerified),
    verifiedProvider: Boolean(profile.verifiedProvider),
    verifiedLogisticsPartner: Boolean(profile.verifiedLogisticsPartner),
    verifiedOverseasAgent: Boolean(profile.verifiedOverseasAgent),
    externalVerified: Boolean(profile.externalVerified),
    isSuspended: profile.isSuspended,
    lastActiveAt: profile.lastActiveAt ?? profile.createdAt,
    avgRating: metrics.avgRating,
    reviewCount: metrics.reviewCount,
    responseRatePct: metrics.responseRatePct,
    avgResponseMinutes: metrics.avgResponseMinutes,
    createdAt: profile.createdAt,
    phoneE164: includePhone || profile.phonePublic ? profile.phoneE164 : null,
  };
}

export function stripPrivateProfile(profile: StoredProfile): Profile {
  const { passwordHash: _ignoredPassword, tokenVersion: _ignoredVersion, ...rest } = profile;
  return {
    ...rest,
    businessVerified: Boolean(rest.businessVerified),
    verifiedSeller: Boolean(rest.verifiedSeller || rest.externalVerified),
    verifiedProvider: Boolean(rest.verifiedProvider),
    verifiedLogisticsPartner: Boolean(rest.verifiedLogisticsPartner),
    verifiedOverseasAgent: Boolean(rest.verifiedOverseasAgent),
    role: normalizeRole(rest.role),
    lastLoginAt: rest.lastLoginAt ?? null,
    lastReauthenticatedAt: rest.lastReauthenticatedAt ?? null,
    mfaEnabled: Boolean(rest.mfaEnabled),
  };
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

function requirePermission(
  db: LocalDatabase,
  userId: string | null,
  permission: Permission
): StoredProfile {
  const user = requireActiveProfile(db, userId);
  if (!hasPermission(user.role, permission)) {
    throw new AppError(`Forbidden: requires ${permission} permission.`, 403);
  }
  return user;
}

function toAdminUserSummary(p: StoredProfile): AdminUserSummary {
  return {
    id: p.id,
    fullName: p.fullName,
    email: p.email,
    phoneE164: p.phoneE164,
    accountType: p.accountType,
    businessName: p.businessName,
    state: p.state,
    city: p.city,
    role: normalizeRole(p.role),
    isSuspended: p.isSuspended,
    suspensionReason: p.suspensionReason,
    phoneVerified: p.phoneVerified,
    emailVerified: p.emailVerified,
    idVerified: p.idVerified,
    businessVerified: Boolean(p.businessVerified),
    verifiedSeller: Boolean(p.verifiedSeller || p.externalVerified),
    verifiedProvider: Boolean(p.verifiedProvider),
    verifiedLogisticsPartner: Boolean(p.verifiedLogisticsPartner),
    verifiedOverseasAgent: Boolean(p.verifiedOverseasAgent),
    externalVerified: Boolean(p.externalVerified),
    externalVerificationRef: p.externalVerificationRef ?? null,
    lastLoginAt: p.lastLoginAt ?? null,
    lastActiveAt: p.lastActiveAt ?? p.createdAt,
    mfaEnabled: Boolean(p.mfaEnabled),
    createdAt: p.createdAt,
  };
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
      const clash = db.profiles.find((p) => p.email.toLowerCase() === emailNorm);
      if (clash?.isSuspended) {
        throw new AppError('This email belongs to a suspended account and cannot be reused.', 403);
      }
      throw new AppError('An account with this email already exists.', 409);
    }
    let phoneE164: string | null = null;
    if (input.phone && input.phone.trim()) {
      phoneE164 = normalizeNigerianPhone(input.phone.trim());
      if (!phoneE164) {
        throw new AppError('Enter a valid Nigerian +234 phone number (e.g. +2348031234567 or 08031234567).', 400);
      }
      const phoneOwner = db.profiles.find((p) => p.phoneE164 === phoneE164);
      if (phoneOwner) {
        if (phoneOwner.isSuspended) {
          throw new AppError('This +234 phone number is associated with a suspended account.', 403);
        }
        throw new AppError('An account with this +234 phone number already exists.', 409);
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
      websiteUrl: null,
      instagramHandle: null,
      state: input.state,
      city: input.city,
      area: input.area?.trim() || input.city,
      avatarUrl: null,
      phoneVerified: false,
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
      lastLoginAt: new Date().toISOString(),
      lastReauthenticatedAt: null,
      mfaEnabled: false,
      lastActiveAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(input.password),
      tokenVersion: 1,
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
    const now = new Date().toISOString();
    user.lastActiveAt = now;
    user.lastLoginAt = now;
    saveDb(db);
    return stripPrivateProfile(user);
  },

  async requestPasswordReset(emailOrPhone: string): Promise<{
    deliveredExternally: boolean;
    provider: string;
    devHintCode?: string;
  }> {
    const db = ensureDbFile();
    const raw = emailOrPhone.trim();
    const normalizedPhone = normalizeNigerianPhone(raw);
    const user = db.profiles.find(
      (p) =>
        p.email.toLowerCase() === raw.toLowerCase() ||
        (normalizedPhone && p.phoneE164 === normalizedPhone)
    );
    // Avoid account enumeration and never allow unauthenticated OTP reset for administrative roles
    if (!user || user.isSuspended || normalizeRole(user.role) !== 'USER') {
      return { deliveredExternally: false, provider: 'silent' };
    }

    enforceRateLimit(db, user.id, 'password_reset');

    const code = crypto.randomInt(100000, 1000000).toString();
    const now = new Date().toISOString();
    db.passwordResetTokens = db.passwordResetTokens ?? [];
    for (const tok of db.passwordResetTokens) {
      if (tok.userId === user.id && !tok.usedAt) {
        tok.usedAt = now;
      }
    }
    db.passwordResetTokens.push({
      id: `rst-${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      tokenHash: hashCode(code),
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      usedAt: null,
      createdAt: now,
    });
    saveDb(db);

    const usePhone = Boolean(normalizedPhone && user.phoneE164 === normalizedPhone);
    return deliverPasswordResetCode({
      channel: usePhone ? 'phone' : 'email',
      target: usePhone && user.phoneE164 ? user.phoneE164 : user.email,
      code,
      fullName: user.fullName,
    });
  },

  confirmPasswordReset(emailOrPhone: string, code: string, newPassword: string): void {
    const db = ensureDbFile();
    if (newPassword.length < 8) {
      throw new AppError('New password must be at least 8 characters long.', 400);
    }
    const raw = emailOrPhone.trim();
    const normalizedPhone = normalizeNigerianPhone(raw);
    const user = db.profiles.find(
      (p) =>
        p.email.toLowerCase() === raw.toLowerCase() ||
        (normalizedPhone && p.phoneE164 === normalizedPhone)
    );
    if (!user || user.isSuspended || normalizeRole(user.role) !== 'USER') {
      throw new AppError('Invalid or expired password reset code.', 400);
    }

    const codeHash = hashCode(code.trim());
    const nowMs = Date.now();
    const tokens = db.passwordResetTokens ?? [];
    const match = tokens
      .slice()
      .reverse()
      .find(
        (t) =>
          t.userId === user.id &&
          !t.usedAt &&
          t.tokenHash === codeHash &&
          new Date(t.expiresAt).getTime() > nowMs
      );
    if (!match) {
      throw new AppError('Invalid or expired password reset code.', 400);
    }

    const now = new Date().toISOString();
    match.usedAt = now;
    user.passwordHash = hashPassword(newPassword);
    user.tokenVersion = Number(user.tokenVersion ?? 1) + 1;
    user.lastActiveAt = now;
    saveDb(db);
  },

  reauthenticateUser(userId: string | null, password: string): { reauthenticatedAt: string } {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    if (!verifyPassword(password, user.passwordHash)) {
      throw new AppError('Password confirmation failed. Please re-enter your current password.', 401);
    }
    const now = new Date().toISOString();
    user.lastReauthenticatedAt = now;
    user.lastActiveAt = now;
    saveDb(db);
    return { reauthenticatedAt: now };
  },

  issueSessionClaims(userId: string): { tokenVersion: number; epoch: string | null } {
    const db = ensureDbFile();
    const user = db.profiles.find((p) => p.id === userId);
    return {
      tokenVersion: Number(user?.tokenVersion ?? 1),
      epoch: db.sessionEpoch ?? null,
    };
  },

  validateSessionClaims(userId: string, ver: number, epoch: string | null): boolean {
    const db = ensureDbFile();
    if ((db.sessionEpoch ?? null) !== (epoch ?? null)) {
      return false;
    }
    const user = db.profiles.find((p) => p.id === userId);
    if (!user || user.isSuspended) return false;
    return Number(user.tokenVersion ?? 1) === Number(ver ?? 1);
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
    role: UserRole;
  }> {
    const db = ensureDbFile();
    return db.profiles.slice(0, 5).map((p) => {
      const role = normalizeRole(p.role);
      return {
        id: p.id,
        fullName: p.fullName,
        email: p.email,
        roleLabel: hasAnyAdminAccess(role)
          ? getRoleLabel(role)
          : p.businessName
            ? `Business Seller (${p.businessName})`
            : `Member (${p.city}, ${p.state})`,
        accountType: p.accountType,
        role,
      };
    });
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
      websiteUrl?: string | null;
      instagramHandle?: string | null;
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
        const phoneOwner = db.profiles.find((p) => p.phoneE164 === parsed && p.id !== user.id);
        if (phoneOwner) {
          throw new AppError('This +234 phone number is already linked to another account.', 409);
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
    if (updates.websiteUrl !== undefined) user.websiteUrl = updates.websiteUrl?.trim() || null;
    if (updates.instagramHandle !== undefined) {
      user.instagramHandle = updates.instagramHandle?.trim() || null;
    }
    user.lastActiveAt = new Date().toISOString();

    saveDb(db);
    return stripPrivateProfile(user);
  },

  updateOwnAvatar(userId: string | null, avatarUrl: string | null): Profile {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    // Only updates avatarUrl; verification badges remain unaffected
    user.avatarUrl = avatarUrl;
    user.lastActiveAt = new Date().toISOString();
    saveDb(db);
    return stripPrivateProfile(user);
  },

  setExternalVerificationStatus(input: {
    userId?: string;
    email?: string;
    phone?: string;
    verified: boolean;
    referenceId: string;
    actorId?: string | null;
  }): Profile {
    const db = ensureDbFile();
    const normPhone = input.phone ? normalizeNigerianPhone(input.phone) : null;
    const target = db.profiles.find(
      (p) =>
        (input.userId && p.id === input.userId) ||
        (input.email && p.email.toLowerCase() === input.email.trim().toLowerCase()) ||
        (normPhone && p.phoneE164 === normPhone)
    );
    if (!target) {
      throw new AppError('User not found for external verification.', 404);
    }

    const now = new Date().toISOString();
    target.externalVerified = input.verified;
    target.verifiedSeller = input.verified;
    target.externalVerifiedAt = input.verified ? now : null;
    target.externalVerificationRef = input.referenceId;

    const actor = input.actorId
      ? db.profiles.find((p) => p.id === input.actorId)
      : db.profiles.find((p) => p.role === 'SUPER_ADMIN' || p.role === 'VERIFICATION_OFFICER');
    if (actor) {
      db.moderationAuditLogs.unshift({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        actorId: actor.id,
        action: input.verified ? 'external_verify' : 'external_revoke',
        targetListingId: null,
        targetUserId: target.id,
        reportId: null,
        reason: `External verification ${input.verified ? 'granted' : 'revoked'} (ref: ${input.referenceId})`,
        metadata: { referenceId: input.referenceId },
        createdAt: now,
      });
    }

    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: target.id,
      type: 'moderation',
      title: input.verified ? 'External Verified Badge Awarded' : 'External Verification Revoked',
      body: input.verified
        ? `Your account passed independent partner verification (Ref: ${input.referenceId}).`
        : `Your external verification badge was revoked (Ref: ${input.referenceId}).`,
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });

    saveDb(db);
    return stripPrivateProfile(target);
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
      if (sortMode === 'newest') {
        return new Date(b.renewedAt).getTime() - new Date(a.renewedAt).getTime();
      }
      if (sortMode === 'price_asc') return a.priceNgn - b.priceNgn;
      return b.priceNgn - a.priceNgn;
    });

    const ordered = sortMode === 'newest' ? applySponsoredSlotCap(results, 2) : results;

    return ordered.map((l) => ({
      ...l,
      seller: toPublicSeller(profileMap.get(l.sellerId)!, false, db),
      isSaved: savedSet.has(l.id),
    }));
  },

  getListingById(listingId: string, viewerId?: string | null, incrementView = false): ListingWithSeller | null {
    const db = ensureDbFile();
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) return null;

    const viewer = viewerId ? db.profiles.find((p) => p.id === viewerId) : null;
    const isOwnerOrAdmin =
      viewer &&
      (viewer.id === listing.sellerId || hasPermission(viewer.role, 'listings.moderate'));
    if (
      (listing.status === 'draft' || listing.status === 'removed' || listing.status === 'pending_review') &&
      !isOwnerOrAdmin
    ) {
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
      seller: toPublicSeller(seller, false, db),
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
      minOfferNgn?: number | null;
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

    const cutoff24h = Date.now() - 86_400_000;
    const recentSameCityTitles = db.listings
      .filter(
        (l) =>
          l.sellerId === user.id &&
          l.city === input.city &&
          l.status !== 'draft' &&
          l.status !== 'removed' &&
          new Date(l.createdAt).getTime() > cutoff24h
      )
      .map((l) => l.title);

    const { resolvedStatus, moderationNote } = evaluateListingPublishGuard({
      category: input.category,
      priceNgn: Math.round(input.priceNgn),
      title: input.title,
      sellerPhoneVerified: user.phoneVerified,
      sellerExternalVerified: Boolean(user.externalVerified),
      sellerIsAdmin: hasPermission(user.role, 'listings.moderate'),
      recentSameCityTitles,
      requestedStatus: input.status,
    });

    const now = new Date().toISOString();
    user.lastActiveAt = now;
    const allowPromoted = Boolean(input.isPromoted && hasPermission(user.role, 'promotions.manage'));
    const minOffer =
      input.isNegotiable && input.minOfferNgn && input.minOfferNgn > 0
        ? Math.min(Math.round(input.minOfferNgn), Math.round(input.priceNgn))
        : null;

    const listing: Listing = {
      id: `lst-${crypto.randomUUID().slice(0, 8)}`,
      sellerId: user.id,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      condition: input.condition,
      priceNgn: Math.round(input.priceNgn),
      previousPriceNgn: null,
      minOfferNgn: minOffer,
      isNegotiable: input.isNegotiable,
      state: input.state,
      city: input.city,
      area: input.area.trim(),
      attributes: input.attributes ?? {},
      photos: input.photos.map((p, idx) => ({ ...p, order: idx })),
      status: resolvedStatus,
      moderationNote,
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
      minOfferNgn: number | null;
      isNegotiable: boolean;
      state: string;
      city: string;
      area: string;
      attributes: Record<string, string | number | boolean | null>;
      photos: ListingPhoto[];
      status: ListingStatus;
      renew: boolean;
      isPromoted: boolean;
      promotedUntil: string | null;
    }>
  ): Listing {
    const db = ensureDbFile();
    const user = requireActiveProfile(db, userId);
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new AppError('Listing not found.', 404);
    }
    if (listing.sellerId !== user.id && !hasPermission(user.role, 'listings.moderate')) {
      throw new AppError('You can only edit your own listings.', 403);
    }
    if (listing.status === 'removed' && !hasPermission(user.role, 'listings.moderate')) {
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
    if (updates.minOfferNgn !== undefined) {
      listing.minOfferNgn =
        listing.isNegotiable && updates.minOfferNgn && updates.minOfferNgn > 0
          ? Math.min(Math.round(updates.minOfferNgn), listing.priceNgn)
          : null;
    }
    if (updates.state !== undefined) listing.state = updates.state;
    if (updates.city !== undefined) listing.city = updates.city;
    if (updates.area !== undefined) listing.area = updates.area.trim();
    if (updates.attributes !== undefined) listing.attributes = updates.attributes;
    if (updates.photos !== undefined) {
      listing.photos = updates.photos.map((p, idx) => ({ ...p, order: idx }));
    }
    if (updates.status !== undefined || updates.priceNgn !== undefined || updates.category !== undefined) {
      if (updates.status === 'removed' && !hasPermission(user.role, 'listings.moderate')) {
        throw new AppError('Only moderators can mark a listing as removed.', 403);
      }
      const nextRequested = updates.status ?? listing.status;
      if (
        nextRequested === 'active' &&
        (oldStatus !== 'active' || updates.priceNgn !== undefined || updates.category !== undefined)
      ) {
        const { resolvedStatus, moderationNote } = evaluateListingPublishGuard({
          category: listing.category,
          priceNgn: listing.priceNgn,
          title: listing.title,
          sellerPhoneVerified: user.phoneVerified,
          sellerExternalVerified: Boolean(user.externalVerified),
          sellerIsAdmin: hasPermission(user.role, 'listings.moderate'),
          recentSameCityTitles: [],
          requestedStatus: 'active',
        });
        listing.status = resolvedStatus;
        listing.moderationNote = moderationNote;
      } else if (updates.status !== undefined) {
        listing.status = updates.status;
      }
    }
    if (updates.renew) {
      listing.renewedAt = new Date().toISOString();
    }

    const wantsPromotedChange =
      updates.isPromoted !== undefined && updates.isPromoted !== listing.isPromoted;
    const wantsPromotedUntilChange =
      updates.promotedUntil !== undefined &&
      !sameOptionalTimestamp(updates.promotedUntil, listing.promotedUntil);

    if (
      (wantsPromotedChange || wantsPromotedUntilChange) &&
      !hasPermission(user.role, 'promotions.manage')
    ) {
      throw new AppError('Sponsored placements require promotion management permission.', 403);
    }
    if (wantsPromotedChange || wantsPromotedUntilChange) {
      listing.isPromoted = updates.isPromoted ?? listing.isPromoted;
      listing.promotedUntil =
        updates.promotedUntil !== undefined
          ? updates.promotedUntil
          : listing.isPromoted
            ? new Date(Date.now() + 7 * 86_400_000).toISOString()
            : null;
    }

    listing.updatedAt = new Date().toISOString();
    if (listing.status === 'pending_review') {
      syncLocalBoostsOnTargetChange(
        db,
        'LISTING',
        listing.id,
        'PAUSE_REVIEW',
        'Paused while edited post awaits moderator review.'
      );
    } else if (listing.status === 'sold' || listing.status === 'removed') {
      syncLocalBoostsOnTargetChange(
        db,
        'LISTING',
        listing.id,
        'STOP_TERMINAL',
        `Stopped because listing was marked ${listing.status}.`
      );
    } else if (oldStatus === 'pending_review' && listing.status === 'active') {
      syncLocalBoostsOnTargetChange(db, 'LISTING', listing.id, 'RESUME_ACTIVE');
    }

    if (oldStatus !== 'active' && listing.status === 'active') {
      listing.renewedAt = listing.updatedAt;
      triggerSavedSearchAlertsForListing(db, listing);
    }

    saveDb(db);
    return listing;
  },

  setListingPromotion(
    userId: string | null,
    listingId: string,
    input: { isPromoted: boolean; durationDays?: number; reason?: string }
  ): Listing {
    const db = ensureDbFile();
    const actor = requirePermission(db, userId, 'promotions.manage');
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new AppError('Listing not found.', 404);
    }
    const now = new Date().toISOString();
    const days = Math.min(Math.max(input.durationDays ?? 7, 1), 90);
    listing.isPromoted = input.isPromoted;
    listing.promotedUntil = input.isPromoted
      ? new Date(Date.now() + days * 86_400_000).toISOString()
      : null;
    listing.updatedAt = now;

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: input.isPromoted ? 'promote_listing' : 'unpromote_listing',
      targetListingId: listing.id,
      targetUserId: listing.sellerId,
      reportId: null,
      reason:
        input.reason?.trim() ||
        (input.isPromoted ? `Promoted for ${days} days` : 'Sponsored placement removed'),
      metadata: { actorRole: actor.role, durationDays: days },
      createdAt: now,
    });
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
    const listing = conv.listingId ? db.listings.find((l) => l.id === conv.listingId) : undefined;
    const buyer = db.profiles.find((p) => p.id === conv.buyerId);
    const seller = db.profiles.find((p) => p.id === conv.sellerId);
    if (!buyer || !seller) return null;
    if (conv.listingId && !listing) return null;
    const resolvedSeller = toPublicSeller(seller, conv.shareSellerPhone, db);
    const effectiveListing = listing ?? buildVirtualContextListing(conv, resolvedSeller);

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
      listing: effectiveListing,
      buyer: toPublicSeller(buyer, false, db),
      seller: resolvedSeller,
      messages,
      offers: offers.map((o) =>
        o.status === 'pending' && o.expiresAt && new Date(o.expiresAt).getTime() < Date.now()
          ? { ...o, status: 'expired' as const }
          : o
      ),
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
    if (
      !listing ||
      listing.status === 'draft' ||
      listing.status === 'removed' ||
      listing.status === 'pending_review'
    ) {
      throw new AppError('Listing is not available.', 404);
    }
    if (listing.sellerId === buyer.id) {
      throw new AppError('You cannot start a buyer enquiry on your own listing.', 400);
    }
    if (input.offerAmountNgn && input.offerAmountNgn > 0) {
      if (!listing.isNegotiable) {
        throw new AppError('Seller marked this listing as firm price (non-negotiable).', 400);
      }
      if (listing.minOfferNgn && input.offerAmountNgn < listing.minOfferNgn) {
        throw new AppError(
          `Offer is below the seller's minimum acceptable price (${formatNaira(listing.minOfferNgn)}).`,
          400
        );
      }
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
    sender.lastActiveAt = now;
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
    conv: { id: string; listingId: string | null; buyerId: string; sellerId: string; lastMessageAt: string },
    actorId: string,
    amountNgn: number,
    note?: string,
    parentOfferId?: string | null
  ): Offer {
    if (!conv.listingId) {
      throw new AppError('Price offers are only supported on product listing conversations.', 400);
    }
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
      expiresAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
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
    const listing = db.listings.find((l) => l.id === conv.listingId);
    if (listing && !listing.isNegotiable) {
      throw new AppError('Seller marked this listing as firm price (non-negotiable).', 400);
    }
    if (listing?.minOfferNgn && actor.id === conv.buyerId && amountNgn < listing.minOfferNgn) {
      throw new AppError(
        `Offer is below the seller's minimum acceptable price (${formatNaira(listing.minOfferNgn)}).`,
        400
      );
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
    if (offer.expiresAt && new Date(offer.expiresAt).getTime() < Date.now()) {
      offer.status = 'expired';
      offer.updatedAt = new Date().toISOString();
      saveDb(db);
      throw new AppError('This offer has expired after 48 hours. Send a fresh offer.', 400);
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
    actorRole: UserRole;
    permissions: Permission[];
    users: AdminUserSummary[];
    verificationQueue: AdminUserSummary[];
    reports: Array<
      ModerationReport & {
        reporterName: string;
        targetListingTitle: string | null;
        targetUserName: string | null;
        targetUserSuspended: boolean;
      }
    >;
    pendingListings: Array<Listing & { sellerName: string }>;
    appeals: Array<ModerationAppeal & { userName: string }>;
    auditLogs: Array<
      ModerationAuditLog & {
        actorName: string;
      }
    >;
    stats: {
      openReports: number;
      pendingReviews: number;
      openAppeals: number;
      totalListings: number;
      removedListings: number;
      suspendedAccounts: number;
    };
  } {
    const db = ensureDbFile();
    const actor = requirePermission(db, userId, 'users.view');
    const permissions = getPermissionsForRole(actor.role);

    const profileMap = new Map(db.profiles.map((p) => [p.id, p]));
    const listingMap = new Map(db.listings.map((l) => [l.id, l]));

    const users = db.profiles.map(toAdminUserSummary);
    const verificationQueue = hasPermission(actor.role, 'verification.review')
      ? db.profiles
          .filter((p) => !p.externalVerified || !p.idVerified || p.phoneVerified)
          .map(toAdminUserSummary)
      : [];

    const reports = db.reports.map((r) => ({
      ...r,
      reporterName: profileMap.get(r.reporterId)?.fullName ?? 'Unknown',
      targetListingTitle: r.targetListingId ? listingMap.get(r.targetListingId)?.title ?? null : null,
      targetUserName: r.targetUserId ? profileMap.get(r.targetUserId)?.fullName ?? null : null,
      targetUserSuspended: r.targetUserId ? Boolean(profileMap.get(r.targetUserId)?.isSuspended) : false,
    }));

    const auditLogs = hasPermission(actor.role, 'audit.view')
      ? db.moderationAuditLogs.map((log) => ({
          ...log,
          actorName: profileMap.get(log.actorId)?.fullName ?? 'Staff',
        }))
      : [];

    const pendingListings = db.listings
      .filter((l) => l.status === 'pending_review')
      .map((l) => ({
        ...l,
        sellerName: profileMap.get(l.sellerId)?.fullName ?? 'Unknown',
      }));

    const appeals = db.appeals.map((a) => ({
      ...a,
      userName: profileMap.get(a.userId)?.fullName ?? 'Unknown',
    }));

    return {
      actorRole: actor.role,
      permissions,
      users,
      verificationQueue,
      reports,
      pendingListings,
      appeals,
      auditLogs,
      stats: {
        openReports: db.reports.filter((r) => r.status === 'open').length,
        pendingReviews: pendingListings.length,
        openAppeals: db.appeals.filter((a) => a.status === 'open').length,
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
        | 'approve_listing'
        | 'suspend_account'
        | 'unsuspend_account'
        | 'resolve_report'
        | 'dismiss_report'
        | 'promote_listing'
        | 'unpromote_listing'
        | 'external_verify'
        | 'external_revoke'
        | 'review_verification'
        | 'resolve_appeal';
      reportId?: string | null;
      appealId?: string | null;
      appealDecision?: 'approved' | 'rejected';
      targetListingId?: string | null;
      targetUserId?: string | null;
      reason: string;
    }
  ): void {
    const db = ensureDbFile();
    const actionPermissionMap: Record<typeof input.action, Permission> = {
      remove_listing: 'listings.moderate',
      restore_listing: 'listings.moderate',
      approve_listing: 'listings.moderate',
      suspend_account: 'users.suspend',
      unsuspend_account: 'users.suspend',
      resolve_report: 'reports.manage',
      dismiss_report: 'reports.manage',
      promote_listing: 'promotions.manage',
      unpromote_listing: 'promotions.manage',
      external_verify: 'verification.grant',
      external_revoke: 'verification.revoke',
      review_verification: 'verification.review',
      resolve_appeal: 'appeals.manage',
    };
    const requiredPerm = actionPermissionMap[input.action];
    const admin = requirePermission(db, userId, requiredPerm);
    const now = new Date().toISOString();

    if (
      (input.action === 'remove_listing' ||
        input.action === 'restore_listing' ||
        input.action === 'approve_listing') &&
      input.targetListingId
    ) {
      const listing = db.listings.find((l) => l.id === input.targetListingId);
      if (!listing) throw new AppError('Target listing not found.', 404);
      const oldStatus = listing.status;
      listing.status = input.action === 'remove_listing' ? 'removed' : 'active';
      if (input.action === 'approve_listing') {
        listing.moderationNote = null;
      }
      listing.updatedAt = now;
      if (listing.status === 'removed') {
        syncLocalBoostsOnTargetChange(db, 'LISTING', listing.id, 'STOP_TERMINAL', input.reason);
      } else if (listing.status === 'active') {
        syncLocalBoostsOnTargetChange(db, 'LISTING', listing.id, 'RESUME_ACTIVE');
      }
      if (oldStatus !== 'active' && listing.status === 'active') {
        listing.renewedAt = now;
        triggerSavedSearchAlertsForListing(db, listing);
      }
    }

    if ((input.action === 'external_verify' || input.action === 'external_revoke') && input.targetUserId) {
      const targetUser = db.profiles.find((p) => p.id === input.targetUserId);
      if (!targetUser) throw new AppError('Target user not found.', 404);
      if (targetUser.id === admin.id) {
        throw new AppError('Administrators cannot modify their own verification badges.', 403);
      }
      if (!canActOnTargetRole(admin.role, targetUser.role)) {
        throw new AppError('Cannot act on an account with equal or higher privilege.', 403);
      }
      this.setExternalVerificationStatus({
        userId: input.targetUserId,
        verified: input.action === 'external_verify',
        referenceId: `ADMIN-${admin.id}-${Date.now()}`,
        actorId: admin.id,
      });
      return;
    }

    if (input.action === 'review_verification' && input.targetUserId) {
      const targetUser = db.profiles.find((p) => p.id === input.targetUserId);
      if (!targetUser) throw new AppError('Target user not found.', 404);
      if (!canActOnTargetRole(admin.role, targetUser.role) && targetUser.id !== admin.id) {
        throw new AppError('Cannot review an account with higher privilege.', 403);
      }
      db.moderationAuditLogs.unshift({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        actorId: admin.id,
        action: 'verification_reviewed',
        targetListingId: null,
        targetUserId: targetUser.id,
        reportId: null,
        reason: input.reason.trim(),
        metadata: {
          phoneVerified: targetUser.phoneVerified,
          emailVerified: targetUser.emailVerified,
          idVerified: targetUser.idVerified,
          externalVerified: Boolean(targetUser.externalVerified),
        },
        createdAt: now,
      });
      saveDb(db);
      return;
    }

    if (input.action === 'resolve_appeal' && input.appealId) {
      const appeal = db.appeals.find((a) => a.id === input.appealId);
      if (!appeal) throw new AppError('Appeal not found.', 404);
      const decision = input.appealDecision ?? 'approved';
      appeal.status = decision;
      appeal.adminNote = input.reason;
      appeal.updatedAt = now;
      if (decision === 'approved') {
        const targetUser = db.profiles.find((p) => p.id === appeal.userId);
        if (targetUser && targetUser.isSuspended) {
          if (targetUser.id === admin.id) {
            throw new AppError('Administrators cannot unsuspend their own account.', 403);
          }
          if (!canActOnTargetRole(admin.role, targetUser.role)) {
            throw new AppError('Cannot act on an account with equal or higher privilege.', 403);
          }
          targetUser.isSuspended = false;
          targetUser.suspensionReason = null;
        }
        if (appeal.listingId) {
          const l = db.listings.find((x) => x.id === appeal.listingId);
          if (l) {
            l.status = 'active';
            l.moderationNote = null;
            l.updatedAt = now;
          }
        }
      }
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
      if (targetUser.id === admin.id) {
        throw new AppError('Administrators cannot suspend or unsuspend themselves.', 403);
      }
      if (!canActOnTargetRole(admin.role, targetUser.role)) {
        throw new AppError(
          'Cannot suspend or modify an account with equal or higher administrative privilege.',
          403
        );
      }
      if (targetUser.role === 'SUPER_ADMIN') {
        const activeSuperAdmins = db.profiles.filter(
          (p) => p.role === 'SUPER_ADMIN' && !p.isSuspended
        ).length;
        if (input.action === 'suspend_account' && activeSuperAdmins <= 1) {
          throw new AppError('Cannot suspend the final active Super Admin.', 409);
        }
      }
      targetUser.isSuspended = input.action === 'suspend_account';
      targetUser.suspensionReason = input.action === 'suspend_account' ? input.reason : null;
      if (targetUser.isSuspended) {
        targetUser.tokenVersion = Number(targetUser.tokenVersion ?? 1) + 1;
        for (const l of db.listings) {
          if (l.sellerId === targetUser.id) {
            syncLocalBoostsOnTargetChange(db, 'LISTING', l.id, 'STOP_TERMINAL', 'Seller account suspended.');
          }
        }
        for (const br of db.buyerRequests) {
          if (br.buyerId === targetUser.id) {
            syncLocalBoostsOnTargetChange(db, 'BUYER_REQUEST', br.id, 'STOP_TERMINAL', 'Account suspended.');
          }
        }
      }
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
      action:
        input.action === 'review_verification' ? 'verification_reviewed' : input.action,
      targetListingId: input.targetListingId ?? null,
      targetUserId: input.targetUserId ?? null,
      reportId: input.reportId ?? null,
      reason: input.reason.trim(),
      metadata: { actorRole: admin.role },
      createdAt: now,
    });

    saveDb(db);
  },

  getAdministratorsState(userId: string | null): {
    administrators: Array<
      AdminUserSummary & {
        recentActions: ModerationAuditLog[];
      }
    >;
    candidateUsers: AdminUserSummary[];
    settings: SystemSettingsConfig;
  } {
    const db = ensureDbFile();
    requirePermission(db, userId, 'admins.manage');

    const administrators = db.profiles
      .filter((p) => hasAnyAdminAccess(p.role))
      .map((p) => ({
        ...toAdminUserSummary(p),
        recentActions: db.moderationAuditLogs.filter((log) => log.actorId === p.id).slice(0, 5),
      }));

    const candidateUsers = db.profiles
      .filter((p) => p.role === 'USER' && !p.isSuspended)
      .map(toAdminUserSummary);

    return {
      administrators,
      candidateUsers,
      settings: defaultSystemSettings(db.systemSettings),
    };
  },

  changeUserRole(
    actorId: string | null,
    input: {
      targetUserId: string;
      newRole: UserRole;
      confirmed: boolean;
      reason: string;
    }
  ): AdminUserSummary {
    const db = ensureDbFile();
    const actor = requirePermission(db, actorId, 'admins.manage');

    if (!input.confirmed) {
      throw new AppError('Explicit confirmation is required to change an administrative role.', 400);
    }
    if (input.reason.trim().length < 5) {
      throw new AppError('Provide a detailed audit reason (minimum 5 characters).', 400);
    }
    if (!isRecentReauthentication(actor.lastReauthenticatedAt)) {
      throw new AppError(
        'Recent password re-authentication is required before modifying administrative roles.',
        403
      );
    }

    const target = db.profiles.find((p) => p.id === input.targetUserId);
    if (!target) {
      throw new AppError('Target account not found.', 404);
    }
    if (target.id === actor.id) {
      throw new AppError('Administrators cannot change their own role.', 403);
    }
    if (!canActOnTargetRole(actor.role, target.role)) {
      throw new AppError(
        'Cannot change the role of an account with equal or higher privilege.',
        403
      );
    }

    const previousRole = normalizeRole(target.role);
    const nextRole = normalizeRole(input.newRole);
    if (previousRole === 'SUPER_ADMIN' && nextRole !== 'SUPER_ADMIN') {
      const activeSuperAdmins = db.profiles.filter(
        (p) => p.role === 'SUPER_ADMIN' && !p.isSuspended
      ).length;
      if (activeSuperAdmins <= 1) {
        throw new AppError('Cannot demote or remove the final active Super Admin.', 409);
      }
    }

    const now = new Date().toISOString();
    target.role = nextRole;
    target.tokenVersion = Number(target.tokenVersion ?? 1) + 1;

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'role_changed',
      targetListingId: null,
      targetUserId: target.id,
      reportId: null,
      reason: input.reason.trim(),
      metadata: {
        previousRole,
        newRole: nextRole,
        actorRole: actor.role,
      },
      createdAt: now,
    });

    saveDb(db);
    return toAdminUserSummary(target);
  },

  getSystemSettings(userId: string | null): SystemSettingsConfig {
    const db = ensureDbFile();
    requirePermission(db, userId, 'settings.manage');
    return defaultSystemSettings(db.systemSettings);
  },

  updateSystemSettings(
    userId: string | null,
    input: Partial<SystemSettingsConfig> & { reason: string }
  ): SystemSettingsConfig {
    const db = ensureDbFile();
    const actor = requirePermission(db, userId, 'settings.manage');
    const prev = defaultSystemSettings(db.systemSettings);
    const next = defaultSystemSettings({
      maxSponsoredSlots:
        input.maxSponsoredSlots !== undefined ? input.maxSponsoredSlots : prev.maxSponsoredSlots,
      requirePhoneForHighRisk:
        input.requirePhoneForHighRisk !== undefined
          ? input.requirePhoneForHighRisk
          : prev.requirePhoneForHighRisk,
      maintenanceBanner:
        input.maintenanceBanner !== undefined ? input.maintenanceBanner : prev.maintenanceBanner,
    });

    db.systemSettings = next;
    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'settings_updated',
      targetListingId: null,
      targetUserId: null,
      reportId: null,
      reason: input.reason.trim(),
      metadata: {
        maxSponsoredSlots: next.maxSponsoredSlots,
        requirePhoneForHighRisk: next.requirePhoneForHighRisk,
        maintenanceBanner: next.maintenanceBanner,
      },
      createdAt: new Date().toISOString(),
    });
    saveDb(db);
    return next;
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
        buyer: toPublicSeller(profileMap.get(req.buyerId)!, false, db),
        responses: db.buyerRequestResponses
          .filter((r) => r.requestId === req.id)
          .map((r) => ({
            ...r,
            seller: toPublicSeller(profileMap.get(r.sellerId)!, false, db),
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
    if (status === 'fulfilled' || status === 'closed') {
      syncLocalBoostsOnTargetChange(db, 'BUYER_REQUEST', req.id, 'STOP_TERMINAL', `Buyer request marked ${status}.`);
    } else if (status === 'open') {
      syncLocalBoostsOnTargetChange(db, 'BUYER_REQUEST', req.id, 'RESUME_ACTIVE');
    }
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
    reviews: SellerReview[];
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
      seller: toPublicSeller(profile, false, db),
      listings: sellerListings,
      reviews: db.sellerReviews
        .filter((r) => r.sellerId === profile.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      stats: {
        activeCount: sellerListings.filter((l) => l.status === 'active').length,
        soldCount: sellerListings.filter((l) => l.status === 'sold').length,
        totalEnquiries: sellerListings.reduce((sum, l) => sum + l.enquiriesCount, 0),
        totalViews: sellerListings.reduce((sum, l) => sum + l.viewsCount, 0),
      },
    };
  },

  // ---- SELLER REVIEWS (Interaction-Gated) ----
  listSellerReviews(sellerId: string): SellerReview[] {
    const db = ensureDbFile();
    return db.sellerReviews
      .filter((r) => r.sellerId === sellerId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  submitSellerReview(
    userId: string | null,
    input: { conversationId: string; rating: number; comment: string }
  ): SellerReview {
    const db = ensureDbFile();
    const reviewer = requireActiveProfile(db, userId);
    const conv = db.conversations.find((c) => c.id === input.conversationId);
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.buyerId !== reviewer.id) {
      throw new AppError('Only the buyer in this conversation can leave a seller review.', 403);
    }

    const msgCount = db.messages.filter((m) => m.conversationId === conv.id).length;
    const hasAcceptedOffer = db.offers.some(
      (o) => o.conversationId === conv.id && o.status === 'accepted'
    );
    if (!hasAcceptedOffer && msgCount < 2) {
      throw new AppError(
        'Exchange at least 2 messages or accept an offer before reviewing this seller.',
        400
      );
    }

    const listing = db.listings.find((l) => l.id === conv.listingId);
    const now = new Date().toISOString();
    const existing = db.sellerReviews.find(
      (r) => r.conversationId === conv.id && r.reviewerId === reviewer.id
    );
    if (existing) {
      existing.rating = Math.min(5, Math.max(1, Math.round(input.rating)));
      existing.comment = input.comment.trim();
      existing.updatedAt = now;
      saveDb(db);
      return existing;
    }

    const created: SellerReview = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      sellerId: conv.sellerId,
      reviewerId: reviewer.id,
      reviewerName: reviewer.fullName,
      conversationId: conv.id,
      listingId: conv.listingId ?? (conv.contextId || conv.id),
      listingTitle: listing?.title ?? 'Listing',
      rating: Math.min(5, Math.max(1, Math.round(input.rating))),
      comment: input.comment.trim(),
      sellerReply: null,
      createdAt: now,
      updatedAt: now,
    };
    db.sellerReviews.unshift(created);
    saveDb(db);
    return created;
  },

  replyToSellerReview(userId: string | null, reviewId: string, reply: string): SellerReview {
    const db = ensureDbFile();
    const seller = requireActiveProfile(db, userId);
    const review = db.sellerReviews.find((r) => r.id === reviewId);
    if (!review) throw new AppError('Review not found.', 404);
    if (review.sellerId !== seller.id) {
      throw new AppError('You can only reply to reviews on your own profile.', 403);
    }
    review.sellerReply = reply.trim();
    review.updatedAt = new Date().toISOString();
    saveDb(db);
    return review;
  },

  // ---- CALLBACK REQUESTS ----
  createCallbackRequest(
    userId: string | null,
    input: { listingId: string; name: string; phone: string; preferredTime?: string }
  ): CallbackRequest {
    const db = ensureDbFile();
    const listing = db.listings.find((l) => l.id === input.listingId);
    if (!listing || listing.status !== 'active') {
      throw new AppError('Listing is not active.', 404);
    }
    if (userId && userId === listing.sellerId) {
      throw new AppError('You cannot request a callback on your own listing.', 400);
    }
    const phoneE164 = normalizeNigerianPhone(input.phone.trim());
    if (!phoneE164) {
      throw new AppError('Enter a valid Nigerian +234 phone number for the callback.', 400);
    }

    const now = new Date().toISOString();
    const cb: CallbackRequest = {
      id: `cb-${crypto.randomUUID().slice(0, 8)}`,
      listingId: listing.id,
      sellerId: listing.sellerId,
      requesterId: userId,
      requesterName: input.name.trim(),
      phoneE164,
      preferredTime: input.preferredTime?.trim() || null,
      status: 'pending',
      createdAt: now,
    };
    db.callbackRequests.unshift(cb);
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: listing.sellerId,
      type: 'callback_request',
      title: `Callback requested for ${listing.title}`,
      body: `${cb.requesterName} (${phoneE164}) asked for a call back${cb.preferredTime ? ` (${cb.preferredTime})` : ''}.`,
      listingId: listing.id,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    saveDb(db);
    return cb;
  },

  listSellerCallbackRequests(userId: string | null): Array<CallbackRequest & { listingTitle: string }> {
    const db = ensureDbFile();
    const seller = requireActiveProfile(db, userId);
    const listingMap = new Map(db.listings.map((l) => [l.id, l.title]));
    return db.callbackRequests
      .filter((c) => c.sellerId === seller.id)
      .map((c) => ({ ...c, listingTitle: listingMap.get(c.listingId) ?? 'Listing' }));
  },

  updateCallbackRequestStatus(
    userId: string | null,
    callbackId: string,
    status: 'called' | 'dismissed'
  ): CallbackRequest {
    const db = ensureDbFile();
    const seller = requireActiveProfile(db, userId);
    const cb = db.callbackRequests.find((c) => c.id === callbackId);
    if (!cb) throw new AppError('Callback request not found.', 404);
    if (cb.sellerId !== seller.id) throw new AppError('Forbidden.', 403);
    cb.status = status;
    saveDb(db);
    return cb;
  },

  // ---- SUPPORT & SUSPENSION APPEALS ----
  submitAppeal(
    userId: string | null,
    input: {
      emailOrPhone?: string;
      password?: string;
      listingId?: string | null;
      reason: string;
      message: string;
    }
  ): ModerationAppeal {
    const db = ensureDbFile();
    let actor = userId ? db.profiles.find((p) => p.id === userId) : undefined;
    if (!actor && input.emailOrPhone && input.password) {
      const raw = input.emailOrPhone.trim();
      const normPhone = normalizeNigerianPhone(raw);
      const found = db.profiles.find(
        (p) =>
          p.email.toLowerCase() === raw.toLowerCase() ||
          (normPhone && p.phoneE164 === normPhone)
      );
      if (found && verifyPassword(input.password, found.passwordHash)) {
        actor = found;
      }
    }
    if (!actor) {
      throw new AppError('Sign in or provide your account credentials to submit an appeal.', 401);
    }

    const now = new Date().toISOString();
    const appeal: ModerationAppeal = {
      id: `apl-${crypto.randomUUID().slice(0, 8)}`,
      userId: actor.id,
      userName: actor.fullName,
      listingId: input.listingId ?? null,
      reason: input.reason.trim(),
      message: input.message.trim(),
      status: 'open',
      adminNote: null,
      createdAt: now,
      updatedAt: now,
    };
    db.appeals.unshift(appeal);
    saveDb(db);
    return appeal;
  },

  listMyAppeals(userId: string | null): ModerationAppeal[] {
    const db = ensureDbFile();
    if (!userId) throw new AppError('Authentication required.', 401);
    return db.appeals.filter((a) => a.userId === userId);
  },

  queryAdminUsers(
    userId: string | null,
    params: { q?: string; role?: string; status?: string; page?: number; pageSize?: number } = {}
  ): PaginatedAdminUsers {
    const db = ensureDbFile();
    requirePermission(db, userId, 'users.view');
    const q = (params.q ?? '').trim().toLowerCase();
    const roleFilter = params.role && params.role !== 'ALL' ? normalizeRole(params.role) : null;
    const status = params.status || 'all';
    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize ?? 20) || 20));

    const filtered = db.profiles
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .filter((p) => {
        if (roleFilter && normalizeRole(p.role) !== roleFilter) return false;
        if (status === 'suspended' && !p.isSuspended) return false;
        if (status === 'verified_id' && !p.idVerified && !p.businessVerified) return false;
        if (
          status === 'verified_badge' &&
          !p.verifiedSeller &&
          !p.externalVerified &&
          !p.verifiedProvider &&
          !p.verifiedLogisticsPartner &&
          !p.verifiedOverseasAgent
        ) {
          return false;
        }
        if (status === 'unverified' && (p.phoneVerified || p.emailVerified || p.idVerified)) return false;
        if (!q) return true;
        return (
          p.fullName.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q) ||
          (p.phoneE164 ?? '').toLowerCase().includes(q) ||
          (p.businessName ?? '').toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q) ||
          p.state.toLowerCase().includes(q)
        );
      });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const offset = (page - 1) * pageSize;
    const items = filtered.slice(offset, offset + pageSize).map((p) => {
      const summary = toAdminUserSummary(p);
      return {
        ...summary,
        email: maskEmail(summary.email),
        phoneE164: maskPhone(summary.phoneE164),
      };
    });

    return { items, page, pageSize, total, totalPages };
  },

  setUserVerificationBadge(
    userId: string | null,
    input: {
      targetUserId: string;
      badgeType: VerificationBadgeType;
      grant: boolean;
      reason: string;
      referenceId?: string;
    }
  ): AdminUserSummary {
    const db = ensureDbFile();
    const requiredPerm: Permission = input.grant ? 'verification.grant' : 'verification.revoke';
    const actor = requirePermission(db, userId, requiredPerm);
    if (!input.reason || input.reason.trim().length < 3) {
      throw new AppError('Provide a verification reason (at least 3 characters).', 400);
    }
    const target = db.profiles.find((p) => p.id === input.targetUserId);
    if (!target) throw new AppError('Target user not found.', 404);
    if (target.id === actor.id) {
      throw new AppError('Administrators cannot modify their own verification badges.', 403);
    }
    if (!canActOnTargetRole(actor.role, target.role)) {
      throw new AppError('Cannot modify verification for equal or higher privilege accounts.', 403);
    }

    const now = new Date().toISOString();
    const refId = input.referenceId?.trim() || `VER-${actor.id}-${Date.now()}`;
    switch (input.badgeType) {
      case 'id_verified':
        target.idVerified = input.grant;
        break;
      case 'business_verified':
        target.businessVerified = input.grant;
        break;
      case 'verified_seller':
        target.verifiedSeller = input.grant;
        target.externalVerified = input.grant;
        target.externalVerifiedAt = input.grant ? now : null;
        target.externalVerificationRef = refId;
        break;
      case 'verified_provider':
        target.verifiedProvider = input.grant;
        break;
      case 'verified_logistics_partner':
        target.verifiedLogisticsPartner = input.grant;
        break;
      case 'verified_overseas_agent':
        target.verifiedOverseasAgent = input.grant;
        break;
    }

    db.verificationDecisions = db.verificationDecisions ?? [];
    db.verificationDecisions.unshift({
      id: `vd-${crypto.randomUUID().slice(0, 8)}`,
      targetUserId: target.id,
      actorId: actor.id,
      verificationType: input.badgeType,
      action: input.grant ? 'grant' : 'revoke',
      reason: input.reason.trim(),
      referenceId: refId,
      createdAt: now,
    });

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: input.grant ? 'verification_badge_granted' : 'verification_badge_revoked',
      targetListingId: null,
      targetUserId: target.id,
      reportId: null,
      reason: input.reason.trim(),
      metadata: { badgeType: input.badgeType, grant: input.grant, referenceId: refId },
      createdAt: now,
    });

    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: target.id,
      type: 'moderation',
      title: input.grant
        ? `Verification badge granted: ${input.badgeType.replace(/_/g, ' ')}`
        : `Verification badge revoked: ${input.badgeType.replace(/_/g, ' ')}`,
      body: input.reason.trim(),
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });

    saveDb(db);
    return toAdminUserSummary(target);
  },

  startContextConversation(
    userId: string | null,
    input: {
      recipientId: string;
      contextType: ConversationContextType;
      contextId: string;
      contextTitle: string;
      initialMessage?: string;
    }
  ): ConversationDetail {
    const db = ensureDbFile();
    const actor = requireActiveProfile(db, userId);
    if (actor.id === input.recipientId) {
      throw new AppError('You cannot start a conversation with yourself.', 400);
    }
    const recipient = db.profiles.find((p) => p.id === input.recipientId);
    if (!recipient || recipient.isSuspended) {
      throw new AppError('Recipient account is unavailable.', 404);
    }
    const blocked = db.blocks.some(
      (b) =>
        (b.blockerId === actor.id && b.blockedId === recipient.id) ||
        (b.blockerId === recipient.id && b.blockedId === actor.id)
    );
    if (blocked) {
      throw new AppError('Messaging is unavailable because one account has blocked the other.', 403);
    }

    let conv = db.conversations.find(
      (c) =>
        (c.contextType || 'PRODUCT_LISTING') === input.contextType &&
        c.contextId === input.contextId &&
        ((c.buyerId === actor.id && c.sellerId === recipient.id) ||
          (c.buyerId === recipient.id && c.sellerId === actor.id))
    );
    const now = new Date().toISOString();
    if (!conv) {
      conv = {
        id: `conv-${crypto.randomUUID().slice(0, 8)}`,
        listingId: null,
        contextType: input.contextType,
        contextId: input.contextId,
        contextTitle: input.contextTitle.trim(),
        buyerId: actor.id,
        sellerId: recipient.id,
        collectionNote: null,
        shareSellerPhone: false,
        lastMessageAt: now,
        createdAt: now,
      };
      db.conversations.push(conv);
    }

    if (input.initialMessage?.trim()) {
      enforceRateLimit(db, actor.id, 'send_message');
      db.messages.push({
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        conversationId: conv.id,
        senderId: actor.id,
        kind: 'text',
        body: input.initialMessage.trim(),
        offerId: null,
        createdAt: now,
      });
      conv.lastMessageAt = now;
    }

    saveDb(db);
    return this.buildConversationDetail(db, conv.id, actor.id)!;
  },
};
