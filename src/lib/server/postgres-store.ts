import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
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
import { syncPostgresBoostsOnTargetChange } from './boost-sync';
import { buildVirtualContextListing } from './store';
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
import { createInitialSeedDatabase } from './seed-data';
import type { SearchListingsParams } from './store';
import {
  applySponsoredSlotCap,
  computeSellerMetrics,
  evaluateListingPublishGuard,
} from './trust-rules';

let poolInstance: Pool | null = null;
let initPromise: Promise<void> | null = null;

function getPool(): Pool {
  if (!poolInstance) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new AppError('DATABASE_URL is not configured.', 500);
    }
    const useSsl =
      process.env.DATABASE_SSL === 'true' ||
      connectionString.includes('sslmode=require');

    poolInstance = new Pool({
      connectionString,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      max: 15,
      idleTimeoutMillis: 30_000,
    });
  }
  return poolInstance;
}

export async function closePostgresPool(): Promise<void> {
  if (poolInstance) {
    const closing = poolInstance;
    poolInstance = null;
    initPromise = null;
    await closing.end();
  }
}

async function runSchemaMigrationsOnly(client: PoolClient): Promise<void> {
  const migrationsDir = path.join(process.cwd(), 'migrations', 'postgres');
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await client.query(sql);
  }
}

async function runDemoSeedOnly(
  client: PoolClient,
  options: { allowProductionEmergency?: boolean; demoPassword?: string } = {}
): Promise<void> {
  if (process.env.NODE_ENV === 'production' && !options.allowProductionEmergency) {
    throw new AppError(
      'SECURITY ERROR: Demo seeding is disabled when NODE_ENV=production.',
      403
    );
  }

  const seed = createInitialSeedDatabase({ demoPassword: options.demoPassword });
  // Defense-in-depth: demo accounts must never possess administrator privileges
  const nonAdminProfiles = seed.profiles.map((p) => ({
    ...p,
    role: 'USER' as const,
  }));

  for (const p of nonAdminProfiles) {
    await client.query(
      `insert into public.profiles (
        id, full_name, email, password_hash, phone_e164, phone_public, account_type,
        business_name, business_slug, business_bio, opening_hours, website_url, instagram_handle,
        state, city, area, avatar_url, phone_verified, email_verified, id_verified,
        external_verified, external_verified_at, external_verification_ref,
        role, is_suspended, suspension_reason, last_active_at, created_at, updated_at
      ) values (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29
      ) on conflict (id) do nothing`,
      [
        p.id,
        p.fullName,
        p.email,
        p.passwordHash,
        p.phoneE164,
        p.phonePublic,
        p.accountType,
        p.businessName,
        p.businessSlug,
        p.businessBio,
        p.openingHours,
        p.websiteUrl,
        p.instagramHandle,
        p.state,
        p.city,
        p.area,
        p.avatarUrl,
        p.phoneVerified,
        p.emailVerified,
        p.idVerified,
        p.externalVerified,
        p.externalVerifiedAt,
        p.externalVerificationRef,
        p.role,
        p.isSuspended,
        p.suspensionReason,
        p.lastActiveAt,
        p.createdAt,
        p.createdAt,
      ]
    );
  }

  for (const l of seed.listings) {
    await client.query(
      `insert into public.listings (
        id, seller_id, title, description, category, condition, price_ngn, previous_price_ngn,
        min_offer_ngn, is_negotiable, state, city, area, attributes, photos, status, moderation_note,
        views_count, saves_count, enquiries_count, is_promoted, promoted_until, renewed_at, created_at, updated_at
      ) values (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25
      ) on conflict (id) do nothing`,
      [
        l.id,
        l.sellerId,
        l.title,
        l.description,
        l.category,
        l.condition,
        l.priceNgn,
        l.previousPriceNgn,
        l.minOfferNgn,
        l.isNegotiable,
        l.state,
        l.city,
        l.area,
        JSON.stringify(l.attributes),
        JSON.stringify(l.photos),
        l.status,
        l.moderationNote ?? null,
        l.viewsCount,
        l.savesCount,
        l.enquiriesCount,
        l.isPromoted,
        l.promotedUntil,
        l.renewedAt,
        l.createdAt,
        l.updatedAt,
      ]
    );
  }

  for (const s of seed.savedListings) {
    await client.query(
      `insert into public.saved_listings (user_id, listing_id, created_at)
       values ($1, $2, $3) on conflict do nothing`,
      [s.userId, s.listingId, s.createdAt]
    );
  }

  for (const ss of seed.savedSearches) {
    await client.query(
      `insert into public.saved_searches (
        id, user_id, name, query, category, state, city, min_price, max_price, condition,
        attributes, notify_in_app, created_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (id) do nothing`,
      [
        ss.id,
        ss.userId,
        ss.name,
        ss.query,
        ss.category,
        ss.state,
        ss.city,
        ss.minPrice,
        ss.maxPrice,
        ss.condition,
        JSON.stringify(ss.attributes),
        ss.notifyInApp,
        ss.createdAt,
      ]
    );
  }

  for (const a of seed.alerts) {
    await client.query(
      `insert into public.alerts (
        id, user_id, type, title, body, listing_id, saved_search_id, is_read, created_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (id) do nothing`,
      [
        a.id,
        a.userId,
        a.type,
        a.title,
        a.body,
        a.listingId,
        a.savedSearchId,
        a.isRead,
        a.createdAt,
      ]
    );
  }

  for (const br of seed.buyerRequests) {
    await client.query(
      `insert into public.buyer_requests (
        id, buyer_id, title, category, max_budget_ngn, state, city, description, status, created_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (id) do nothing`,
      [
        br.id,
        br.buyerId,
        br.title,
        br.category,
        br.maxBudgetNgn,
        br.state,
        br.city,
        br.description,
        br.status,
        br.createdAt,
      ]
    );
  }

  for (const c of seed.conversations) {
    await client.query(
      `insert into public.conversations (
        id, listing_id, buyer_id, seller_id, collection_note, share_seller_phone, last_message_at, created_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do nothing`,
      [
        c.id,
        c.listingId,
        c.buyerId,
        c.sellerId,
        c.collectionNote,
        c.shareSellerPhone,
        c.lastMessageAt,
        c.createdAt,
      ]
    );
  }

  for (const m of seed.messages) {
    await client.query(
      `insert into public.messages (id, conversation_id, sender_id, kind, body, offer_id, created_at)
       values ($1,$2,$3,$4,$5,$6,$7) on conflict (id) do nothing`,
      [m.id, m.conversationId, m.senderId, m.kind, m.body, m.offerId, m.createdAt]
    );
  }

  for (const rv of seed.sellerReviews) {
    await client.query(
      `insert into public.seller_reviews (
        id, seller_id, reviewer_id, conversation_id, listing_id, rating, comment, seller_reply, created_at, updated_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (id) do nothing`,
      [
        rv.id,
        rv.sellerId,
        rv.reviewerId,
        rv.conversationId,
        rv.listingId,
        rv.rating,
        rv.comment,
        rv.sellerReply,
        rv.createdAt,
        rv.updatedAt,
      ]
    );
  }
}

export async function ensurePostgresReady(): Promise<Pool> {
  assertProductionSecurityConfig();
  const pool = getPool();
  if (!initPromise && process.env.AUTO_MIGRATE !== 'false') {
    initPromise = (async () => {
      const client = await pool.connect();
      try {
        await runSchemaMigrationsOnly(client);
      } finally {
        client.release();
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  if (initPromise) await initPromise;
  return pool;
}

export async function migratePostgresSchemaExplicit(): Promise<void> {
  assertProductionSecurityConfig();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await runSchemaMigrationsOnly(client);
  } finally {
    client.release();
  }
}

export async function seedPostgresDemoExplicit(
  options: { allowProductionEmergency?: boolean; demoPassword?: string } = {}
): Promise<void> {
  if (process.env.NODE_ENV === 'production' && !options.allowProductionEmergency) {
    throw new AppError(
      'Refusing to seed demonstration accounts in production without explicit emergency override.',
      403
    );
  }
  const pool = getPool();
  const client = await pool.connect();
  try {
    await runSchemaMigrationsOnly(client);
    await runDemoSeedOnly(client, options);
  } finally {
    client.release();
  }
}

type DbRow = Record<string, any>;

function mapProfile(r: DbRow): Profile {
  return {
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    phoneE164: r.phone_e164,
    phonePublic: Boolean(r.phone_public),
    accountType: r.account_type,
    businessName: r.business_name,
    businessSlug: r.business_slug,
    businessBio: r.business_bio,
    openingHours: r.opening_hours,
    websiteUrl: r.website_url ?? null,
    instagramHandle: r.instagram_handle ?? null,
    state: r.state,
    city: r.city,
    area: r.area,
    avatarUrl: r.avatar_url,
    phoneVerified: Boolean(r.phone_verified),
    emailVerified: Boolean(r.email_verified),
    idVerified: Boolean(r.id_verified),
    businessVerified: Boolean(r.business_verified),
    verifiedSeller: Boolean(r.verified_seller || r.external_verified),
    verifiedProvider: Boolean(r.verified_provider),
    verifiedLogisticsPartner: Boolean(r.verified_logistics_partner),
    verifiedOverseasAgent: Boolean(r.verified_overseas_agent),
    externalVerified: Boolean(r.external_verified),
    externalVerifiedAt: r.external_verified_at ? new Date(r.external_verified_at).toISOString() : null,
    externalVerificationRef: r.external_verification_ref ?? null,
    role: normalizeRole(r.role),
    isSuspended: Boolean(r.is_suspended),
    suspensionReason: r.suspension_reason,
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    lastReauthenticatedAt: r.last_reauthenticated_at
      ? new Date(r.last_reauthenticated_at).toISOString()
      : null,
    mfaEnabled: Boolean(r.mfa_enabled),
    lastActiveAt: r.last_active_at ? new Date(r.last_active_at).toISOString() : new Date(r.created_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function mapAdminUserSummary(r: DbRow): AdminUserSummary {
  return {
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    phoneE164: r.phone_e164 ?? null,
    accountType: r.account_type,
    businessName: r.business_name ?? null,
    state: r.state,
    city: r.city,
    role: normalizeRole(r.role),
    isSuspended: Boolean(r.is_suspended),
    suspensionReason: r.suspension_reason ?? null,
    phoneVerified: Boolean(r.phone_verified),
    emailVerified: Boolean(r.email_verified),
    idVerified: Boolean(r.id_verified),
    businessVerified: Boolean(r.business_verified),
    verifiedSeller: Boolean(r.verified_seller || r.external_verified),
    verifiedProvider: Boolean(r.verified_provider),
    verifiedLogisticsPartner: Boolean(r.verified_logistics_partner),
    verifiedOverseasAgent: Boolean(r.verified_overseas_agent),
    externalVerified: Boolean(r.external_verified),
    externalVerificationRef: r.external_verification_ref ?? null,
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    lastActiveAt: r.last_active_at
      ? new Date(r.last_active_at).toISOString()
      : new Date(r.created_at).toISOString(),
    mfaEnabled: Boolean(r.mfa_enabled),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function mapPublicSeller(
  r: DbRow,
  includePhone = false,
  metrics?: {
    avgRating: number | null;
    reviewCount: number;
    responseRatePct: number | null;
    avgResponseMinutes: number | null;
  }
): PublicSellerProfile {
  return {
    id: r.id,
    fullName: r.full_name,
    accountType: r.account_type,
    businessName: r.business_name,
    businessSlug: r.business_slug,
    businessBio: r.business_bio,
    openingHours: r.opening_hours,
    websiteUrl: r.website_url ?? null,
    instagramHandle: r.instagram_handle ?? null,
    state: r.state,
    city: r.city,
    area: r.area,
    avatarUrl: r.avatar_url,
    phoneVerified: Boolean(r.phone_verified),
    emailVerified: Boolean(r.email_verified),
    idVerified: Boolean(r.id_verified),
    businessVerified: Boolean(r.business_verified),
    verifiedSeller: Boolean(r.verified_seller || r.external_verified),
    verifiedProvider: Boolean(r.verified_provider),
    verifiedLogisticsPartner: Boolean(r.verified_logistics_partner),
    verifiedOverseasAgent: Boolean(r.verified_overseas_agent),
    externalVerified: Boolean(r.external_verified),
    isSuspended: Boolean(r.is_suspended),
    lastActiveAt: r.last_active_at ? new Date(r.last_active_at).toISOString() : new Date(r.created_at).toISOString(),
    avgRating: metrics?.avgRating ?? null,
    reviewCount: metrics?.reviewCount ?? 0,
    responseRatePct: metrics?.responseRatePct ?? null,
    avgResponseMinutes: metrics?.avgResponseMinutes ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    phoneE164: includePhone || r.phone_public ? r.phone_e164 : null,
  };
}

function mapListing(r: DbRow): Listing {
  return {
    id: r.id,
    sellerId: r.seller_id,
    title: r.title,
    description: r.description,
    category: r.category,
    condition: r.condition,
    priceNgn: Number(r.price_ngn),
    previousPriceNgn: r.previous_price_ngn !== null ? Number(r.previous_price_ngn) : null,
    minOfferNgn: r.min_offer_ngn !== null && r.min_offer_ngn !== undefined ? Number(r.min_offer_ngn) : null,
    isNegotiable: Boolean(r.is_negotiable),
    state: r.state,
    city: r.city,
    area: r.area,
    attributes: (r.attributes ?? {}) as Record<string, string | number | boolean | null>,
    photos: (r.photos ?? []) as ListingPhoto[],
    status: r.status,
    moderationNote: r.moderation_note ?? null,
    viewsCount: Number(r.views_count),
    savesCount: Number(r.saves_count),
    enquiriesCount: Number(r.enquiries_count),
    isPromoted: Boolean(r.is_promoted),
    promotedUntil: r.promoted_until ? new Date(r.promoted_until).toISOString() : null,
    renewedAt: new Date(r.renewed_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapSavedSearch(r: DbRow): SavedSearch {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    query: r.query ?? '',
    category: (r.category ?? '') as CategorySlug | '',
    state: r.state ?? '',
    city: r.city ?? '',
    minPrice: r.min_price !== null ? Number(r.min_price) : null,
    maxPrice: r.max_price !== null ? Number(r.max_price) : null,
    condition: (r.condition ?? '') as ListingCondition | '',
    attributes: (r.attributes ?? {}) as Record<string, string>,
    notifyInApp: Boolean(r.notify_in_app),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function mapOffer(r: DbRow): Offer {
  const expiresAt = r.expires_at ? new Date(r.expires_at).toISOString() : null;
  const expired =
    r.status === 'pending' && expiresAt && new Date(expiresAt).getTime() < Date.now();
  return {
    id: r.id,
    conversationId: r.conversation_id,
    listingId: r.listing_id,
    buyerId: r.buyer_id,
    sellerId: r.seller_id,
    amountNgn: Number(r.amount_ngn),
    proposedBy: r.proposed_by,
    note: r.note,
    status: expired ? 'expired' : r.status,
    parentOfferId: r.parent_offer_id,
    expiresAt,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapMessage(r: DbRow): ChatMessage {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    kind: r.kind,
    body: r.body,
    offerId: r.offer_id,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function requireActivePostgresUser(pool: Pool, userId: string | null): Promise<Profile> {
  return requireActiveUser(pool, userId);
}

async function requireActiveUser(pool: Pool, userId: string | null): Promise<Profile> {
  if (!userId) {
    throw new AppError('Authentication required. Please sign in to continue.', 401);
  }
  const { rows } = await pool.query('select * from public.profiles where id = $1', [userId]);
  if (!rows[0]) throw new AppError('Account not found.', 401);
  const profile = mapProfile(rows[0]);
  if (profile.isSuspended) {
    throw new AppError(
      `Your account is suspended${profile.suspensionReason ? `: ${profile.suspensionReason}` : '.'}`,
      403
    );
  }
  return profile;
}

async function requirePermissionUser(
  pool: Pool,
  userId: string | null,
  permission: Permission
): Promise<Profile> {
  const user = await requireActiveUser(pool, userId);
  if (!hasPermission(user.role, permission)) {
    throw new AppError(`Forbidden: requires ${permission} permission.`, 403);
  }
  return user;
}

async function enforcePgRateLimit(
  pool: Pool,
  userId: string,
  action: RateLimitRule['action']
): Promise<void> {
  const rule = RATE_LIMIT_RULES[action];
  const cutoff = new Date(Date.now() - rule.windowMs).toISOString();
  const { rows } = await pool.query<{ count: string }>(
    `select count(*)::text as count from public.rate_limit_events
     where user_id = $1 and action = $2 and created_at > $3`,
    [userId, action, cutoff]
  );
  if (Number(rows[0]?.count ?? '0') >= rule.maxRequests) {
    throw new RateLimitError(
      `Too many requests for ${action.replace('_', ' ')}. Please wait a moment and try again.`,
      Math.ceil(rule.windowMs / 1000)
    );
  }
  await pool.query(
    'insert into public.rate_limit_events (user_id, action) values ($1, $2)',
    [userId, action]
  );
}

async function triggerSavedSearchAlerts(pool: Pool, listing: Listing): Promise<void> {
  if (listing.status !== 'active') return;
  const { rows } = await pool.query(
    'select * from public.saved_searches where notify_in_app = true and user_id <> $1',
    [listing.sellerId]
  );
  for (const row of rows) {
    const ss = mapSavedSearch(row);
    if (!listingMatchesSavedSearch(listing, ss)) continue;
    const exists = await pool.query(
      `select 1 from public.alerts
       where user_id = $1 and listing_id = $2 and saved_search_id = $3 and type = 'saved_search_match'`,
      [ss.userId, listing.id, ss.id]
    );
    if (exists.rowCount && exists.rowCount > 0) continue;
    await pool.query(
      `insert into public.alerts (id, user_id, type, title, body, listing_id, saved_search_id)
       values ($1,$2,'saved_search_match',$3,$4,$5,$6)`,
      [
        `alt-${crypto.randomUUID().slice(0, 8)}`,
        ss.userId,
        `New match for "${ss.name}"`,
        `${listing.title} — ${formatNaira(listing.priceNgn)} in ${listing.city}, ${listing.state}.`,
        listing.id,
        ss.id,
      ]
    );
  }
}

async function triggerPriceDropAlerts(
  pool: Pool,
  listing: Listing,
  oldPrice: number,
  newPrice: number
): Promise<void> {
  if (newPrice >= oldPrice) return;
  const { rows } = await pool.query<{ user_id: string }>(
    'select user_id from public.saved_listings where listing_id = $1 and user_id <> $2',
    [listing.id, listing.sellerId]
  );
  for (const r of rows) {
    await pool.query(
      `insert into public.alerts (id, user_id, type, title, body, listing_id)
       values ($1,$2,'price_drop',$3,$4,$5)`,
      [
        `alt-${crypto.randomUUID().slice(0, 8)}`,
        r.user_id,
        `Price dropped on ${listing.title}`,
        `Reduced from ${formatNaira(oldPrice)} to ${formatNaira(newPrice)}.`,
        listing.id,
      ]
    );
  }
}

async function fetchSellerMetricsMapPg(pool: Pool, sellerIds: string[]) {
  const uniqueIds = Array.from(new Set(sellerIds.filter(Boolean)));
  const result = new Map<
    string,
    {
      avgRating: number | null;
      reviewCount: number;
      responseRatePct: number | null;
      avgResponseMinutes: number | null;
    }
  >();
  if (uniqueIds.length === 0) return result;

  const [revRes, convRes] = await Promise.all([
    pool.query<{ seller_id: string; rating: number }>(
      'select seller_id, rating from public.seller_reviews where seller_id = any($1::text[])',
      [uniqueIds]
    ),
    pool.query<{ id: string; seller_id: string; buyer_id: string; created_at: Date }>(
      'select id, seller_id, buyer_id, created_at from public.conversations where seller_id = any($1::text[])',
      [uniqueIds]
    ),
  ]);

  const convIds = convRes.rows.map((c) => c.id);
  const msgRows =
    convIds.length > 0
      ? (
          await pool.query<{ conversation_id: string; sender_id: string; created_at: Date }>(
            'select conversation_id, sender_id, created_at from public.messages where conversation_id = any($1::text[])',
            [convIds]
          )
        ).rows
      : [];

  const reviews = revRes.rows.map((r) => ({ sellerId: r.seller_id, rating: Number(r.rating) }));
  const convs = convRes.rows.map((c) => ({
    id: c.id,
    sellerId: c.seller_id,
    buyerId: c.buyer_id,
    createdAt: new Date(c.created_at).toISOString(),
  }));
  const msgs = msgRows.map((m) => ({
    conversationId: m.conversation_id,
    senderId: m.sender_id,
    createdAt: new Date(m.created_at).toISOString(),
  }));

  for (const id of uniqueIds) {
    result.set(id, computeSellerMetrics(id, reviews, convs, msgs));
  }
  return result;
}

async function buildConversationDetailPg(
  pool: Pool,
  conversationId: string,
  viewerId: string
): Promise<ConversationDetail | null> {
  const convRes = await pool.query('select * from public.conversations where id = $1', [
    conversationId,
  ]);
  const cRow = convRes.rows[0];
  if (!cRow) return null;
  if (cRow.buyer_id !== viewerId && cRow.seller_id !== viewerId) {
    throw new AppError('You do not have permission to view this conversation.', 403);
  }

  const [listingRes, buyerRes, sellerRes, msgRes, offerRes, blockRes, metricsMap] =
    await Promise.all([
      cRow.listing_id
        ? pool.query('select * from public.listings where id = $1', [cRow.listing_id])
        : Promise.resolve({ rows: [] as DbRow[] }),
      pool.query('select * from public.profiles where id = $1', [cRow.buyer_id]),
      pool.query('select * from public.profiles where id = $1', [cRow.seller_id]),
      pool.query(
        'select * from public.messages where conversation_id = $1 order by created_at asc',
        [cRow.id]
      ),
      pool.query(
        'select * from public.offers where conversation_id = $1 order by created_at asc',
        [cRow.id]
      ),
      pool.query(
        `select blocker_id, blocked_id from public.blocks
         where (blocker_id = $1 and blocked_id = $2) or (blocker_id = $2 and blocked_id = $1)`,
        [cRow.buyer_id, cRow.seller_id]
      ),
      fetchSellerMetricsMapPg(pool, [cRow.seller_id]),
    ]);

  if (!buyerRes.rows[0] || !sellerRes.rows[0]) return null;
  if (cRow.listing_id && !listingRes.rows[0]) return null;
  const otherId = cRow.buyer_id === viewerId ? cRow.seller_id : cRow.buyer_id;

  const conversation: Conversation = {
    id: cRow.id,
    listingId: cRow.listing_id ?? null,
    contextType: (cRow.context_type as ConversationContextType) || 'PRODUCT_LISTING',
    contextId: cRow.context_id ?? cRow.listing_id ?? null,
    contextTitle: cRow.context_title ?? null,
    buyerId: cRow.buyer_id,
    sellerId: cRow.seller_id,
    collectionNote: cRow.collection_note,
    shareSellerPhone: Boolean(cRow.share_seller_phone),
    lastMessageAt: new Date(cRow.last_message_at).toISOString(),
    createdAt: new Date(cRow.created_at).toISOString(),
  };

  const resolvedSeller = mapPublicSeller(
    sellerRes.rows[0],
    Boolean(cRow.share_seller_phone),
    metricsMap.get(cRow.seller_id)
  );
  const effectiveListing = listingRes.rows[0]
    ? mapListing(listingRes.rows[0])
    : buildVirtualContextListing(conversation, resolvedSeller);

  return {
    conversation,
    listing: effectiveListing,
    buyer: mapPublicSeller(buyerRes.rows[0], false),
    seller: resolvedSeller,
    messages: msgRes.rows.map(mapMessage),
    offers: offerRes.rows.map(mapOffer),
    blockedByMe: blockRes.rows.some((b) => b.blocker_id === viewerId && b.blocked_id === otherId),
    blockedByOther: blockRes.rows.some((b) => b.blocker_id === otherId && b.blocked_id === viewerId),
  };
}

export const postgresStore = {
  async ping(): Promise<boolean> {
    const pool = await ensurePostgresReady();
    await pool.query('select 1');
    return true;
  },

  async registerUser(input: {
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
  }): Promise<Profile> {
    const pool = await ensurePostgresReady();
    const emailNorm = input.email.trim().toLowerCase();
    if (!emailNorm.includes('@')) throw new AppError('Please provide a valid email address.', 400);
    if (input.password.length < 6) {
      throw new AppError('Password must be at least 6 characters.', 400);
    }

    const dup = await pool.query(
      'select is_suspended from public.profiles where lower(email) = $1',
      [emailNorm]
    );
    if (dup.rowCount && dup.rowCount > 0) {
      if (dup.rows[0].is_suspended) {
        throw new AppError('This email belongs to a suspended account and cannot be reused.', 403);
      }
      throw new AppError('An account with this email already exists.', 409);
    }

    let phoneE164: string | null = null;
    if (input.phone && input.phone.trim()) {
      phoneE164 = normalizeNigerianPhone(input.phone.trim());
      if (!phoneE164) {
        throw new AppError(
          'Enter a valid Nigerian +234 phone number (e.g. +2348031234567 or 08031234567).',
          400
        );
      }
      const phoneDup = await pool.query(
        'select is_suspended from public.profiles where phone_e164 = $1',
        [phoneE164]
      );
      if (phoneDup.rowCount && phoneDup.rowCount > 0) {
        if (phoneDup.rows[0].is_suspended) {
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

    let businessSlug = baseSlug;
    if (baseSlug) {
      const slugExists = await pool.query(
        'select 1 from public.profiles where business_slug = $1',
        [baseSlug]
      );
      if (slugExists.rowCount && slugExists.rowCount > 0) {
        businessSlug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
      }
    }

    const id = `user-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.profiles (
        id, full_name, email, password_hash, phone_e164, account_type,
        business_name, business_slug, business_bio, opening_hours, state, city, area, role, last_login_at
      ) values ($1::text,$2::text,$3::text,$4::text,$5::text,$6::text,$7::text,$8::text,$9::text,$10::text,$11::text,$12::text,$13::text,'USER',now()) returning *`,
      [
        id,
        input.fullName.trim(),
        emailNorm,
        hashPassword(input.password),
        phoneE164,
        input.accountType ?? 'individual',
        businessName,
        businessSlug,
        input.businessBio?.trim() || null,
        input.openingHours?.trim() || null,
        input.state,
        input.city,
        input.area?.trim() || input.city,
      ]
    );
    return mapProfile(rows[0]);
  },

  async loginWithCredentials(emailOrPhone: string, password: string): Promise<Profile> {
    const pool = await ensurePostgresReady();
    const raw = emailOrPhone.trim();
    const normalizedPhone = normalizeNigerianPhone(raw);
    const { rows } = await pool.query(
      `select * from public.profiles
       where lower(email) = lower($1) or ($2::text is not null and phone_e164 = $2)
       order by (case when lower(email) = lower($1) then 0 else 1 end), (role <> 'USER') desc, updated_at desc
       limit 1`,
      [raw, normalizedPhone]
    );
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new AppError('Invalid email/phone or password.', 401);
    }
    const profile = mapProfile(user);
    if (profile.isSuspended) {
      throw new AppError(
        `This account has been suspended${profile.suspensionReason ? `: ${profile.suspensionReason}` : '.'}`,
        403
      );
    }
    await pool.query(
      'update public.profiles set last_active_at = now(), last_login_at = now() where id = $1::text',
      [profile.id]
    );
    return profile;
  },

  async requestPasswordReset(emailOrPhone: string): Promise<{
    deliveredExternally: boolean;
    provider: string;
    devHintCode?: string;
  }> {
    const pool = await ensurePostgresReady();
    const raw = emailOrPhone.trim();
    const normalizedPhone = normalizeNigerianPhone(raw);
    const { rows } = await pool.query(
      `select * from public.profiles
       where lower(email) = lower($1::text)
          or ($2::text is not null and phone_e164 = $3::text)
       limit 1`,
      [raw, normalizedPhone, normalizedPhone]
    );
    const row = rows[0];
    if (!row) {
      return { deliveredExternally: false, provider: 'silent' };
    }
    const profile = mapProfile(row);
    if (profile.isSuspended || normalizeRole(profile.role) !== 'USER') {
      return { deliveredExternally: false, provider: 'silent' };
    }

    await enforcePgRateLimit(pool, profile.id, 'password_reset');

    const code = crypto.randomInt(100000, 1000000).toString();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

    await pool.query(
      'update public.password_reset_tokens set used_at = $1::timestamptz where user_id = $2::text and used_at is null',
      [now, profile.id]
    );
    await pool.query(
      `insert into public.password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       values ($1::text, $2::text, $3::text, $4::timestamptz, $5::timestamptz)`,
      [`rst-${crypto.randomUUID().slice(0, 8)}`, profile.id, hashCode(code), expiresAt, now]
    );

    const usePhone = Boolean(normalizedPhone && profile.phoneE164 === normalizedPhone);
    return deliverPasswordResetCode({
      channel: usePhone ? 'phone' : 'email',
      target: usePhone && profile.phoneE164 ? profile.phoneE164 : profile.email,
      code,
      fullName: profile.fullName,
    });
  },

  async confirmPasswordReset(
    emailOrPhone: string,
    code: string,
    newPassword: string
  ): Promise<void> {
    const pool = await ensurePostgresReady();
    if (newPassword.length < 8) {
      throw new AppError('New password must be at least 8 characters long.', 400);
    }
    const raw = emailOrPhone.trim();
    const normalizedPhone = normalizeNigerianPhone(raw);
    const { rows } = await pool.query(
      `select * from public.profiles
       where lower(email) = lower($1::text)
          or ($2::text is not null and phone_e164 = $3::text)
       limit 1`,
      [raw, normalizedPhone, normalizedPhone]
    );
    if (!rows[0]) {
      throw new AppError('Invalid or expired password reset code.', 400);
    }
    const profile = mapProfile(rows[0]);
    if (profile.isSuspended || normalizeRole(profile.role) !== 'USER') {
      throw new AppError('Invalid or expired password reset code.', 400);
    }

    const tokenRes = await pool.query<{ id: string }>(
      `select id from public.password_reset_tokens
       where user_id = $1::text
         and token_hash = $2::text
         and used_at is null
         and expires_at > now()
       order by created_at desc
       limit 1`,
      [profile.id, hashCode(code.trim())]
    );
    const tokenRow = tokenRes.rows[0];
    if (!tokenRow) {
      throw new AppError('Invalid or expired password reset code.', 400);
    }

    const now = new Date().toISOString();
    await pool.query(
      'update public.password_reset_tokens set used_at = $1::timestamptz where id = $2::text',
      [now, tokenRow.id]
    );
    await pool.query(
      `update public.profiles
       set password_hash = $1::text,
           token_version = coalesce(token_version, 1) + 1,
           last_active_at = $2::timestamptz,
           updated_at = $3::timestamptz
       where id = $4::text`,
      [hashPassword(newPassword), now, now, profile.id]
    );
  },

  async reauthenticateUser(
    userId: string | null,
    password: string
  ): Promise<{ reauthenticatedAt: string }> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query<{ password_hash: string }>(
      'select password_hash from public.profiles where id = $1::text limit 1',
      [user.id]
    );
    if (!rows[0] || !verifyPassword(password, rows[0].password_hash)) {
      throw new AppError('Password confirmation failed. Please re-enter your current password.', 401);
    }
    const now = new Date().toISOString();
    await pool.query(
      'update public.profiles set last_reauthenticated_at = $1::timestamptz, last_active_at = $2::timestamptz where id = $3::text',
      [now, now, user.id]
    );
    return { reauthenticatedAt: now };
  },

  async issueSessionClaims(userId: string): Promise<{ tokenVersion: number; epoch: string | null }> {
    const pool = await ensurePostgresReady();
    const [userRes, epochRes] = await Promise.all([
      pool.query<{ token_version: number }>('select token_version from public.profiles where id = $1', [
        userId,
      ]),
      pool.query<{ value: string }>(
        "select value from public.system_settings where key = 'session_epoch' limit 1"
      ),
    ]);
    return {
      tokenVersion: Number(userRes.rows[0]?.token_version ?? 1),
      epoch: epochRes.rows[0]?.value ?? null,
    };
  },

  async validateSessionClaims(
    userId: string,
    ver: number,
    epoch: string | null
  ): Promise<boolean> {
    const pool = await ensurePostgresReady();
    const [userRes, epochRes] = await Promise.all([
      pool.query<{ token_version: number; is_suspended: boolean }>(
        'select token_version, is_suspended from public.profiles where id = $1 limit 1',
        [userId]
      ),
      pool.query<{ value: string }>(
        "select value from public.system_settings where key = 'session_epoch' limit 1"
      ),
    ]);
    const currentEpoch = epochRes.rows[0]?.value ?? null;
    if (currentEpoch !== (epoch ?? null)) {
      return false;
    }
    const row = userRes.rows[0];
    if (!row || row.is_suspended) return false;
    return Number(row.token_version ?? 1) === Number(ver ?? 1);
  },

  async getProfile(userId: string): Promise<Profile | null> {
    const pool = await ensurePostgresReady();
    const { rows } = await pool.query('select * from public.profiles where id = $1', [userId]);
    return rows[0] ? mapProfile(rows[0]) : null;
  },

  async getDemoDirectory() {
    const pool = await ensurePostgresReady();
    const { rows } = await pool.query(
      `select id, full_name, email, account_type, business_name, city, state, role
       from public.profiles order by created_at asc limit 5`
    );
    return rows.map((p) => {
      const role = normalizeRole(p.role);
      return {
        id: p.id as string,
        fullName: p.full_name as string,
        email: p.email as string,
        roleLabel: hasAnyAdminAccess(role)
          ? getRoleLabel(role)
          : p.business_name
            ? `Business Seller (${p.business_name})`
            : `Member (${p.city}, ${p.state})`,
        accountType: p.account_type as 'individual' | 'business',
        role,
      };
    });
  },

  async updateOwnProfile(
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
  ): Promise<Profile> {
    const pool = await ensurePostgresReady();
    const current = await requireActiveUser(pool, userId);

    let nextPhone = current.phoneE164;
    let nextPhoneVerified = current.phoneVerified;
    if (updates.phone !== undefined) {
      if (!updates.phone.trim()) {
        nextPhone = null;
        nextPhoneVerified = false;
      } else {
        const parsed = normalizeNigerianPhone(updates.phone.trim());
        if (!parsed) throw new AppError('Invalid Nigerian +234 phone number.', 400);
        const phoneClash = await pool.query(
          'select 1 from public.profiles where phone_e164 = $1 and id <> $2',
          [parsed, current.id]
        );
        if (phoneClash.rowCount && phoneClash.rowCount > 0) {
          throw new AppError('This +234 phone number is already linked to another account.', 409);
        }
        if (parsed !== current.phoneE164) {
          nextPhone = parsed;
          nextPhoneVerified = false;
        }
      }
    }

    const nextBizName =
      updates.businessName !== undefined
        ? updates.businessName?.trim() || null
        : current.businessName;
    let nextSlug = current.businessSlug;
    if (nextBizName && !nextSlug) {
      const baseSlug = nextBizName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const clash = await pool.query(
        'select 1 from public.profiles where business_slug = $1 and id <> $2',
        [baseSlug, current.id]
      );
      nextSlug =
        clash.rowCount && clash.rowCount > 0
          ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`
          : baseSlug;
    }

    const { rows } = await pool.query(
      `update public.profiles set
        full_name = $2,
        phone_e164 = $3,
        phone_verified = $4,
        phone_public = $5,
        state = $6,
        city = $7,
        area = $8,
        account_type = $9,
        business_name = $10,
        business_slug = $11,
        business_bio = $12,
        opening_hours = $13,
        website_url = $14,
        instagram_handle = $15,
        last_active_at = now(),
        updated_at = now()
       where id = $1 returning *`,
      [
        current.id,
        updates.fullName !== undefined ? updates.fullName.trim() : current.fullName,
        nextPhone,
        nextPhoneVerified,
        updates.phonePublic !== undefined ? updates.phonePublic : current.phonePublic,
        updates.state ?? current.state,
        updates.city ?? current.city,
        updates.area !== undefined ? updates.area.trim() || null : current.area,
        updates.accountType ?? current.accountType,
        nextBizName,
        nextSlug,
        updates.businessBio !== undefined
          ? updates.businessBio?.trim() || null
          : current.businessBio,
        updates.openingHours !== undefined
          ? updates.openingHours?.trim() || null
          : current.openingHours,
        updates.websiteUrl !== undefined ? updates.websiteUrl?.trim() || null : current.websiteUrl,
        updates.instagramHandle !== undefined
          ? updates.instagramHandle?.trim() || null
          : current.instagramHandle,
      ]
    );
    return mapProfile(rows[0]);
  },

  async updateOwnAvatar(userId: string | null, avatarUrl: string | null): Promise<Profile> {
    const pool = await ensurePostgresReady();
    const current = await requireActiveUser(pool, userId);
    // Updates avatar_url only; never touches verification columns
    const { rows } = await pool.query(
      `update public.profiles
       set avatar_url = $2::text,
           last_active_at = now(),
           updated_at = now()
       where id = $1::text
       returning *`,
      [current.id, avatarUrl]
    );
    return mapProfile(rows[0]);
  },

  async setExternalVerificationStatus(input: {
    userId?: string;
    email?: string;
    phone?: string;
    verified: boolean;
    referenceId: string;
    actorId?: string | null;
  }): Promise<Profile> {
    const pool = await ensurePostgresReady();
    const normPhone = input.phone ? normalizeNigerianPhone(input.phone) : null;
    const { rows } = await pool.query(
      `select * from public.profiles
       where ($1::text is not null and id = $1)
          or ($2::text is not null and lower(email) = lower($2))
          or ($3::text is not null and phone_e164 = $3)
       limit 1`,
      [input.userId ?? null, input.email?.trim() ?? null, normPhone]
    );
    if (!rows[0]) throw new AppError('User not found for external verification.', 404);
    const targetId = rows[0].id as string;

    const updated = await pool.query(
      `update public.profiles set
        external_verified = $2::boolean,
        verified_seller = $2::boolean,
        external_verified_at = case when $2::boolean then now() else null end,
        external_verification_ref = $3::text,
        updated_at = now()
       where id = $1::text returning *`,
      [targetId, input.verified, input.referenceId]
    );

    let actorId = input.actorId ?? null;
    if (!actorId) {
      const adm = await pool.query(
        "select id from public.profiles where role in ('SUPER_ADMIN', 'VERIFICATION_OFFICER') order by created_at asc limit 1"
      );
      actorId = (adm.rows[0]?.id as string | undefined) ?? null;
    }
    if (actorId) {
      await pool.query(
        `insert into public.moderation_audit_logs (
          id, actor_id, action, target_user_id, reason, metadata
        ) values ($1,$2,$3,$4,$5,$6)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actorId,
          input.verified ? 'external_verify' : 'external_revoke',
          targetId,
          `External verification ${input.verified ? 'granted' : 'revoked'} (ref: ${input.referenceId})`,
          JSON.stringify({ referenceId: input.referenceId }),
        ]
      );
    }

    await pool.query(
      `insert into public.alerts (id, user_id, type, title, body)
       values ($1,$2,'moderation',$3,$4)`,
      [
        `alt-${crypto.randomUUID().slice(0, 8)}`,
        targetId,
        input.verified ? 'External Verified Badge Awarded' : 'External Verification Revoked',
        input.verified
          ? `Your account passed independent partner verification (Ref: ${input.referenceId}).`
          : `Your external verification badge was revoked (Ref: ${input.referenceId}).`,
      ]
    );

    return mapProfile(updated.rows[0]);
  },

  async requestVerificationChallenge(
    userId: string | null,
    channel: 'phone' | 'email' | 'id',
    targetOverride?: string
  ) {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    await enforcePgRateLimit(pool, user.id, 'request_verification');

    let target = '';
    if (channel === 'phone') {
      const candidate = targetOverride ? normalizeNigerianPhone(targetOverride) : user.phoneE164;
      if (!candidate) {
        throw new AppError('Add a valid Nigerian +234 phone number before requesting verification.', 400);
      }
      await pool.query('update public.profiles set phone_e164 = $2 where id = $1', [
        user.id,
        candidate,
      ]);
      target = candidate;
    } else if (channel === 'email') {
      target = user.email;
    } else {
      target = targetOverride?.trim() || `NIN/CAC Check for ${user.fullName}`;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const id = `vch-${crypto.randomUUID().slice(0, 8)}`;
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

    await pool.query(
      `insert into public.verification_challenges (id, user_id, channel, target, code_hash, expires_at)
       values ($1,$2,$3,$4,$5,$6)`,
      [id, user.id, channel, target, hashCode(code), expiresAt]
    );

    const delivery = await deliverVerificationCode({
      channel,
      target,
      code,
      fullName: user.fullName,
    });

    return {
      challengeId: id,
      channel,
      target,
      deliveredExternally: delivery.deliveredExternally,
      provider: delivery.provider,
      devHintCode: delivery.devHintCode,
    };
  },

  async confirmVerificationChallenge(
    userId: string | null,
    challengeId: string,
    code: string
  ): Promise<Profile> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query(
      'select * from public.verification_challenges where id = $1 and user_id = $2',
      [challengeId, user.id]
    );
    const ch = rows[0];
    if (!ch) throw new AppError('Verification challenge not found.', 404);
    if (ch.verified_at) throw new AppError('This verification code was already used.', 400);
    if (new Date(ch.expires_at).getTime() < Date.now()) {
      throw new AppError('Verification code expired. Request a new code.', 400);
    }
    if (hashCode(code.trim()) !== ch.code_hash) {
      throw new AppError('Incorrect verification code.', 400);
    }

    await pool.query('update public.verification_challenges set verified_at = now() where id = $1', [
      ch.id,
    ]);
    const col =
      ch.channel === 'phone'
        ? 'phone_verified'
        : ch.channel === 'email'
          ? 'email_verified'
          : 'id_verified';
    const updated = await pool.query(
      `update public.profiles set ${col} = true, updated_at = now() where id = $1 returning *`,
      [user.id]
    );
    return mapProfile(updated.rows[0]);
  },

  async searchListings(params: SearchListingsParams): Promise<ListingWithSeller[]> {
    const pool = await ensurePostgresReady();
    const statuses = params.includeStatuses ?? ['active'];
    const { rows } = await pool.query(
      `select l.*, row_to_json(p.*) as seller_row
       from public.listings l
       join public.profiles p on p.id = l.seller_id
       where l.status = any($1::text[])
         and (p.is_suspended = false or l.seller_id = $2)`,
      [statuses, params.viewerId ?? '']
    );

    let savedSet = new Set<string>();
    if (params.viewerId) {
      const savedRes = await pool.query<{ listing_id: string }>(
        'select listing_id from public.saved_listings where user_id = $1',
        [params.viewerId]
      );
      savedSet = new Set(savedRes.rows.map((r) => r.listing_id));
    }

    const now = Date.now();
    const withinMs =
      params.postedWithin === '24h'
        ? 86_400_000
        : params.postedWithin === '7d'
          ? 7 * 86_400_000
          : params.postedWithin === '30d'
            ? 30 * 86_400_000
            : null;

    const metricsMap = await fetchSellerMetricsMapPg(
      pool,
      rows.map((r) => r.seller_id as string)
    );

    const filtered: ListingWithSeller[] = [];
    for (const row of rows) {
      const l = mapListing(row);
      if (params.sellerId && l.sellerId !== params.sellerId) continue;
      if (params.category && l.category !== params.category) continue;
      if (params.state && l.state !== params.state) continue;
      if (params.city && l.city !== params.city) continue;
      if (params.condition && l.condition !== params.condition) continue;
      if (params.minPrice !== null && params.minPrice !== undefined && l.priceNgn < params.minPrice)
        continue;
      if (params.maxPrice !== null && params.maxPrice !== undefined && l.priceNgn > params.maxPrice)
        continue;
      if (withinMs && now - new Date(l.renewedAt).getTime() > withinMs) continue;

      if (params.query?.trim()) {
        const q = params.query.trim().toLowerCase();
        const attrValues = Object.values(l.attributes).join(' ').toLowerCase();
        const hay = `${l.title} ${l.description} ${l.area} ${l.city} ${l.state} ${attrValues}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      if (!matchesAttributeFilters(l.attributes, params.attributes)) continue;

      filtered.push({
        ...l,
        seller: mapPublicSeller(row.seller_row, false, metricsMap.get(l.sellerId)),
        isSaved: savedSet.has(l.id),
      });
    }

    const sortMode = params.sort ?? 'newest';
    filtered.sort((a, b) => {
      if (sortMode === 'newest') {
        return new Date(b.renewedAt).getTime() - new Date(a.renewedAt).getTime();
      }
      if (sortMode === 'price_asc') return a.priceNgn - b.priceNgn;
      return b.priceNgn - a.priceNgn;
    });

    return sortMode === 'newest' ? applySponsoredSlotCap(filtered, 2) : filtered;
  },

  async getListingById(
    listingId: string,
    viewerId?: string | null,
    incrementView = false
  ): Promise<ListingWithSeller | null> {
    const pool = await ensurePostgresReady();
    const { rows } = await pool.query(
      `select l.*, row_to_json(p.*) as seller_row
       from public.listings l
       join public.profiles p on p.id = l.seller_id
       where l.id = $1`,
      [listingId]
    );
    const row = rows[0];
    if (!row) return null;
    const listing = mapListing(row);

    let viewerCanModerate = false;
    if (viewerId) {
      const vRes = await pool.query<{ role: string }>(
        'select role from public.profiles where id = $1::text',
        [viewerId]
      );
      viewerCanModerate = hasPermission(normalizeRole(vRes.rows[0]?.role), 'listings.moderate');
    }
    const isOwnerOrAdmin = Boolean(viewerId && (viewerId === listing.sellerId || viewerCanModerate));
    if (
      (listing.status === 'draft' ||
        listing.status === 'removed' ||
        listing.status === 'pending_review') &&
      !isOwnerOrAdmin
    ) {
      return null;
    }
    if (row.seller_row.is_suspended && !isOwnerOrAdmin) return null;

    if (incrementView && listing.status === 'active' && viewerId !== listing.sellerId) {
      await pool.query('update public.listings set views_count = views_count + 1 where id = $1', [
        listing.id,
      ]);
      listing.viewsCount += 1;
    }

    let isSaved = false;
    if (viewerId) {
      const sRes = await pool.query(
        'select 1 from public.saved_listings where user_id = $1 and listing_id = $2',
        [viewerId, listing.id]
      );
      isSaved = Boolean(sRes.rowCount && sRes.rowCount > 0);
    }

    const metricsMap = await fetchSellerMetricsMapPg(pool, [listing.sellerId]);

    return {
      ...listing,
      seller: mapPublicSeller(row.seller_row, false, metricsMap.get(listing.sellerId)),
      isSaved,
    };
  },

  async getRelatedListings(
    listing: Listing,
    viewerId?: string | null,
    limit = 4
  ): Promise<ListingWithSeller[]> {
    const all = await this.searchListings({ category: listing.category, viewerId });
    return all.filter((item) => item.id !== listing.id).slice(0, limit);
  },

  async createListing(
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
  ): Promise<Listing> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    await enforcePgRateLimit(pool, user.id, 'create_listing');

    const recentRes = await pool.query<{ title: string }>(
      `select title from public.listings
       where seller_id = $1 and city = $2 and status not in ('draft', 'removed')
         and created_at > now() - interval '24 hours'`,
      [user.id, input.city]
    );

    const canModerate = hasPermission(user.role, 'listings.moderate');
    const canPromote = hasPermission(user.role, 'promotions.manage');

    const { resolvedStatus, moderationNote } = evaluateListingPublishGuard({
      category: input.category,
      priceNgn: Math.round(input.priceNgn),
      title: input.title,
      sellerPhoneVerified: user.phoneVerified,
      sellerExternalVerified: user.externalVerified,
      sellerIsAdmin: canModerate,
      recentSameCityTitles: recentRes.rows.map((r) => r.title),
      requestedStatus: input.status,
    });

    // Only accounts with promotions.manage permission can activate sponsored placements without billing
    const allowPromoted = Boolean(input.isPromoted && canPromote);
    const id = `lst-${crypto.randomUUID().slice(0, 8)}`;
    const photos = input.photos.map((p, idx) => ({ ...p, order: idx }));
    const promotedUntil = allowPromoted
      ? new Date(Date.now() + 7 * 86_400_000).toISOString()
      : null;
    const minOffer =
      input.isNegotiable && input.minOfferNgn && input.minOfferNgn > 0
        ? Math.min(Math.round(input.minOfferNgn), Math.round(input.priceNgn))
        : null;

    const { rows } = await pool.query(
      `insert into public.listings (
        id, seller_id, title, description, category, condition, price_ngn, min_offer_ngn, is_negotiable,
        state, city, area, attributes, photos, status, moderation_note, is_promoted, promoted_until
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning *`,
      [
        id,
        user.id,
        input.title.trim(),
        input.description.trim(),
        input.category,
        input.condition,
        Math.round(input.priceNgn),
        minOffer,
        input.isNegotiable,
        input.state,
        input.city,
        input.area.trim(),
        JSON.stringify(input.attributes ?? {}),
        JSON.stringify(photos),
        resolvedStatus,
        moderationNote,
        allowPromoted,
        promotedUntil,
      ]
    );
    await pool.query('update public.profiles set last_active_at = now() where id = $1', [user.id]);

    const created = mapListing(rows[0]);
    if (created.status === 'active') {
      await triggerSavedSearchAlerts(pool, created);
    }
    return created;
  },

  async setListingPromotion(
    userId: string | null,
    listingId: string,
    input: { isPromoted: boolean; durationDays?: number; reason?: string }
  ): Promise<Listing> {
    const pool = await ensurePostgresReady();
    const actor = await requirePermissionUser(pool, userId, 'promotions.manage');
    const days = Math.min(Math.max(input.durationDays ?? 7, 1), 90);
    const now = new Date().toISOString();
    const promotedUntil = input.isPromoted
      ? new Date(Date.now() + days * 86_400_000).toISOString()
      : null;

    const res = await pool.query(
      `update public.listings
       set is_promoted = $1::boolean,
           promoted_until = $2::timestamptz,
           updated_at = $3::timestamptz
       where id = $4::text
       returning *`,
      [input.isPromoted, promotedUntil, now, listingId]
    );
    if (!res.rows[0]) throw new AppError('Listing not found.', 404);
    const updated = mapListing(res.rows[0]);

    await pool.query(
      `insert into public.moderation_audit_logs (
        id, actor_id, action, target_listing_id, target_user_id, reason, metadata, created_at
      ) values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::timestamptz)`,
      [
        `aud-${crypto.randomUUID().slice(0, 8)}`,
        actor.id,
        input.isPromoted ? 'promote_listing' : 'unpromote_listing',
        updated.id,
        updated.sellerId,
        input.reason?.trim() ||
          (input.isPromoted ? `Promoted for ${days} days` : 'Sponsored placement removed'),
        JSON.stringify({ actorRole: actor.role, durationDays: days }),
        now,
      ]
    );

    return updated;
  },

  async updateListing(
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
  ): Promise<Listing> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows: found } = await pool.query('select * from public.listings where id = $1::text', [
      listingId,
    ]);
    if (!found[0]) throw new AppError('Listing not found.', 404);
    const current = mapListing(found[0]);

    const canModerate = hasPermission(user.role, 'listings.moderate');
    const canPromote = hasPermission(user.role, 'promotions.manage');

    if (current.sellerId !== user.id && !canModerate) {
      throw new AppError('You can only edit your own listings.', 403);
    }
    if (current.status === 'removed' && !canModerate) {
      throw new AppError('Removed listings cannot be republished without moderator review.', 403);
    }
    if (updates.status === 'removed' && !canModerate) {
      throw new AppError('Only moderators can mark a listing as removed.', 403);
    }

    const wantsPromotedChange =
      updates.isPromoted !== undefined && updates.isPromoted !== current.isPromoted;
    const wantsPromotedUntilChange =
      updates.promotedUntil !== undefined &&
      !sameOptionalTimestamp(updates.promotedUntil, current.promotedUntil);

    if ((wantsPromotedChange || wantsPromotedUntilChange) && !canPromote) {
      throw new AppError('Sponsored placements require promotion management permission.', 403);
    }

    const nextPrice =
      updates.priceNgn !== undefined ? Math.round(updates.priceNgn) : current.priceNgn;
    let nextPrevPrice = current.previousPriceNgn;
    if (updates.priceNgn !== undefined && nextPrice < current.priceNgn && current.status === 'active') {
      nextPrevPrice = current.priceNgn;
    }

    const nextNegotiable = updates.isNegotiable ?? current.isNegotiable;
    const nextMinOffer =
      updates.minOfferNgn !== undefined
        ? nextNegotiable && updates.minOfferNgn && updates.minOfferNgn > 0
          ? Math.min(Math.round(updates.minOfferNgn), nextPrice)
          : null
        : current.minOfferNgn;

    let nextStatus = updates.status ?? current.status;
    let nextModNote = current.moderationNote ?? null;
    if (
      nextStatus === 'active' &&
      (current.status !== 'active' || updates.priceNgn !== undefined || updates.category !== undefined)
    ) {
      const evaluated = evaluateListingPublishGuard({
        category: updates.category ?? current.category,
        priceNgn: nextPrice,
        title: updates.title ?? current.title,
        sellerPhoneVerified: user.phoneVerified,
        sellerExternalVerified: user.externalVerified,
        sellerIsAdmin: canModerate,
        recentSameCityTitles: [],
        requestedStatus: 'active',
      });
      nextStatus = evaluated.resolvedStatus;
      nextModNote = evaluated.moderationNote;
    }

    const becameActive = current.status !== 'active' && nextStatus === 'active';
    const nextRenewedAt =
      updates.renew || becameActive ? new Date().toISOString() : current.renewedAt;
    const nextPromoted =
      wantsPromotedChange || wantsPromotedUntilChange
        ? (updates.isPromoted ?? current.isPromoted)
        : current.isPromoted;
    const nextPromotedUntil =
      wantsPromotedChange || wantsPromotedUntilChange
        ? updates.promotedUntil !== undefined
          ? updates.promotedUntil
          : nextPromoted
            ? new Date(Date.now() + 7 * 86_400_000).toISOString()
            : null
        : current.promotedUntil;

    const { rows } = await pool.query(
      `update public.listings set
        title = $2,
        description = $3,
        category = $4,
        condition = $5,
        price_ngn = $6,
        previous_price_ngn = $7,
        min_offer_ngn = $8,
        is_negotiable = $9,
        state = $10,
        city = $11,
        area = $12,
        attributes = $13,
        photos = $14,
        status = $15,
        moderation_note = $16,
        is_promoted = $17,
        promoted_until = $18,
        renewed_at = $19,
        updated_at = now()
       where id = $1 returning *`,
      [
        current.id,
        updates.title !== undefined ? updates.title.trim() : current.title,
        updates.description !== undefined ? updates.description.trim() : current.description,
        updates.category ?? current.category,
        updates.condition ?? current.condition,
        nextPrice,
        nextPrevPrice,
        nextMinOffer,
        nextNegotiable,
        updates.state ?? current.state,
        updates.city ?? current.city,
        updates.area !== undefined ? updates.area.trim() : current.area,
        JSON.stringify(updates.attributes ?? current.attributes),
        JSON.stringify(
          updates.photos
            ? updates.photos.map((p, idx) => ({ ...p, order: idx }))
            : current.photos
        ),
        nextStatus,
        nextModNote,
        nextPromoted,
        nextPromotedUntil,
        nextRenewedAt,
      ]
    );

    const updated = mapListing(rows[0]);
    if (updated.status === 'pending_review') {
      await syncPostgresBoostsOnTargetChange(
        pool,
        'LISTING',
        updated.id,
        'PAUSE_REVIEW',
        'Paused while edited post awaits moderator review.'
      );
      updated.isPromoted = false;
    } else if (updated.status === 'sold' || updated.status === 'removed') {
      await syncPostgresBoostsOnTargetChange(
        pool,
        'LISTING',
        updated.id,
        'STOP_TERMINAL',
        `Stopped because listing was marked ${updated.status}.`
      );
      updated.isPromoted = false;
      updated.promotedUntil = null;
    } else if (current.status === 'pending_review' && updated.status === 'active') {
      await syncPostgresBoostsOnTargetChange(pool, 'LISTING', updated.id, 'RESUME_ACTIVE');
    }

    if (updates.priceNgn !== undefined && nextPrice < current.priceNgn && current.status === 'active') {
      await triggerPriceDropAlerts(pool, updated, current.priceNgn, nextPrice);
    }
    if (becameActive) {
      await triggerSavedSearchAlerts(pool, updated);
    }
    return updated;
  },

  async deleteDraftListing(userId: string | null, listingId: string): Promise<void> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select seller_id, status from public.listings where id = $1', [
      listingId,
    ]);
    if (!rows[0]) throw new AppError('Listing not found.', 404);
    if (rows[0].seller_id !== user.id) {
      throw new AppError('You can only delete your own listings.', 403);
    }
    if (rows[0].status !== 'draft') {
      throw new AppError('Only draft listings can be deleted permanently.', 400);
    }
    await pool.query('delete from public.listings where id = $1', [listingId]);
  },

  async toggleSavedListing(
    userId: string | null,
    listingId: string
  ): Promise<{ saved: boolean; savesCount: number }> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select saves_count from public.listings where id = $1', [
      listingId,
    ]);
    if (!rows[0]) throw new AppError('Listing not found.', 404);

    const existing = await pool.query(
      'select 1 from public.saved_listings where user_id = $1 and listing_id = $2',
      [user.id, listingId]
    );
    let saved = false;
    let savesCount = Number(rows[0].saves_count);
    if (existing.rowCount && existing.rowCount > 0) {
      await pool.query(
        'delete from public.saved_listings where user_id = $1 and listing_id = $2',
        [user.id, listingId]
      );
      savesCount = Math.max(0, savesCount - 1);
      saved = false;
    } else {
      await pool.query(
        'insert into public.saved_listings (user_id, listing_id) values ($1, $2)',
        [user.id, listingId]
      );
      savesCount += 1;
      saved = true;
    }
    await pool.query('update public.listings set saves_count = $2 where id = $1', [
      listingId,
      savesCount,
    ]);
    return { saved, savesCount };
  },

  async getSavedListings(userId: string | null): Promise<ListingWithSeller[]> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query(
      `select l.*, row_to_json(p.*) as seller_row
       from public.saved_listings s
       join public.listings l on l.id = s.listing_id
       join public.profiles p on p.id = l.seller_id
       where s.user_id = $1 and l.status <> 'removed'
       order by s.created_at desc`,
      [user.id]
    );
    return rows.map((r) => ({
      ...mapListing(r),
      seller: mapPublicSeller(r.seller_row),
      isSaved: true,
    }));
  },

  async getSavedSearchesAndAlerts(userId: string | null): Promise<{
    savedSearches: SavedSearch[];
    alerts: MarketAlert[];
  }> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const [ssRes, altRes] = await Promise.all([
      pool.query('select * from public.saved_searches where user_id = $1 order by created_at desc', [
        user.id,
      ]),
      pool.query('select * from public.alerts where user_id = $1 order by created_at desc', [
        user.id,
      ]),
    ]);
    return {
      savedSearches: ssRes.rows.map(mapSavedSearch),
      alerts: altRes.rows.map((a) => ({
        id: a.id,
        userId: a.user_id,
        type: a.type,
        title: a.title,
        body: a.body,
        listingId: a.listing_id,
        savedSearchId: a.saved_search_id,
        isRead: Boolean(a.is_read),
        createdAt: new Date(a.created_at).toISOString(),
      })),
    };
  },

  async createSavedSearch(
    userId: string | null,
    input: Omit<SavedSearch, 'id' | 'userId' | 'createdAt'>
  ): Promise<SavedSearch> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const id = `ss-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.saved_searches (
        id, user_id, name, query, category, state, city, min_price, max_price, condition,
        attributes, notify_in_app
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`,
      [
        id,
        user.id,
        input.name.trim(),
        input.query.trim(),
        input.category,
        input.state,
        input.city,
        input.minPrice,
        input.maxPrice,
        input.condition,
        JSON.stringify(input.attributes ?? {}),
        input.notifyInApp,
      ]
    );
    return mapSavedSearch(rows[0]);
  },

  async deleteSavedSearch(userId: string | null, savedSearchId: string): Promise<void> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select user_id from public.saved_searches where id = $1', [
      savedSearchId,
    ]);
    if (!rows[0]) throw new AppError('Saved search not found.', 404);
    if (rows[0].user_id !== user.id) {
      throw new AppError('You can only delete your own saved searches.', 403);
    }
    await pool.query('delete from public.saved_searches where id = $1', [savedSearchId]);
  },

  async markAlertRead(userId: string | null, alertId: string): Promise<void> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    if (alertId === 'all') {
      await pool.query('update public.alerts set is_read = true where user_id = $1', [user.id]);
      return;
    }
    const { rows } = await pool.query('select user_id from public.alerts where id = $1', [
      alertId,
    ]);
    if (!rows[0]) throw new AppError('Alert not found.', 404);
    if (rows[0].user_id !== user.id) throw new AppError('Forbidden.', 403);
    await pool.query('update public.alerts set is_read = true where id = $1', [alertId]);
  },

  async listUserConversations(userId: string | null): Promise<ConversationDetail[]> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query<{ id: string }>(
      `select id from public.conversations
       where buyer_id = $1 or seller_id = $1
       order by last_message_at desc`,
      [user.id]
    );
    const details = await Promise.all(
      rows.map((r) => buildConversationDetailPg(pool, r.id, user.id))
    );
    return details.filter((d): d is ConversationDetail => d !== null);
  },

  async getConversationDetail(
    userId: string | null,
    conversationId: string
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const detail = await buildConversationDetailPg(pool, conversationId, user.id);
    if (!detail) throw new AppError('Conversation not found.', 404);
    return detail;
  },

  async startOrGetConversation(
    userId: string | null,
    input: {
      listingId: string;
      initialMessage?: string;
      offerAmountNgn?: number;
      offerNote?: string;
    }
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const buyer = await requireActiveUser(pool, userId);
    const lRes = await pool.query('select * from public.listings where id = $1', [input.listingId]);
    const listingRow = lRes.rows[0];
    if (
      !listingRow ||
      listingRow.status === 'draft' ||
      listingRow.status === 'removed' ||
      listingRow.status === 'pending_review'
    ) {
      throw new AppError('Listing is not available.', 404);
    }
    if (listingRow.seller_id === buyer.id) {
      throw new AppError('You cannot start a buyer enquiry on your own listing.', 400);
    }
    if (input.offerAmountNgn && input.offerAmountNgn > 0) {
      if (!listingRow.is_negotiable) {
        throw new AppError('Seller marked this listing as firm price (non-negotiable).', 400);
      }
      if (listingRow.min_offer_ngn && input.offerAmountNgn < Number(listingRow.min_offer_ngn)) {
        throw new AppError(
          `Offer is below the seller's minimum acceptable price (${formatNaira(
            Number(listingRow.min_offer_ngn)
          )}).`,
          400
        );
      }
    }
    const sRes = await pool.query('select is_suspended from public.profiles where id = $1', [
      listingRow.seller_id,
    ]);
    if (!sRes.rows[0] || sRes.rows[0].is_suspended) {
      throw new AppError('Seller is unavailable.', 400);
    }

    const blk = await pool.query(
      `select 1 from public.blocks
       where (blocker_id = $1 and blocked_id = $2) or (blocker_id = $2 and blocked_id = $1)`,
      [buyer.id, listingRow.seller_id]
    );
    if (blk.rowCount && blk.rowCount > 0) {
      throw new AppError('Messaging is unavailable because one account has blocked the other.', 403);
    }

    const existingConv = await pool.query(
      'select id from public.conversations where listing_id = $1 and buyer_id = $2',
      [listingRow.id, buyer.id]
    );

    let convId = existingConv.rows[0]?.id as string | undefined;
    if (!convId) {
      convId = `conv-${crypto.randomUUID().slice(0, 8)}`;
      await pool.query(
        `insert into public.conversations (id, listing_id, buyer_id, seller_id)
         values ($1,$2,$3,$4)`,
        [convId, listingRow.id, buyer.id, listingRow.seller_id]
      );
      await pool.query(
        'update public.listings set enquiries_count = enquiries_count + 1 where id = $1',
        [listingRow.id]
      );
    }

    if (input.initialMessage?.trim()) {
      await enforcePgRateLimit(pool, buyer.id, 'send_message');
      await pool.query(
        `insert into public.messages (id, conversation_id, sender_id, kind, body)
         values ($1,$2,$3,'text',$4)`,
        [`msg-${crypto.randomUUID().slice(0, 8)}`, convId, buyer.id, input.initialMessage.trim()]
      );
      await pool.query('update public.conversations set last_message_at = now() where id = $1', [
        convId,
      ]);
    }

    if (input.offerAmountNgn && input.offerAmountNgn > 0) {
      await enforcePgRateLimit(pool, buyer.id, 'create_offer');
      await this.appendOfferPg(
        pool,
        convId,
        listingRow.id,
        buyer.id,
        listingRow.seller_id,
        buyer.id,
        input.offerAmountNgn,
        input.offerNote
      );
    }

    return (await buildConversationDetailPg(pool, convId, buyer.id))!;
  },

  async appendOfferPg(
    pool: Pool,
    conversationId: string,
    listingId: string,
    buyerId: string,
    sellerId: string,
    actorId: string,
    amountNgn: number,
    note?: string,
    parentOfferId?: string | null
  ): Promise<void> {
    const proposedBy: 'buyer' | 'seller' = actorId === buyerId ? 'buyer' : 'seller';

    const pendingRes = await pool.query<{ id: string }>(
      `select id from public.offers where conversation_id = $1 and status = 'pending'`,
      [conversationId]
    );
    for (const row of pendingRes.rows) {
      const nextStatus = parentOfferId === row.id ? 'countered' : 'declined';
      await pool.query(
        'update public.offers set status = $2, updated_at = now() where id = $1',
        [row.id, nextStatus]
      );
    }

    const offerId = `off-${crypto.randomUUID().slice(0, 8)}`;
    const rounded = Math.round(amountNgn);
    const trimmedNote = note?.trim() || null;
    const expiresAt = new Date(Date.now() + 48 * 3600_000).toISOString();

    await pool.query(
      `insert into public.offers (
        id, conversation_id, listing_id, buyer_id, seller_id, amount_ngn, proposed_by, note, status, parent_offer_id, expires_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10)`,
      [
        offerId,
        conversationId,
        listingId,
        buyerId,
        sellerId,
        rounded,
        proposedBy,
        trimmedNote,
        parentOfferId ?? null,
        expiresAt,
      ]
    );

    const body =
      proposedBy === 'buyer'
        ? `Sent an offer of ${formatNaira(rounded)}${trimmedNote ? ` — "${trimmedNote}"` : ''}`
        : `Sent a counter-offer of ${formatNaira(rounded)}${trimmedNote ? ` — "${trimmedNote}"` : ''}`;

    await pool.query(
      `insert into public.messages (id, conversation_id, sender_id, kind, body, offer_id)
       values ($1,$2,$3,'offer',$4,$5)`,
      [`msg-${crypto.randomUUID().slice(0, 8)}`, conversationId, actorId, body, offerId]
    );
    await pool.query('update public.conversations set last_message_at = now() where id = $1', [
      conversationId,
    ]);
  },

  async sendMessage(
    userId: string | null,
    conversationId: string,
    body: string,
    kind: 'text' | 'collection_details' = 'text'
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const sender = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.conversations where id = $1', [
      conversationId,
    ]);
    const conv = rows[0];
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.buyer_id !== sender.id && conv.seller_id !== sender.id) {
      throw new AppError('You are not a participant in this conversation.', 403);
    }

    const otherId = conv.buyer_id === sender.id ? conv.seller_id : conv.buyer_id;
    const blk = await pool.query(
      `select 1 from public.blocks
       where (blocker_id = $1 and blocked_id = $2) or (blocker_id = $2 and blocked_id = $1)`,
      [sender.id, otherId]
    );
    if (blk.rowCount && blk.rowCount > 0) {
      throw new AppError('You cannot send messages in a blocked conversation.', 403);
    }

    await enforcePgRateLimit(pool, sender.id, 'send_message');
    const trimmed = body.trim();
    if (!trimmed) throw new AppError('Message cannot be empty.', 400);

    if (kind === 'collection_details') {
      if (conv.seller_id !== sender.id) {
        throw new AppError('Only the seller can share private collection details.', 403);
      }
      await pool.query('update public.conversations set collection_note = $2 where id = $1', [
        conv.id,
        trimmed,
      ]);
    }

    await pool.query(
      `insert into public.messages (id, conversation_id, sender_id, kind, body)
       values ($1,$2,$3,$4,$5)`,
      [`msg-${crypto.randomUUID().slice(0, 8)}`, conv.id, sender.id, kind, trimmed]
    );
    await pool.query('update public.conversations set last_message_at = now() where id = $1', [
      conv.id,
    ]);
    await pool.query('update public.profiles set last_active_at = now() where id = $1', [
      sender.id,
    ]);
    return (await buildConversationDetailPg(pool, conv.id, sender.id))!;
  },

  async toggleShareSellerPhone(
    userId: string | null,
    conversationId: string,
    share: boolean
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.conversations where id = $1', [
      conversationId,
    ]);
    const conv = rows[0];
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.seller_id !== user.id) {
      throw new AppError('Only the seller can choose to share their phone number.', 403);
    }

    await pool.query(
      'update public.conversations set share_seller_phone = $2, last_message_at = now() where id = $1',
      [conv.id, share]
    );
    await pool.query(
      `insert into public.messages (id, conversation_id, sender_id, kind, body)
       values ($1,$2,$3,'system',$4)`,
      [
        `msg-${crypto.randomUUID().slice(0, 8)}`,
        conv.id,
        user.id,
        share
          ? 'Seller shared their +234 contact number for collection coordination.'
          : 'Seller hid their +234 contact number.',
      ]
    );
    return (await buildConversationDetailPg(pool, conv.id, user.id))!;
  },

  async createOffer(
    userId: string | null,
    conversationId: string,
    amountNgn: number,
    note?: string
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const actor = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.conversations where id = $1', [
      conversationId,
    ]);
    const conv = rows[0];
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.buyer_id !== actor.id && conv.seller_id !== actor.id) {
      throw new AppError('You are not a participant in this conversation.', 403);
    }
    if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
      throw new AppError('Offer amount must be greater than ₦0.', 400);
    }
    const lRes = await pool.query(
      'select is_negotiable, min_offer_ngn from public.listings where id = $1',
      [conv.listing_id]
    );
    const lRow = lRes.rows[0];
    if (lRow && !lRow.is_negotiable) {
      throw new AppError('Seller marked this listing as firm price (non-negotiable).', 400);
    }
    if (lRow?.min_offer_ngn && actor.id === conv.buyer_id && amountNgn < Number(lRow.min_offer_ngn)) {
      throw new AppError(
        `Offer is below the seller's minimum acceptable price (${formatNaira(
          Number(lRow.min_offer_ngn)
        )}).`,
        400
      );
    }

    const otherId = conv.buyer_id === actor.id ? conv.seller_id : conv.buyer_id;
    const blk = await pool.query(
      `select 1 from public.blocks
       where (blocker_id = $1 and blocked_id = $2) or (blocker_id = $2 and blocked_id = $1)`,
      [actor.id, otherId]
    );
    if (blk.rowCount && blk.rowCount > 0) {
      throw new AppError('Cannot send offers in a blocked conversation.', 403);
    }

    await enforcePgRateLimit(pool, actor.id, 'create_offer');
    await this.appendOfferPg(
      pool,
      conv.id,
      conv.listing_id,
      conv.buyer_id,
      conv.seller_id,
      actor.id,
      amountNgn,
      note
    );
    return (await buildConversationDetailPg(pool, conv.id, actor.id))!;
  },

  async respondToOffer(
    userId: string | null,
    offerId: string,
    action: 'accept' | 'decline' | 'counter' | 'withdraw',
    counterAmountNgn?: number,
    note?: string
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const actor = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.offers where id = $1', [offerId]);
    const offer = rows[0];
    if (!offer) throw new AppError('Offer not found.', 404);
    if (offer.buyer_id !== actor.id && offer.seller_id !== actor.id) {
      throw new AppError('You do not have permission to act on this offer.', 403);
    }
    if (offer.status !== 'pending') {
      throw new AppError('Only pending offers can be updated.', 400);
    }
    if (offer.expires_at && new Date(offer.expires_at).getTime() < Date.now()) {
      await pool.query(`update public.offers set status = 'expired', updated_at = now() where id = $1`, [
        offer.id,
      ]);
      throw new AppError('This offer has expired after 48 hours. Send a fresh offer.', 400);
    }

    const actorSide: 'buyer' | 'seller' = actor.id === offer.buyer_id ? 'buyer' : 'seller';
    const amountNum = Number(offer.amount_ngn);

    if (action === 'withdraw') {
      if (offer.proposed_by !== actorSide) {
        throw new AppError('You can only withdraw your own offer.', 403);
      }
      await pool.query(
        `update public.offers set status = 'withdrawn', updated_at = now() where id = $1`,
        [offer.id]
      );
      await pool.query(
        `insert into public.messages (id, conversation_id, sender_id, kind, body, offer_id)
         values ($1,$2,$3,'system',$4,$5)`,
        [
          `msg-${crypto.randomUUID().slice(0, 8)}`,
          offer.conversation_id,
          actor.id,
          `Withdrew offer of ${formatNaira(amountNum)}.`,
          offer.id,
        ]
      );
      await pool.query('update public.conversations set last_message_at = now() where id = $1', [
        offer.conversation_id,
      ]);
    } else {
      if (offer.proposed_by === actorSide) {
        throw new AppError('Wait for the other party to respond to your offer.', 400);
      }
      if (action === 'accept') {
        await pool.query(
          `update public.offers set status = 'accepted', updated_at = now() where id = $1`,
          [offer.id]
        );
        await pool.query(
          `insert into public.messages (id, conversation_id, sender_id, kind, body, offer_id)
           values ($1,$2,$3,'offer',$4,$5)`,
          [
            `msg-${crypto.randomUUID().slice(0, 8)}`,
            offer.conversation_id,
            actor.id,
            `Accepted offer of ${formatNaira(amountNum)}. Agreement recorded — no payment is collected on Marketly.`,
            offer.id,
          ]
        );
        await pool.query('update public.conversations set last_message_at = now() where id = $1', [
          offer.conversation_id,
        ]);
      } else if (action === 'decline') {
        await pool.query(
          `update public.offers set status = 'declined', updated_at = now() where id = $1`,
          [offer.id]
        );
        await pool.query(
          `insert into public.messages (id, conversation_id, sender_id, kind, body, offer_id)
           values ($1,$2,$3,'offer',$4,$5)`,
          [
            `msg-${crypto.randomUUID().slice(0, 8)}`,
            offer.conversation_id,
            actor.id,
            `Declined offer of ${formatNaira(amountNum)}.`,
            offer.id,
          ]
        );
        await pool.query('update public.conversations set last_message_at = now() where id = $1', [
          offer.conversation_id,
        ]);
      } else if (action === 'counter') {
        if (!counterAmountNgn || counterAmountNgn <= 0) {
          throw new AppError('Provide a valid counter-offer amount in ₦.', 400);
        }
        await enforcePgRateLimit(pool, actor.id, 'create_offer');
        await this.appendOfferPg(
          pool,
          offer.conversation_id,
          offer.listing_id,
          offer.buyer_id,
          offer.seller_id,
          actor.id,
          counterAmountNgn,
          note,
          offer.id
        );
      }
    }

    return (await buildConversationDetailPg(pool, offer.conversation_id, actor.id))!;
  },

  async toggleBlockUser(
    userId: string | null,
    targetUserId: string,
    block: boolean
  ): Promise<void> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    if (user.id === targetUserId) throw new AppError('You cannot block yourself.', 400);

    if (block) {
      await pool.query(
        'insert into public.blocks (blocker_id, blocked_id) values ($1, $2) on conflict do nothing',
        [user.id, targetUserId]
      );
    } else {
      await pool.query('delete from public.blocks where blocker_id = $1 and blocked_id = $2', [
        user.id,
        targetUserId,
      ]);
    }
  },

  async submitReport(
    userId: string | null,
    input: {
      targetType: 'listing' | 'account' | 'conversation';
      targetListingId?: string | null;
      targetUserId?: string | null;
      conversationId?: string | null;
      reason: string;
      details?: string;
    }
  ): Promise<ModerationReport> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    await enforcePgRateLimit(pool, user.id, 'create_report');

    const id = `rep-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.reports (
        id, reporter_id, target_type, target_listing_id, target_user_id, conversation_id, reason, details
      ) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [
        id,
        user.id,
        input.targetType,
        input.targetListingId ?? null,
        input.targetUserId ?? null,
        input.conversationId ?? null,
        input.reason.trim(),
        input.details?.trim() || null,
      ]
    );
    const r = rows[0];
    return {
      id: r.id,
      reporterId: r.reporter_id,
      targetType: r.target_type,
      targetListingId: r.target_listing_id,
      targetUserId: r.target_user_id,
      conversationId: r.conversation_id,
      reason: r.reason,
      details: r.details,
      status: r.status,
      reviewedBy: r.reviewed_by,
      resolutionNote: r.resolution_note,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  },

  async getAdminModerationState(userId: string | null) {
    const pool = await ensurePostgresReady();
    const actor = await requirePermissionUser(pool, userId, 'users.view');
    const permissions = getPermissionsForRole(actor.role);
    const canViewAudit = hasPermission(actor.role, 'audit.view');
    const canReviewVerifications = hasPermission(actor.role, 'verification.review');

    const [repRes, pendRes, aplRes, audRes, statsRes, usersRes] = await Promise.all([
      pool.query(
        `select r.*,
                rep.full_name as reporter_name,
                l.title as target_listing_title,
                tu.full_name as target_user_name,
                coalesce(tu.is_suspended, false) as target_user_suspended
         from public.reports r
         left join public.profiles rep on rep.id = r.reporter_id
         left join public.listings l on l.id = r.target_listing_id
         left join public.profiles tu on tu.id = r.target_user_id
         order by r.created_at desc`
      ),
      pool.query(
        `select l.*, p.full_name as seller_name
         from public.listings l
         join public.profiles p on p.id = l.seller_id
         where l.status = 'pending_review'
         order by l.created_at desc`
      ),
      pool.query(
        `select a.*, p.full_name as user_name
         from public.moderation_appeals a
         join public.profiles p on p.id = a.user_id
         order by a.created_at desc`
      ),
      canViewAudit
        ? pool.query(
            `select a.*, act.full_name as actor_name
             from public.moderation_audit_logs a
             left join public.profiles act on act.id = a.actor_id
             order by a.created_at desc`
          )
        : Promise.resolve({ rows: [] as DbRow[] }),
      pool.query(`
        select
          (select count(*)::int from public.reports where status = 'open') as open_reports,
          (select count(*)::int from public.listings where status = 'pending_review') as pending_reviews,
          (select count(*)::int from public.moderation_appeals where status = 'open') as open_appeals,
          (select count(*)::int from public.listings) as total_listings,
          (select count(*)::int from public.listings where status = 'removed') as removed_listings,
          (select count(*)::int from public.profiles where is_suspended = true) as suspended_accounts
      `),
      pool.query('select * from public.profiles order by created_at desc'),
    ]);

    const users = usersRes.rows.map(mapAdminUserSummary);
    const verificationQueue = canReviewVerifications
      ? users.filter((u) => !u.externalVerified || !u.idVerified || u.phoneVerified)
      : [];

    return {
      actorRole: actor.role,
      permissions,
      users,
      verificationQueue,
      reports: repRes.rows.map((r) => ({
        id: r.id,
        reporterId: r.reporter_id,
        targetType: r.target_type,
        targetListingId: r.target_listing_id,
        targetUserId: r.target_user_id,
        conversationId: r.conversation_id,
        reason: r.reason,
        details: r.details,
        status: r.status,
        reviewedBy: r.reviewed_by,
        resolutionNote: r.resolution_note,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
        reporterName: r.reporter_name ?? 'Unknown',
        targetListingTitle: r.target_listing_title ?? null,
        targetUserName: r.target_user_name ?? null,
        targetUserSuspended: Boolean(r.target_user_suspended),
      })),
      pendingListings: pendRes.rows.map((l) => ({
        ...mapListing(l),
        sellerName: l.seller_name ?? 'Unknown',
      })),
      appeals: aplRes.rows.map((a) => ({
        id: a.id,
        userId: a.user_id,
        userName: a.user_name ?? 'Unknown',
        listingId: a.listing_id,
        reason: a.reason,
        message: a.message,
        status: a.status,
        adminNote: a.admin_note,
        createdAt: new Date(a.created_at).toISOString(),
        updatedAt: new Date(a.updated_at).toISOString(),
      })) as ModerationAppeal[],
      auditLogs: audRes.rows.map((log) => ({
        id: log.id,
        actorId: log.actor_id,
        action: log.action,
        targetListingId: log.target_listing_id,
        targetUserId: log.target_user_id,
        reportId: log.report_id,
        reason: log.reason,
        metadata: log.metadata ?? {},
        createdAt: new Date(log.created_at).toISOString(),
        actorName: log.actor_name ?? 'Staff',
      })) as Array<ModerationAuditLog & { actorName: string }>,
      stats: {
        openReports: Number(statsRes.rows[0]?.open_reports ?? 0),
        pendingReviews: Number(statsRes.rows[0]?.pending_reviews ?? 0),
        openAppeals: Number(statsRes.rows[0]?.open_appeals ?? 0),
        totalListings: Number(statsRes.rows[0]?.total_listings ?? 0),
        removedListings: Number(statsRes.rows[0]?.removed_listings ?? 0),
        suspendedAccounts: Number(statsRes.rows[0]?.suspended_accounts ?? 0),
      },
    };
  },

  async performAdminAction(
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
  ): Promise<void> {
    const pool = await ensurePostgresReady();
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
    const admin = await requirePermissionUser(pool, userId, actionPermissionMap[input.action]);

    if (
      (input.action === 'remove_listing' ||
        input.action === 'restore_listing' ||
        input.action === 'approve_listing') &&
      input.targetListingId
    ) {
      const nextStatus = input.action === 'remove_listing' ? 'removed' : 'active';
      const res = await pool.query(
        `update public.listings
         set status = $2::text,
             moderation_note = case when $3::boolean then null else moderation_note end,
             renewed_at = case when $4::text = 'active' then now() else renewed_at end,
             updated_at = now()
         where id = $1::text returning *`,
        [input.targetListingId, nextStatus, input.action === 'approve_listing', nextStatus]
      );
      if (res.rowCount === 0) throw new AppError('Target listing not found.', 404);
      if (nextStatus === 'removed') {
        await syncPostgresBoostsOnTargetChange(pool, 'LISTING', input.targetListingId, 'STOP_TERMINAL', input.reason);
      } else if (nextStatus === 'active') {
        await syncPostgresBoostsOnTargetChange(pool, 'LISTING', input.targetListingId, 'RESUME_ACTIVE');
        await triggerSavedSearchAlerts(pool, mapListing(res.rows[0]));
      }
    }

    if (
      (input.action === 'external_verify' || input.action === 'external_revoke') &&
      input.targetUserId
    ) {
      if (input.targetUserId === admin.id) {
        throw new AppError('Administrators cannot modify their own verification badges.', 403);
      }
      const uRes = await pool.query<{ id: string; role: string }>(
        'select id, role from public.profiles where id = $1::text limit 1',
        [input.targetUserId]
      );
      if (!uRes.rows[0]) throw new AppError('Target user not found.', 404);
      if (!canActOnTargetRole(admin.role, normalizeRole(uRes.rows[0].role))) {
        throw new AppError('Cannot act on an account with equal or higher privilege.', 403);
      }
      await this.setExternalVerificationStatus({
        userId: input.targetUserId,
        verified: input.action === 'external_verify',
        referenceId: `ADMIN-${admin.id}-${Date.now()}`,
        actorId: admin.id,
      });
      return;
    }

    if (input.action === 'review_verification' && input.targetUserId) {
      const uRes = await pool.query(
        'select id, phone_verified, email_verified, id_verified, external_verified from public.profiles where id = $1::text limit 1',
        [input.targetUserId]
      );
      const tu = uRes.rows[0];
      if (!tu) throw new AppError('Target user not found.', 404);
      await pool.query(
        `insert into public.moderation_audit_logs (
          id, actor_id, action, target_user_id, reason, metadata
        ) values ($1::text, $2::text, 'verification_reviewed', $3::text, $4::text, $5::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          admin.id,
          tu.id,
          input.reason.trim(),
          JSON.stringify({
            phoneVerified: Boolean(tu.phone_verified),
            emailVerified: Boolean(tu.email_verified),
            idVerified: Boolean(tu.id_verified),
            externalVerified: Boolean(tu.external_verified),
          }),
        ]
      );
      return;
    }

    if (input.action === 'resolve_appeal' && input.appealId) {
      const aRes = await pool.query('select * from public.moderation_appeals where id = $1::text', [
        input.appealId,
      ]);
      const appeal = aRes.rows[0];
      if (!appeal) throw new AppError('Appeal not found.', 404);
      const decision = input.appealDecision ?? 'approved';
      await pool.query(
        'update public.moderation_appeals set status = $2::text, admin_note = $3::text, updated_at = now() where id = $1::text',
        [appeal.id, decision, input.reason]
      );
      if (decision === 'approved') {
        const uRes = await pool.query<{ id: string; role: string; is_suspended: boolean }>(
          'select id, role, is_suspended from public.profiles where id = $1::text limit 1',
          [appeal.user_id]
        );
        const tu = uRes.rows[0];
        if (tu && tu.is_suspended) {
          if (tu.id === admin.id) {
            throw new AppError('Administrators cannot unsuspend their own account.', 403);
          }
          if (!canActOnTargetRole(admin.role, normalizeRole(tu.role))) {
            throw new AppError('Cannot act on an account with equal or higher privilege.', 403);
          }
          await pool.query(
            'update public.profiles set is_suspended = false, suspension_reason = null, updated_at = now() where id = $1::text',
            [appeal.user_id]
          );
        }
        if (appeal.listing_id) {
          await pool.query(
            `update public.listings set status = 'active', moderation_note = null, updated_at = now() where id = $1::text`,
            [appeal.listing_id]
          );
        }
      }
    }

    if ((input.action === 'promote_listing' || input.action === 'unpromote_listing') && input.targetListingId) {
      const promoted = input.action === 'promote_listing';
      const until = promoted ? new Date(Date.now() + 7 * 86_400_000).toISOString() : null;
      const res = await pool.query(
        'update public.listings set is_promoted = $2::boolean, promoted_until = $3::timestamptz, updated_at = now() where id = $1::text',
        [input.targetListingId, promoted, until]
      );
      if (res.rowCount === 0) throw new AppError('Target listing not found.', 404);
    }

    if ((input.action === 'suspend_account' || input.action === 'unsuspend_account') && input.targetUserId) {
      if (input.targetUserId === admin.id) {
        throw new AppError('Administrators cannot suspend or unsuspend themselves.', 403);
      }
      const uRes = await pool.query<{ id: string; role: string }>(
        'select id, role from public.profiles where id = $1::text limit 1',
        [input.targetUserId]
      );
      if (!uRes.rows[0]) throw new AppError('Target user not found.', 404);
      const targetRole = normalizeRole(uRes.rows[0].role);
      if (!canActOnTargetRole(admin.role, targetRole)) {
        throw new AppError(
          'Cannot suspend or modify an account with equal or higher administrative privilege.',
          403
        );
      }
      const suspend = input.action === 'suspend_account';
      if (targetRole === 'SUPER_ADMIN' && suspend) {
        const cntRes = await pool.query<{ c: number }>(
          "select count(*)::int as c from public.profiles where role = 'SUPER_ADMIN' and is_suspended = false"
        );
        if ((cntRes.rows[0]?.c ?? 0) <= 1) {
          throw new AppError('Cannot suspend the final active Super Admin.', 409);
        }
      }
      await pool.query(
        `update public.profiles
         set is_suspended = $2::boolean,
             suspension_reason = $3::text,
             token_version = case when $4::boolean then coalesce(token_version, 1) + 1 else token_version end,
             updated_at = now()
         where id = $1::text`,
        [input.targetUserId, suspend, suspend ? input.reason : null, suspend]
      );
    }

    if (input.reportId) {
      await pool.query(
        `update public.reports set status = $2::text, reviewed_by = $3::text, resolution_note = $4::text, updated_at = now()
         where id = $1::text`,
        [
          input.reportId,
          input.action === 'dismiss_report' ? 'dismissed' : 'resolved',
          admin.id,
          input.reason,
        ]
      );
    }

    await pool.query(
      `insert into public.moderation_audit_logs (
        id, actor_id, action, target_listing_id, target_user_id, report_id, reason, metadata
      ) values ($1::text,$2::text,$3::text,$4::text,$5::text,$6::text,$7::text,$8::jsonb)`,
      [
        `aud-${crypto.randomUUID().slice(0, 8)}`,
        admin.id,
        input.action,
        input.targetListingId ?? null,
        input.targetUserId ?? null,
        input.reportId ?? null,
        input.reason.trim(),
        JSON.stringify({ actorRole: admin.role }),
      ]
    );
  },

  async getSystemSettings(userId: string | null): Promise<SystemSettingsConfig> {
    const pool = await ensurePostgresReady();
    await requirePermissionUser(pool, userId, 'settings.manage');
    const { rows } = await pool.query<{ key: string; value: string }>(
      "select key, value from public.system_settings where key in ('setting_max_sponsored_slots', 'setting_require_phone_high_risk', 'setting_maintenance_banner')"
    );
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      maxSponsoredSlots: Number(map.get('setting_max_sponsored_slots') ?? '2'),
      requirePhoneForHighRisk: map.get('setting_require_phone_high_risk') !== 'false',
      maintenanceBanner: map.get('setting_maintenance_banner') ?? '',
    };
  },

  async updateSystemSettings(
    userId: string | null,
    input: Partial<SystemSettingsConfig> & { reason: string }
  ): Promise<SystemSettingsConfig> {
    const pool = await ensurePostgresReady();
    const actor = await requirePermissionUser(pool, userId, 'settings.manage');
    const current = await this.getSystemSettings(userId);
    const next: SystemSettingsConfig = {
      maxSponsoredSlots:
        typeof input.maxSponsoredSlots === 'number' && input.maxSponsoredSlots >= 0
          ? Math.min(input.maxSponsoredSlots, 6)
          : current.maxSponsoredSlots,
      requirePhoneForHighRisk:
        input.requirePhoneForHighRisk !== undefined
          ? input.requirePhoneForHighRisk
          : current.requirePhoneForHighRisk,
      maintenanceBanner:
        input.maintenanceBanner !== undefined ? input.maintenanceBanner : current.maintenanceBanner,
    };

    const now = new Date().toISOString();
    const pairs: Array<[string, string]> = [
      ['setting_max_sponsored_slots', String(next.maxSponsoredSlots)],
      ['setting_require_phone_high_risk', String(next.requirePhoneForHighRisk)],
      ['setting_maintenance_banner', next.maintenanceBanner],
    ];
    for (const [k, v] of pairs) {
      await pool.query(
        `insert into public.system_settings (key, value, updated_at)
         values ($1::text, $2::text, $3::timestamptz)
         on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`,
        [k, v, now]
      );
    }

    await pool.query(
      `insert into public.moderation_audit_logs (
        id, actor_id, action, reason, metadata, created_at
      ) values ($1::text, $2::text, 'settings_updated', $3::text, $4::jsonb, $5::timestamptz)`,
      [
        `aud-${crypto.randomUUID().slice(0, 8)}`,
        actor.id,
        input.reason.trim(),
        JSON.stringify(next),
        now,
      ]
    );
    return next;
  },

  async getAdministratorsState(userId: string | null) {
    const pool = await ensurePostgresReady();
    await requirePermissionUser(pool, userId, 'admins.manage');

    const [adminRes, candRes, audRes, settings] = await Promise.all([
      pool.query(
        "select * from public.profiles where role <> 'USER' order by created_at asc"
      ),
      pool.query(
        "select * from public.profiles where role = 'USER' and is_suspended = false order by created_at desc"
      ),
      pool.query(
        'select * from public.moderation_audit_logs order by created_at desc limit 200'
      ),
      this.getSystemSettings(userId),
    ]);

    const logs = audRes.rows.map((log) => ({
      id: log.id,
      actorId: log.actor_id,
      action: log.action,
      targetListingId: log.target_listing_id,
      targetUserId: log.target_user_id,
      reportId: log.report_id,
      reason: log.reason,
      metadata: log.metadata ?? {},
      createdAt: new Date(log.created_at).toISOString(),
    })) as ModerationAuditLog[];

    return {
      administrators: adminRes.rows.map((r) => {
        const summary = mapAdminUserSummary(r);
        return {
          ...summary,
          recentActions: logs.filter((l) => l.actorId === summary.id).slice(0, 5),
        };
      }),
      candidateUsers: candRes.rows.map(mapAdminUserSummary),
      settings,
    };
  },

  async changeUserRole(
    actorId: string | null,
    input: {
      targetUserId: string;
      newRole: UserRole;
      confirmed: boolean;
      reason: string;
    }
  ): Promise<AdminUserSummary> {
    const pool = await ensurePostgresReady();
    const actor = await requirePermissionUser(pool, actorId, 'admins.manage');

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
    if (input.targetUserId === actor.id) {
      throw new AppError('Administrators cannot change their own role.', 403);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tRes = await client.query(
        'select * from public.profiles where id = $1::text limit 1 for update',
        [input.targetUserId]
      );
      if (!tRes.rows[0]) throw new AppError('Target account not found.', 404);

      const previousRole = normalizeRole(tRes.rows[0].role);
      const nextRole = normalizeRole(input.newRole);
      if (!canActOnTargetRole(actor.role, previousRole)) {
        throw new AppError(
          'Cannot change the role of an account with equal or higher privilege.',
          403
        );
      }

      if (previousRole === 'SUPER_ADMIN' && nextRole !== 'SUPER_ADMIN') {
        const cntRes = await client.query<{ c: number }>(
          "select count(*)::int as c from public.profiles where role = 'SUPER_ADMIN' and is_suspended = false"
        );
        if ((cntRes.rows[0]?.c ?? 0) <= 1) {
          throw new AppError('Cannot demote or remove the final active Super Admin.', 409);
        }
      }

      const now = new Date().toISOString();
      const updated = await client.query(
        `update public.profiles
         set role = $1::text,
             token_version = coalesce(token_version, 1) + 1,
             updated_at = $2::timestamptz
         where id = $3::text
         returning *`,
        [nextRole, now, input.targetUserId]
      );

      await client.query(
        `insert into public.moderation_audit_logs (
          id, actor_id, action, target_user_id, reason, metadata, created_at
        ) values ($1::text, $2::text, 'role_changed', $3::text, $4::text, $5::jsonb, $6::timestamptz)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          input.targetUserId,
          input.reason.trim(),
          JSON.stringify({ previousRole, newRole: nextRole, actorRole: actor.role }),
          now,
        ]
      );

      await client.query('COMMIT');
      return mapAdminUserSummary(updated.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },

  async listBuyerRequests(): Promise<
    Array<
      BuyerRequest & {
        buyer: PublicSellerProfile;
        responses: Array<
          BuyerRequestResponse & {
            seller: PublicSellerProfile;
            listing: Listing | null;
          }
        >;
      }
    >
  > {
    const pool = await ensurePostgresReady();
    const [reqRes, respRes] = await Promise.all([
      pool.query(
        `select r.*, row_to_json(p.*) as buyer_row
         from public.buyer_requests r
         join public.profiles p on p.id = r.buyer_id
         order by r.created_at desc`
      ),
      pool.query(
        `select rr.*, row_to_json(p.*) as seller_row, row_to_json(l.*) as listing_row
         from public.buyer_request_responses rr
         join public.profiles p on p.id = rr.seller_id
         left join public.listings l on l.id = rr.listing_id
         order by rr.created_at asc`
      ),
    ]);

    const respByReq = new Map<
      string,
      Array<BuyerRequestResponse & { seller: PublicSellerProfile; listing: Listing | null }>
    >();
    for (const rr of respRes.rows) {
      const list = respByReq.get(rr.request_id) ?? [];
      list.push({
        id: rr.id,
        requestId: rr.request_id,
        sellerId: rr.seller_id,
        listingId: rr.listing_id,
        message: rr.message,
        createdAt: new Date(rr.created_at).toISOString(),
        seller: mapPublicSeller(rr.seller_row),
        listing: rr.listing_row ? mapListing(rr.listing_row) : null,
      });
      respByReq.set(rr.request_id, list);
    }

    return reqRes.rows.map((r) => ({
      id: r.id,
      buyerId: r.buyer_id,
      title: r.title,
      category: r.category,
      maxBudgetNgn: Number(r.max_budget_ngn),
      state: r.state,
      city: r.city,
      description: r.description,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      buyer: mapPublicSeller(r.buyer_row),
      responses: respByReq.get(r.id) ?? [],
    }));
  },

  async createBuyerRequest(
    userId: string | null,
    input: {
      title: string;
      category: CategorySlug;
      maxBudgetNgn: number;
      state: string;
      city: string;
      description: string;
    }
  ): Promise<BuyerRequest> {
    const pool = await ensurePostgresReady();
    const buyer = await requireActiveUser(pool, userId);
    const id = `req-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.buyer_requests (
        id, buyer_id, title, category, max_budget_ngn, state, city, description
      ) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [
        id,
        buyer.id,
        input.title.trim(),
        input.category,
        Math.round(input.maxBudgetNgn),
        input.state,
        input.city,
        input.description.trim(),
      ]
    );
    const r = rows[0];
    return {
      id: r.id,
      buyerId: r.buyer_id,
      title: r.title,
      category: r.category,
      maxBudgetNgn: Number(r.max_budget_ngn),
      state: r.state,
      city: r.city,
      description: r.description,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
    };
  },

  async updateBuyerRequestStatus(
    userId: string | null,
    requestId: string,
    status: 'open' | 'fulfilled' | 'closed'
  ): Promise<BuyerRequest> {
    const pool = await ensurePostgresReady();
    const user = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.buyer_requests where id = $1', [
      requestId,
    ]);
    if (!rows[0]) throw new AppError('Buyer request not found.', 404);
    if (rows[0].buyer_id !== user.id) {
      throw new AppError('You can only update your own buyer requests.', 403);
    }
    const updated = await pool.query(
      'update public.buyer_requests set status = $2 where id = $1 returning *',
      [requestId, status]
    );
    if (status === 'fulfilled' || status === 'closed') {
      await syncPostgresBoostsOnTargetChange(
        pool,
        'BUYER_REQUEST',
        requestId,
        'STOP_TERMINAL',
        `Buyer request marked ${status}.`
      );
    } else if (status === 'open') {
      await syncPostgresBoostsOnTargetChange(pool, 'BUYER_REQUEST', requestId, 'RESUME_ACTIVE');
    }
    const r = updated.rows[0];
    return {
      id: r.id,
      buyerId: r.buyer_id,
      title: r.title,
      category: r.category,
      maxBudgetNgn: Number(r.max_budget_ngn),
      state: r.state,
      city: r.city,
      description: r.description,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
    };
  },

  async respondToBuyerRequest(
    userId: string | null,
    requestId: string,
    listingId: string,
    message: string
  ): Promise<BuyerRequestResponse> {
    const pool = await ensurePostgresReady();
    const seller = await requireActiveUser(pool, userId);
    const reqRes = await pool.query('select * from public.buyer_requests where id = $1', [
      requestId,
    ]);
    const reqRow = reqRes.rows[0];
    if (!reqRow) throw new AppError('Buyer request not found.', 404);
    if (reqRow.status !== 'open') {
      throw new AppError('This buyer request is no longer accepting responses.', 400);
    }
    if (reqRow.buyer_id === seller.id) {
      throw new AppError('You cannot respond to your own buyer request.', 400);
    }
    const lRes = await pool.query(
      'select id, title, price_ngn, seller_id, status from public.listings where id = $1',
      [listingId]
    );
    const listing = lRes.rows[0];
    if (!listing || listing.seller_id !== seller.id || listing.status !== 'active') {
      throw new AppError('Attach one of your active listings to respond.', 400);
    }

    const id = `rres-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.buyer_request_responses (id, request_id, seller_id, listing_id, message)
       values ($1,$2,$3,$4,$5) returning *`,
      [id, reqRow.id, seller.id, listing.id, message.trim()]
    );

    await pool.query(
      `insert into public.alerts (id, user_id, type, title, body, listing_id)
       values ($1,$2,'buyer_request_match',$3,$4,$5)`,
      [
        `alt-${crypto.randomUUID().slice(0, 8)}`,
        reqRow.buyer_id,
        `Seller matched your request: ${reqRow.title}`,
        `${seller.businessName || seller.fullName} attached "${listing.title}" (${formatNaira(
          Number(listing.price_ngn)
        )}).`,
        listing.id,
      ]
    );

    const rr = rows[0];
    return {
      id: rr.id,
      requestId: rr.request_id,
      sellerId: rr.seller_id,
      listingId: rr.listing_id,
      message: rr.message,
      createdAt: new Date(rr.created_at).toISOString(),
    };
  },

  async getStorefrontBySlugOrId(slugOrId: string, viewerId?: string | null) {
    const pool = await ensurePostgresReady();
    const { rows } = await pool.query(
      `select * from public.profiles
       where (business_slug = $1 or id = $1) and is_suspended = false
       limit 1`,
      [slugOrId]
    );
    if (!rows[0]) return null;
    const sellerId = rows[0].id as string;
    const [metricsMap, listings, reviews] = await Promise.all([
      fetchSellerMetricsMapPg(pool, [sellerId]),
      this.searchListings({
        sellerId,
        includeStatuses: ['active', 'reserved', 'sold'],
        viewerId,
      }),
      this.listSellerReviews(sellerId),
    ]);
    const seller = mapPublicSeller(rows[0], false, metricsMap.get(sellerId));
    return {
      seller,
      listings,
      reviews,
      stats: {
        activeCount: listings.filter((l) => l.status === 'active').length,
        soldCount: listings.filter((l) => l.status === 'sold').length,
        totalEnquiries: listings.reduce((sum, l) => sum + l.enquiriesCount, 0),
        totalViews: listings.reduce((sum, l) => sum + l.viewsCount, 0),
      },
    };
  },

  async listSellerReviews(sellerId: string): Promise<SellerReview[]> {
    const pool = await ensurePostgresReady();
    const { rows } = await pool.query(
      `select sr.*, p.full_name as reviewer_name, l.title as listing_title
       from public.seller_reviews sr
       join public.profiles p on p.id = sr.reviewer_id
       left join public.listings l on l.id = sr.listing_id
       where sr.seller_id = $1
       order by sr.created_at desc`,
      [sellerId]
    );
    return rows.map((r) => ({
      id: r.id,
      sellerId: r.seller_id,
      reviewerId: r.reviewer_id,
      reviewerName: r.reviewer_name,
      conversationId: r.conversation_id,
      listingId: r.listing_id,
      listingTitle: r.listing_title ?? 'Listing',
      rating: Number(r.rating),
      comment: r.comment,
      sellerReply: r.seller_reply,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  },

  async submitSellerReview(
    userId: string | null,
    input: { conversationId: string; rating: number; comment: string }
  ): Promise<SellerReview> {
    const pool = await ensurePostgresReady();
    const reviewer = await requireActiveUser(pool, userId);
    const cRes = await pool.query('select * from public.conversations where id = $1', [
      input.conversationId,
    ]);
    const conv = cRes.rows[0];
    if (!conv) throw new AppError('Conversation not found.', 404);
    if (conv.buyer_id !== reviewer.id) {
      throw new AppError('Only the buyer in this conversation can leave a seller review.', 403);
    }

    const [msgCountRes, accRes, lRes] = await Promise.all([
      pool.query<{ count: string }>(
        'select count(*)::text as count from public.messages where conversation_id = $1',
        [conv.id]
      ),
      pool.query(
        `select 1 from public.offers where conversation_id = $1 and status = 'accepted' limit 1`,
        [conv.id]
      ),
      pool.query('select title from public.listings where id = $1', [conv.listing_id]),
    ]);
    const msgCount = Number(msgCountRes.rows[0]?.count ?? '0');
    const hasAccepted = Boolean(accRes.rowCount && accRes.rowCount > 0);
    if (!hasAccepted && msgCount < 2) {
      throw new AppError(
        'Exchange at least 2 messages or accept an offer before reviewing this seller.',
        400
      );
    }

    const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
    const id = `rev-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.seller_reviews (
        id, seller_id, reviewer_id, conversation_id, listing_id, rating, comment
      ) values ($1,$2,$3,$4,$5,$6,$7)
      on conflict (conversation_id, reviewer_id)
      do update set rating = excluded.rating, comment = excluded.comment, updated_at = now()
      returning *`,
      [id, conv.seller_id, reviewer.id, conv.id, conv.listing_id, rating, input.comment.trim()]
    );
    const r = rows[0];
    return {
      id: r.id,
      sellerId: r.seller_id,
      reviewerId: r.reviewer_id,
      reviewerName: reviewer.fullName,
      conversationId: r.conversation_id,
      listingId: r.listing_id,
      listingTitle: lRes.rows[0]?.title ?? 'Listing',
      rating: Number(r.rating),
      comment: r.comment,
      sellerReply: r.seller_reply,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  },

  async replyToSellerReview(
    userId: string | null,
    reviewId: string,
    reply: string
  ): Promise<SellerReview> {
    const pool = await ensurePostgresReady();
    const seller = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.seller_reviews where id = $1', [
      reviewId,
    ]);
    if (!rows[0]) throw new AppError('Review not found.', 404);
    if (rows[0].seller_id !== seller.id) {
      throw new AppError('You can only reply to reviews on your own profile.', 403);
    }
    await pool.query(
      'update public.seller_reviews set seller_reply = $2, updated_at = now() where id = $1',
      [reviewId, reply.trim()]
    );
    const list = await this.listSellerReviews(seller.id);
    return list.find((x) => x.id === reviewId)!;
  },

  async createCallbackRequest(
    userId: string | null,
    input: { listingId: string; name: string; phone: string; preferredTime?: string }
  ): Promise<CallbackRequest> {
    const pool = await ensurePostgresReady();
    const lRes = await pool.query('select id, title, seller_id, status from public.listings where id = $1', [
      input.listingId,
    ]);
    const listing = lRes.rows[0];
    if (!listing || listing.status !== 'active') {
      throw new AppError('Listing is not active.', 404);
    }
    if (userId && userId === listing.seller_id) {
      throw new AppError('You cannot request a callback on your own listing.', 400);
    }
    const phoneE164 = normalizeNigerianPhone(input.phone.trim());
    if (!phoneE164) {
      throw new AppError('Enter a valid Nigerian +234 phone number for the callback.', 400);
    }

    const id = `cb-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.callback_requests (
        id, listing_id, seller_id, requester_id, requester_name, phone_e164, preferred_time
      ) values ($1,$2,$3,$4,$5,$6,$7) returning *`,
      [
        id,
        listing.id,
        listing.seller_id,
        userId,
        input.name.trim(),
        phoneE164,
        input.preferredTime?.trim() || null,
      ]
    );
    await pool.query(
      `insert into public.alerts (id, user_id, type, title, body, listing_id)
       values ($1,$2,'callback_request',$3,$4,$5)`,
      [
        `alt-${crypto.randomUUID().slice(0, 8)}`,
        listing.seller_id,
        `Callback requested for ${listing.title}`,
        `${input.name.trim()} (${phoneE164}) asked for a call back${input.preferredTime?.trim() ? ` (${input.preferredTime.trim()})` : ''}.`,
        listing.id,
      ]
    );
    const cb = rows[0];
    return {
      id: cb.id,
      listingId: cb.listing_id,
      sellerId: cb.seller_id,
      requesterId: cb.requester_id,
      requesterName: cb.requester_name,
      phoneE164: cb.phone_e164,
      preferredTime: cb.preferred_time,
      status: cb.status,
      createdAt: new Date(cb.created_at).toISOString(),
    };
  },

  async listSellerCallbackRequests(
    userId: string | null
  ): Promise<Array<CallbackRequest & { listingTitle: string }>> {
    const pool = await ensurePostgresReady();
    const seller = await requireActiveUser(pool, userId);
    const { rows } = await pool.query(
      `select cb.*, l.title as listing_title
       from public.callback_requests cb
       left join public.listings l on l.id = cb.listing_id
       where cb.seller_id = $1
       order by cb.created_at desc`,
      [seller.id]
    );
    return rows.map((cb) => ({
      id: cb.id,
      listingId: cb.listing_id,
      sellerId: cb.seller_id,
      requesterId: cb.requester_id,
      requesterName: cb.requester_name,
      phoneE164: cb.phone_e164,
      preferredTime: cb.preferred_time,
      status: cb.status,
      createdAt: new Date(cb.created_at).toISOString(),
      listingTitle: cb.listing_title ?? 'Listing',
    }));
  },

  async updateCallbackRequestStatus(
    userId: string | null,
    callbackId: string,
    status: 'called' | 'dismissed'
  ): Promise<CallbackRequest> {
    const pool = await ensurePostgresReady();
    const seller = await requireActiveUser(pool, userId);
    const { rows } = await pool.query('select * from public.callback_requests where id = $1', [
      callbackId,
    ]);
    if (!rows[0]) throw new AppError('Callback request not found.', 404);
    if (rows[0].seller_id !== seller.id) throw new AppError('Forbidden.', 403);
    const updated = await pool.query(
      'update public.callback_requests set status = $2 where id = $1 returning *',
      [callbackId, status]
    );
    const cb = updated.rows[0];
    return {
      id: cb.id,
      listingId: cb.listing_id,
      sellerId: cb.seller_id,
      requesterId: cb.requester_id,
      requesterName: cb.requester_name,
      phoneE164: cb.phone_e164,
      preferredTime: cb.preferred_time,
      status: cb.status,
      createdAt: new Date(cb.created_at).toISOString(),
    };
  },

  async submitAppeal(
    userId: string | null,
    input: {
      emailOrPhone?: string;
      password?: string;
      listingId?: string | null;
      reason: string;
      message: string;
    }
  ): Promise<ModerationAppeal> {
    const pool = await ensurePostgresReady();
    let actorId: string | null = null;
    let actorName = 'User';

    if (userId) {
      const u = await pool.query('select id, full_name from public.profiles where id = $1', [
        userId,
      ]);
      if (u.rows[0]) {
        actorId = u.rows[0].id;
        actorName = u.rows[0].full_name;
      }
    } else if (input.emailOrPhone && input.password) {
      const raw = input.emailOrPhone.trim();
      const normPhone = normalizeNigerianPhone(raw);
      const u = await pool.query(
        `select id, full_name, password_hash from public.profiles
         where lower(email) = lower($1) or ($2::text is not null and phone_e164 = $2)
         limit 1`,
        [raw, normPhone]
      );
      if (u.rows[0] && verifyPassword(input.password, u.rows[0].password_hash)) {
        actorId = u.rows[0].id;
        actorName = u.rows[0].full_name;
      }
    }

    if (!actorId) {
      throw new AppError('Sign in or provide your account credentials to submit an appeal.', 401);
    }

    const id = `apl-${crypto.randomUUID().slice(0, 8)}`;
    const { rows } = await pool.query(
      `insert into public.moderation_appeals (id, user_id, listing_id, reason, message)
       values ($1,$2,$3,$4,$5) returning *`,
      [id, actorId, input.listingId ?? null, input.reason.trim(), input.message.trim()]
    );
    const a = rows[0];
    return {
      id: a.id,
      userId: a.user_id,
      userName: actorName,
      listingId: a.listing_id,
      reason: a.reason,
      message: a.message,
      status: a.status,
      adminNote: a.admin_note,
      createdAt: new Date(a.created_at).toISOString(),
      updatedAt: new Date(a.updated_at).toISOString(),
    };
  },

  async listMyAppeals(userId: string | null): Promise<ModerationAppeal[]> {
    const pool = await ensurePostgresReady();
    if (!userId) throw new AppError('Authentication required.', 401);
    const { rows } = await pool.query(
      'select * from public.moderation_appeals where user_id = $1 order by created_at desc',
      [userId]
    );
    return rows.map((a) => ({
      id: a.id,
      userId: a.user_id,
      listingId: a.listing_id,
      reason: a.reason,
      message: a.message,
      status: a.status,
      adminNote: a.admin_note,
      createdAt: new Date(a.created_at).toISOString(),
      updatedAt: new Date(a.updated_at).toISOString(),
    }));
  },

  async queryAdminUsers(
    userId: string | null,
    params: { q?: string; role?: string; status?: string; page?: number; pageSize?: number } = {}
  ): Promise<PaginatedAdminUsers> {
    const pool = await ensurePostgresReady();
    await requirePermissionUser(pool, userId, 'users.view');
    const q = (params.q ?? '').trim().toLowerCase();
    const roleFilter = params.role && params.role !== 'ALL' ? normalizeRole(params.role) : null;
    const status = params.status || 'all';
    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize ?? 20) || 20));
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (roleFilter) {
      values.push(roleFilter);
      conditions.push(`role = $${values.length}::text`);
    }
    if (status === 'suspended') {
      conditions.push('is_suspended = true');
    } else if (status === 'verified_id') {
      conditions.push('(id_verified = true or business_verified = true)');
    } else if (status === 'verified_badge') {
      conditions.push(
        '(verified_seller = true or external_verified = true or verified_provider = true or verified_logistics_partner = true or verified_overseas_agent = true)'
      );
    } else if (status === 'unverified') {
      conditions.push('(phone_verified = false and email_verified = false and id_verified = false)');
    }
    if (q) {
      values.push(`%${q}%`);
      const pIdx = `$${values.length}::text`;
      conditions.push(
        `(lower(full_name) like ${pIdx} or lower(email) like ${pIdx} or lower(coalesce(phone_e164, '')) like ${pIdx} or lower(coalesce(business_name, '')) like ${pIdx} or lower(city) like ${pIdx} or lower(state) like ${pIdx})`
      );
    }

    const whereClause = conditions.length > 0 ? `where ${conditions.join(' and ')}` : '';
    const countRes = await pool.query<{ c: number }>(
      `select count(*)::int as c from public.profiles ${whereClause}`,
      values
    );
    const total = Number(countRes.rows[0]?.c ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const dataValues = [...values, pageSize, offset];
    const limitIdx = `$${dataValues.length - 1}::int`;
    const offsetIdx = `$${dataValues.length}::int`;
    const rowsRes = await pool.query(
      `select * from public.profiles ${whereClause} order by created_at desc limit ${limitIdx} offset ${offsetIdx}`,
      dataValues
    );

    const items = rowsRes.rows.map((r) => {
      const summary = mapAdminUserSummary(r);
      return {
        ...summary,
        email: maskEmail(summary.email),
        phoneE164: maskPhone(summary.phoneE164),
      };
    });

    return { items, page, pageSize, total, totalPages };
  },

  async setUserVerificationBadge(
    userId: string | null,
    input: {
      targetUserId: string;
      badgeType: VerificationBadgeType;
      grant: boolean;
      reason: string;
      referenceId?: string;
    }
  ): Promise<AdminUserSummary> {
    const pool = await ensurePostgresReady();
    const requiredPerm: Permission = input.grant ? 'verification.grant' : 'verification.revoke';
    const actor = await requirePermissionUser(pool, userId, requiredPerm);
    if (!input.reason || input.reason.trim().length < 3) {
      throw new AppError('Provide a verification reason (at least 3 characters).', 400);
    }
    if (input.targetUserId === actor.id) {
      throw new AppError('Administrators cannot modify their own verification badges.', 403);
    }

    const targetRes = await pool.query('select * from public.profiles where id = $1::text limit 1', [
      input.targetUserId,
    ]);
    const target = targetRes.rows[0];
    if (!target) throw new AppError('Target user not found.', 404);
    if (!canActOnTargetRole(actor.role, normalizeRole(target.role))) {
      throw new AppError('Cannot modify verification for equal or higher privilege accounts.', 403);
    }

    const refId = input.referenceId?.trim() || `VER-${actor.id}-${Date.now()}`;
    const colMap: Record<VerificationBadgeType, string> = {
      id_verified: 'id_verified',
      business_verified: 'business_verified',
      verified_seller: 'verified_seller',
      verified_provider: 'verified_provider',
      verified_logistics_partner: 'verified_logistics_partner',
      verified_overseas_agent: 'verified_overseas_agent',
    };
    const col = colMap[input.badgeType];
    if (!col) throw new AppError('Unsupported verification badge type.', 400);

    const client = await pool.connect();
    try {
      await client.query('begin');
      let updatedRow;
      if (input.badgeType === 'verified_seller') {
        const uRes = await client.query(
          `update public.profiles
           set verified_seller = $2::boolean,
               external_verified = $2::boolean,
               external_verified_at = case when $2::boolean then now() else null end,
               external_verification_ref = $3::text,
               updated_at = now()
           where id = $1::text returning *`,
          [input.targetUserId, input.grant, refId]
        );
        updatedRow = uRes.rows[0];
      } else {
        const uRes = await client.query(
          `update public.profiles set ${col} = $2::boolean, updated_at = now() where id = $1::text returning *`,
          [input.targetUserId, input.grant]
        );
        updatedRow = uRes.rows[0];
      }

      await client.query(
        `insert into public.verification_decisions (
          id, target_user_id, actor_id, verification_type, action, reason, reference_id
        ) values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text)`,
        [
          `vd-${crypto.randomUUID().slice(0, 8)}`,
          input.targetUserId,
          actor.id,
          input.badgeType,
          input.grant ? 'grant' : 'revoke',
          input.reason.trim(),
          refId,
        ]
      );

      await client.query(
        `insert into public.moderation_audit_logs (
          id, actor_id, action, target_user_id, reason, metadata
        ) values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          input.grant ? 'verification_badge_granted' : 'verification_badge_revoked',
          input.targetUserId,
          input.reason.trim(),
          JSON.stringify({ badgeType: input.badgeType, grant: input.grant, referenceId: refId }),
        ]
      );

      await client.query(
        `insert into public.alerts (id, user_id, type, title, body)
         values ($1::text, $2::text, 'moderation', $3::text, $4::text)`,
        [
          `alt-${crypto.randomUUID().slice(0, 8)}`,
          input.targetUserId,
          input.grant
            ? `Verification badge granted: ${input.badgeType.replace(/_/g, ' ')}`
            : `Verification badge revoked: ${input.badgeType.replace(/_/g, ' ')}`,
          input.reason.trim(),
        ]
      );

      await client.query('commit');
      return mapAdminUserSummary(updatedRow);
    } catch (err) {
      await client.query('rollback');
      throw err;
    } finally {
      client.release();
    }
  },

  async startContextConversation(
    userId: string | null,
    input: {
      recipientId: string;
      contextType: ConversationContextType;
      contextId: string;
      contextTitle: string;
      initialMessage?: string;
    }
  ): Promise<ConversationDetail> {
    const pool = await ensurePostgresReady();
    const actor = await requireActiveUser(pool, userId);
    if (actor.id === input.recipientId) {
      throw new AppError('You cannot start a conversation with yourself.', 400);
    }
    const rRes = await pool.query('select is_suspended from public.profiles where id = $1::text', [
      input.recipientId,
    ]);
    if (!rRes.rows[0] || rRes.rows[0].is_suspended) {
      throw new AppError('Recipient account is unavailable.', 404);
    }
    const blk = await pool.query(
      `select 1 from public.blocks
       where (blocker_id = $1::text and blocked_id = $2::text) or (blocker_id = $2::text and blocked_id = $1::text)`,
      [actor.id, input.recipientId]
    );
    if (blk.rowCount && blk.rowCount > 0) {
      throw new AppError('Messaging is unavailable because one account has blocked the other.', 403);
    }

    const existing = await pool.query(
      `select id from public.conversations
       where context_type = $1::text and context_id = $2::text
         and ((buyer_id = $3::text and seller_id = $4::text) or (buyer_id = $4::text and seller_id = $3::text))
       limit 1`,
      [input.contextType, input.contextId, actor.id, input.recipientId]
    );
    let convId = existing.rows[0]?.id as string | undefined;
    if (!convId) {
      convId = `conv-${crypto.randomUUID().slice(0, 8)}`;
      await pool.query(
        `insert into public.conversations (id, listing_id, context_type, context_id, context_title, buyer_id, seller_id)
         values ($1::text, null, $2::text, $3::text, $4::text, $5::text, $6::text)`,
        [convId, input.contextType, input.contextId, input.contextTitle.trim(), actor.id, input.recipientId]
      );
    }
    if (input.initialMessage?.trim()) {
      await enforcePgRateLimit(pool, actor.id, 'send_message');
      await pool.query(
        `insert into public.messages (id, conversation_id, sender_id, kind, body)
         values ($1::text, $2::text, $3::text, 'text', $4::text)`,
        [`msg-${crypto.randomUUID().slice(0, 8)}`, convId, actor.id, input.initialMessage.trim()]
      );
      await pool.query('update public.conversations set last_message_at = now() where id = $1::text', [
        convId,
      ]);
    }
    return (await buildConversationDetailPg(pool, convId, actor.id))!;
  },
};
