import crypto from 'node:crypto';
import {
  DEFAULT_AD_PLACEMENTS,
  DEFAULT_BOOST_PACKAGES,
  isCampaignEligibleAt,
  isPackageCompatibleWithTarget,
  type AdCampaign,
  type AdCampaignMediaType,
  type AdCampaignStatus,
  type AdPlacement,
  type AdPlacementSlug,
  type AdShareEventKind,
  type BoostPackage,
  type BoostRequest,
  type BoostTargetType,
} from '@/lib/advertising';
import { SandboxMockPaymentProvider } from '@/lib/payments/provider';
import {
  createStripeCheckoutSession,
  retrieveStripeCheckoutSession,
  verifyStripeWebhookSignature,
} from '@/lib/payments/stripe';
import { hasPermission, normalizeRole } from '@/lib/rbac';
import { sanitizeDestinationUrl } from '@/lib/safety';
import { AppError } from '@/lib/server/errors';
import { ensurePostgresReady, requireActivePostgresUser } from '@/lib/server/postgres-store';
import { isPostgresEnabled } from '@/lib/server/repository';
import type { LocalDatabase } from '@/lib/server/seed-data';
import { readLocalDb, requireActiveLocalProfile, writeLocalDb } from '@/lib/server/store';
import type { BuyerRequest, ListingWithSeller } from '@/lib/types';

export interface BoostPaymentEventRecord {
  id: string;
  boostId: string;
  idempotencyKey: string;
  orderRef: string;
  provider: string;
  amountNgn: number;
  currency: string;
  status: 'VERIFIED' | 'DUPLICATE_IGNORED' | 'REJECTED';
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AdShareEventRecord {
  id: string;
  eventKind: AdShareEventKind;
  entityType: string;
  entityId: string;
  placementSlug: string;
  channel: string;
  actorId: string | null;
  createdAt: string;
}

export interface LocalAdvertisingSlice {
  adPlacements?: AdPlacement[];
  adCampaigns?: AdCampaign[];
  boostPackages?: BoostPackage[];
  boostRequests?: BoostRequest[];
  boostPaymentEvents?: BoostPaymentEventRecord[];
  adAndShareEvents?: AdShareEventRecord[];
}

function slice(db: LocalDatabase): Required<LocalAdvertisingSlice> {
  const ext = db as LocalDatabase & LocalAdvertisingSlice;
  if (!ext.adPlacements || ext.adPlacements.length === 0) {
    ext.adPlacements = DEFAULT_AD_PLACEMENTS.map((p) => ({ ...p }));
  }
  ext.adCampaigns ??= [];
  if (!ext.boostPackages || ext.boostPackages.length === 0) {
    ext.boostPackages = DEFAULT_BOOST_PACKAGES.map((p) => ({
      ...p,
      eligiblePlacements: [...p.eligiblePlacements],
      compatibleTargetTypes: [...p.compatibleTargetTypes],
    }));
  }
  ext.boostRequests ??= [];
  ext.boostPaymentEvents ??= [];
  ext.adAndShareEvents ??= [];
  return ext as Required<LocalAdvertisingSlice>;
}

type DbRow = Record<string, any>;

function mapPlacement(r: DbRow): AdPlacement {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    placementKind: r.placement_kind,
    supportsListing: Boolean(r.supports_listing),
    supportsBuyerRequest: Boolean(r.supports_buyer_request),
    supportsAbroadRequest: Boolean(r.supports_abroad_request),
    supportsCampaign: Boolean(r.supports_campaign),
    isEnabled: Boolean(r.is_enabled),
    maxVisibleAds: Number(r.max_visible_ads),
    rotationMode: r.rotation_mode,
    frequencyEveryN: Number(r.frequency_every_n),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapCampaign(r: DbRow): AdCampaign {
  return {
    id: r.id,
    advertiserName: r.advertiser_name,
    placementSlug: r.placement_slug,
    mediaType: r.media_type,
    mediaUrl: r.media_url,
    mobileMediaUrl: r.mobile_media_url ?? '',
    posterUrl: r.poster_url ?? '',
    altText: r.alt_text,
    headline: r.headline ?? '',
    ctaLabel: r.cta_label,
    destinationUrl: r.destination_url,
    targetCategory: r.target_category ?? '',
    targetState: r.target_state ?? '',
    targetOriginCountry: r.target_origin_country ?? '',
    status: r.status,
    startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : null,
    endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
    impressionsCount: Number(r.impressions_count ?? 0),
    clicksCount: Number(r.clicks_count ?? 0),
    videoPlaysCount: Number(r.video_plays_count ?? 0),
    createdBy: r.created_by ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapPackage(r: DbRow): BoostPackage {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    priceNgn: Number(r.price_ngn),
    durationDays: Number(r.duration_days),
    carouselDays: Number(r.carousel_days ?? 0),
    eligiblePlacements: Array.isArray(r.eligible_placements) ? r.eligible_placements : [],
    compatibleTargetTypes: Array.isArray(r.compatible_target_types) ? r.compatible_target_types : [],
    isActive: Boolean(r.is_active),
    sortOrder: Number(r.sort_order ?? 1),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapBoost(r: DbRow): BoostRequest {
  return {
    id: r.id,
    ownerUserId: r.owner_user_id,
    targetType: r.target_type,
    targetId: r.target_id,
    targetTitle: r.target_title ?? undefined,
    ownerName: r.owner_name ?? undefined,
    packageId: r.package_id,
    packageNameSnapshot: r.package_name_snapshot,
    agreedPriceNgn: Number(r.agreed_price_ngn),
    currency: (r.currency as 'NGN') || 'NGN',
    agreedDurationDays: Number(r.agreed_duration_days),
    agreedCarouselDays: Number(r.agreed_carousel_days ?? 0),
    agreedPlacements: Array.isArray(r.agreed_placements) ? r.agreed_placements : [],
    status: r.status,
    adminNote: r.admin_note ?? '',
    reviewedBy: r.reviewed_by ?? null,
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
    paymentProvider: r.payment_provider ?? '',
    paymentOrderRef: r.payment_order_ref ?? '',
    paymentVerifiedAt: r.payment_verified_at ? new Date(r.payment_verified_at).toISOString() : null,
    preferredStartAt: r.preferred_start_at ? new Date(r.preferred_start_at).toISOString() : null,
    startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
    endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
    carouselEndsAt: r.carousel_ends_at ? new Date(r.carousel_ends_at).toISOString() : null,
    remainingSeconds: r.remaining_seconds != null ? Number(r.remaining_seconds) : null,
    carouselRemainingSeconds:
      r.carousel_remaining_seconds != null ? Number(r.carousel_remaining_seconds) : null,
    pausedReason: r.paused_reason ?? '',
    impressionsCount: Number(r.impressions_count ?? 0),
    opensCount: Number(r.opens_count ?? 0),
    enquiriesCount: Number(r.enquiries_count ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export function resolveActivePaymentProviderName(): 'stripe' | 'paystack' | 'sandbox_mock' {
  const explicit = process.env.MARKETLY_BOOST_PAYMENT_PROVIDER?.trim().toLowerCase();
  if (explicit === 'sandbox_mock') return 'sandbox_mock';
  if (explicit === 'stripe') return 'stripe';
  if (explicit === 'paystack') return 'paystack';
  if (process.env.STRIPE_SECRET_KEY?.trim()) return 'stripe';
  if (process.env.PAYSTACK_SECRET_KEY?.trim()) return 'paystack';
  return 'sandbox_mock';
}

function validateSafeMediaUrl(url: string, required: boolean, label: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    if (required) throw new AppError(`${label} is required.`, 400);
    return '';
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) throw new AppError(`Invalid ${label} path.`, 400);
    return trimmed;
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    throw new AppError(`${label} must be a valid https:// or uploaded path URL.`, 400);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new AppError(`${label} must use https:// or http://.`, 400);
  }
  return u.toString();
}

/**
 * Computes next available carousel window for Spotlight package and rotates expiry/scheduled clocks.
 */
async function syncTimeTransitionsLocal(db: LocalDatabase): Promise<boolean> {
  const s = slice(db);
  const now = Date.now();
  let dirty = false;

  for (const camp of s.adCampaigns) {
    const startsMs = camp.startsAt ? Date.parse(camp.startsAt) : null;
    const endsMs = camp.endsAt ? Date.parse(camp.endsAt) : null;
    if (camp.status === 'SCHEDULED' && startsMs !== null && startsMs <= now && (!endsMs || endsMs > now)) {
      camp.status = 'ACTIVE';
      camp.updatedAt = new Date(now).toISOString();
      dirty = true;
    } else if (
      (camp.status === 'ACTIVE' || camp.status === 'SCHEDULED') &&
      endsMs !== null &&
      endsMs <= now
    ) {
      camp.status = 'ENDED';
      camp.updatedAt = new Date(now).toISOString();
      dirty = true;
    }
  }

  for (const boost of s.boostRequests) {
    const startMs = boost.startedAt ? Date.parse(boost.startedAt) : null;
    const endMs = boost.endsAt ? Date.parse(boost.endsAt) : null;
    if (boost.status === 'SCHEDULED' && startMs !== null && startMs <= now && (!endMs || endMs > now)) {
      boost.status = 'ACTIVE';
      boost.updatedAt = new Date(now).toISOString();
      if (boost.targetType === 'LISTING') {
        const l = db.listings.find((x) => x.id === boost.targetId);
        if (l && l.status === 'active') {
          l.isPromoted = true;
          l.promotedUntil = boost.endsAt;
        }
      }
      dirty = true;
    } else if (boost.status === 'ACTIVE' && endMs !== null && endMs <= now) {
      boost.status = 'EXPIRED';
      boost.updatedAt = new Date(now).toISOString();
      if (boost.targetType === 'LISTING') {
        const stillActive = s.boostRequests.some(
          (other) =>
            other.id !== boost.id &&
            other.targetType === 'LISTING' &&
            other.targetId === boost.targetId &&
            other.status === 'ACTIVE' &&
            (!other.endsAt || Date.parse(other.endsAt) > now)
        );
        if (!stillActive) {
          const l = db.listings.find((x) => x.id === boost.targetId);
          if (l) {
            l.isPromoted = false;
            l.promotedUntil = null;
          }
        }
      }
      dirty = true;
    }
  }

  return dirty;
}

async function syncTimeTransitionsPostgres(pool: import('pg').Pool): Promise<void> {
  // Activate scheduled campaigns & expire ended campaigns
  await pool.query(
    `update public.ad_campaigns
     set status = 'ACTIVE', updated_at = now()
     where status = 'SCHEDULED'
       and starts_at is not null
       and starts_at <= now()
       and (ends_at is null or ends_at > now())`
  );
  await pool.query(
    `update public.ad_campaigns
     set status = 'ENDED', updated_at = now()
     where status in ('ACTIVE', 'SCHEDULED')
       and ends_at is not null
       and ends_at <= now()`
  );

  // Activate scheduled boosts whose start time arrived
  const promoted = await pool.query(
    `update public.boost_requests
     set status = 'ACTIVE', updated_at = now()
     where status = 'SCHEDULED'
       and started_at is not null
       and started_at <= now()
       and (ends_at is null or ends_at > now())
     returning target_type, target_id, ends_at`
  );
  for (const row of promoted.rows) {
    if (row.target_type === 'LISTING') {
      await pool.query(
        `update public.listings
         set is_promoted = true, promoted_until = $2, updated_at = now()
         where id = $1::text and status = 'active'`,
        [row.target_id, row.ends_at]
      );
    }
  }

  // Expire ended active boosts & clear listing badge if no other boost remains active
  const expired = await pool.query(
    `update public.boost_requests
     set status = 'EXPIRED', updated_at = now()
     where status = 'ACTIVE'
       and ends_at is not null
       and ends_at <= now()
     returning target_type, target_id`
  );
  for (const row of expired.rows) {
    if (row.target_type === 'LISTING') {
      const other = await pool.query(
        `select 1 from public.boost_requests
         where target_type = 'LISTING' and target_id = $1::text and status = 'ACTIVE'
           and (ends_at is null or ends_at > now()) limit 1`,
        [row.target_id]
      );
      if (!other.rowCount) {
        await pool.query(
          `update public.listings
           set is_promoted = false, promoted_until = null, updated_at = now()
           where id = $1::text`,
          [row.target_id]
        );
      }
    }
  }
}

/**
 * Computes the next available start date for Spotlight homepage carousel slots.
 */
function computeSpotlightAvailabilityDate(
  carouselLimit: number,
  activeAndScheduledSpotlights: Array<{ startedAt: string | null; carouselEndsAt: string | null }>,
  requestedStartIso?: string | null
): { availableFromIso: string; queuePosition: number } {
  const nowMs = Date.now();
  const minMs = requestedStartIso ? Math.max(nowMs, Date.parse(requestedStartIso) || nowMs) : nowMs;
  const activeEnds = activeAndScheduledSpotlights
    .map((b) => (b.carouselEndsAt ? Date.parse(b.carouselEndsAt) : 0))
    .filter((ms) => ms > minMs)
    .sort((a, b) => a - b);

  if (carouselLimit <= 0 || activeEnds.length < carouselLimit) {
    return {
      availableFromIso: new Date(minMs).toISOString(),
      queuePosition: activeEnds.length + 1,
    };
  }
  const slotOpensMs = activeEnds[activeEnds.length - carouselLimit];
  return {
    availableFromIso: new Date(Math.max(minMs, slotOpensMs)).toISOString(),
    queuePosition: activeEnds.length + 1,
  };
}

export const advertisingStore = {
  async listPackagesAndAvailability(requestedStartIso?: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      await syncTimeTransitionsPostgres(pool);
      const [pkgRes, plcRes, spotRes] = await Promise.all([
        pool.query('select * from public.boost_packages order by sort_order asc, price_ngn asc'),
        pool.query('select * from public.ad_placements order by id asc'),
        pool.query(
          `select started_at, carousel_ends_at from public.boost_requests
           where status in ('ACTIVE', 'SCHEDULED') and agreed_carousel_days > 0`
        ),
      ]);
      const placements = plcRes.rows.map(mapPlacement);
      const carouselPlc = placements.find((p) => p.slug === 'homepage_featured_listings');
      const spotlightAvail = computeSpotlightAvailabilityDate(
        carouselPlc?.maxVisibleAds ?? 4,
        spotRes.rows.map((r) => ({
          startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
          carouselEndsAt: r.carousel_ends_at ? new Date(r.carousel_ends_at).toISOString() : null,
        })),
        requestedStartIso
      );
      return {
        packages: pkgRes.rows.map(mapPackage),
        placements,
        spotlightAvailability: spotlightAvail,
        paymentProvider: resolveActivePaymentProviderName(),
      };
    }

    const db = readLocalDb();
    if (await syncTimeTransitionsLocal(db)) writeLocalDb(db);
    const s = slice(db);
    const carouselPlc = s.adPlacements.find((p) => p.slug === 'homepage_featured_listings');
    const spotlights = s.boostRequests.filter(
      (b) => (b.status === 'ACTIVE' || b.status === 'SCHEDULED') && b.agreedCarouselDays > 0
    );
    return {
      packages: [...s.boostPackages].sort((a, b) => a.sortOrder - b.sortOrder),
      placements: s.adPlacements,
      spotlightAvailability: computeSpotlightAvailabilityDate(
        carouselPlc?.maxVisibleAds ?? 4,
        spotlights,
        requestedStartIso
      ),
      paymentProvider: resolveActivePaymentProviderName(),
    };
  },

  async updatePlacement(
    actorId: string | null,
    slug: AdPlacementSlug,
    updates: {
      isEnabled?: boolean;
      maxVisibleAds?: number;
      rotationMode?: 'ROTATE' | 'FIXED' | 'RECENCY';
      frequencyEveryN?: number;
    }
  ): Promise<AdPlacement> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
        throw new AppError('Forbidden: requires settings.manage permission.', 403);
      }
      const curRes = await pool.query('select * from public.ad_placements where slug = $1::text limit 1', [slug]);
      const cur = curRes.rows[0];
      if (!cur) throw new AppError('Placement not found.', 404);

      const upd = await pool.query(
        `update public.ad_placements
         set is_enabled = $2::boolean,
             max_visible_ads = $3::integer,
             rotation_mode = $4::text,
             frequency_every_n = $5::integer,
             updated_at = now()
         where slug = $1::text
         returning *`,
        [
          slug,
          updates.isEnabled ?? cur.is_enabled,
          updates.maxVisibleAds ?? cur.max_visible_ads,
          updates.rotationMode ?? cur.rotation_mode,
          updates.frequencyEveryN ?? cur.frequency_every_n,
        ]
      );
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason, metadata)
         values ($1,$2,'placement_updated',$3,$4::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          `Updated placement ${slug}`,
          JSON.stringify({ slug, ...updates }),
        ]
      );
      return mapPlacement(upd.rows[0]);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
      throw new AppError('Forbidden: requires settings.manage permission.', 403);
    }
    const s = slice(db);
    const plc = s.adPlacements.find((p) => p.slug === slug);
    if (!plc) throw new AppError('Placement not found.', 404);
    const now = new Date().toISOString();
    if (updates.isEnabled !== undefined) plc.isEnabled = updates.isEnabled;
    if (updates.maxVisibleAds !== undefined) plc.maxVisibleAds = updates.maxVisibleAds;
    if (updates.rotationMode !== undefined) plc.rotationMode = updates.rotationMode;
    if (updates.frequencyEveryN !== undefined) plc.frequencyEveryN = updates.frequencyEveryN;
    plc.updatedAt = now;

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'placement_updated',
      targetListingId: null,
      targetUserId: null,
      reportId: null,
      reason: `Updated placement ${slug}`,
      metadata: { slug },
      createdAt: now,
    });
    writeLocalDb(db);
    return plc;
  },

  async updatePackage(
    actorId: string | null,
    packageId: string,
    updates: {
      name?: string;
      description?: string;
      priceNgn?: number;
      durationDays?: number;
      carouselDays?: number;
      eligiblePlacements?: AdPlacementSlug[];
      isActive?: boolean;
    }
  ): Promise<BoostPackage> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
        throw new AppError('Forbidden: requires settings.manage permission.', 403);
      }
      const curRes = await pool.query('select * from public.boost_packages where id = $1::text limit 1', [packageId]);
      const cur = curRes.rows[0];
      if (!cur) throw new AppError('Boost package not found.', 404);

      const upd = await pool.query(
        `update public.boost_packages
         set name = $2::text,
             description = $3::text,
             price_ngn = $4::bigint,
             duration_days = $5::integer,
             carousel_days = $6::integer,
             eligible_placements = $7::jsonb,
             is_active = $8::boolean,
             updated_at = now()
         where id = $1::text
         returning *`,
        [
          packageId,
          updates.name?.trim() || cur.name,
          updates.description?.trim() || cur.description,
          updates.priceNgn ?? cur.price_ngn,
          updates.durationDays ?? cur.duration_days,
          updates.carouselDays ?? cur.carousel_days,
          JSON.stringify(updates.eligiblePlacements ?? cur.eligible_placements),
          updates.isActive ?? cur.is_active,
        ]
      );
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason, metadata)
         values ($1,$2,'boost_package_updated',$3,$4::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          `Updated boost package ${packageId}`,
          JSON.stringify({ packageId, priceNgn: upd.rows[0].price_ngn }),
        ]
      );
      return mapPackage(upd.rows[0]);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
      throw new AppError('Forbidden: requires settings.manage permission.', 403);
    }
    const s = slice(db);
    const pkg = s.boostPackages.find((p) => p.id === packageId);
    if (!pkg) throw new AppError('Boost package not found.', 404);
    const now = new Date().toISOString();
    if (updates.name !== undefined) pkg.name = updates.name.trim();
    if (updates.description !== undefined) pkg.description = updates.description.trim();
    if (updates.priceNgn !== undefined) pkg.priceNgn = updates.priceNgn;
    if (updates.durationDays !== undefined) pkg.durationDays = updates.durationDays;
    if (updates.carouselDays !== undefined) pkg.carouselDays = updates.carouselDays;
    if (updates.eligiblePlacements !== undefined) pkg.eligiblePlacements = updates.eligiblePlacements;
    if (updates.isActive !== undefined) pkg.isActive = updates.isActive;
    pkg.updatedAt = now;

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'boost_package_updated',
      targetListingId: null,
      targetUserId: null,
      reportId: null,
      reason: `Updated boost package ${pkg.name} to ₦${pkg.priceNgn}`,
      metadata: { packageId, priceNgn: pkg.priceNgn },
      createdAt: now,
    });
    writeLocalDb(db);
    return pkg;
  },

  async createOrUpdateCampaign(
    actorId: string | null,
    input: {
      id?: string;
      advertiserName: string;
      placementSlug: AdPlacementSlug;
      mediaType: AdCampaignMediaType;
      mediaUrl: string;
      mobileMediaUrl?: string;
      posterUrl?: string;
      altText: string;
      headline?: string;
      ctaLabel: string;
      destinationUrl: string;
      targetCategory?: string;
      targetState?: string;
      targetOriginCountry?: string;
      status: AdCampaignStatus;
      startsAt?: string | null;
      endsAt?: string | null;
    }
  ): Promise<AdCampaign> {
    const cleanDest = sanitizeDestinationUrl(input.destinationUrl);
    const cleanMedia = validateSafeMediaUrl(input.mediaUrl, true, 'Campaign media URL');
    const cleanMobileMedia = validateSafeMediaUrl(
      input.mobileMediaUrl ?? '',
      false,
      'Mobile artwork URL'
    );
    const cleanPoster = validateSafeMediaUrl(
      input.posterUrl ?? '',
      input.mediaType === 'VIDEO',
      'Video poster image URL'
    );

    if (input.placementSlug === 'video_sponsor' && input.mediaType !== 'VIDEO') {
      throw new AppError('Video Sponsor placement requires a VIDEO campaign.', 400);
    }
    if (input.startsAt && input.endsAt && Date.parse(input.endsAt) <= Date.parse(input.startsAt)) {
      throw new AppError('Campaign end time must be after start time.', 400);
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
        throw new AppError('Forbidden: requires settings.manage permission to publish or manage campaigns.', 403);
      }
      const plcRes = await pool.query('select supports_campaign from public.ad_placements where slug = $1::text', [
        input.placementSlug,
      ]);
      if (!plcRes.rows[0]?.supports_campaign) {
        throw new AppError('Selected placement does not accept display/video campaigns.', 400);
      }

      const id = input.id || `camp-${crypto.randomUUID().slice(0, 8)}`;
      const res = input.id
        ? await pool.query(
            `update public.ad_campaigns
             set advertiser_name = $2,
                 placement_slug = $3,
                 media_type = $4,
                 media_url = $5,
                 mobile_media_url = $6,
                 poster_url = $7,
                 alt_text = $8,
                 headline = $9,
                 cta_label = $10,
                 destination_url = $11,
                 target_category = $12,
                 target_state = $13,
                 target_origin_country = $14,
                 status = $15,
                 starts_at = $16,
                 ends_at = $17,
                 updated_at = now()
             where id = $1::text
             returning *`,
            [
              id,
              input.advertiserName.trim(),
              input.placementSlug,
              input.mediaType,
              cleanMedia,
              cleanMobileMedia,
              cleanPoster,
              input.altText.trim(),
              input.headline?.trim() ?? '',
              input.ctaLabel.trim(),
              cleanDest,
              input.targetCategory?.trim() ?? '',
              input.targetState?.trim() ?? '',
              input.targetOriginCountry?.trim() ?? '',
              input.status,
              input.startsAt ?? null,
              input.endsAt ?? null,
            ]
          )
        : await pool.query(
            `insert into public.ad_campaigns (
              id, advertiser_name, placement_slug, media_type, media_url, mobile_media_url, poster_url,
              alt_text, headline, cta_label, destination_url, target_category, target_state,
              target_origin_country, status, starts_at, ends_at, created_by
            ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
            returning *`,
            [
              id,
              input.advertiserName.trim(),
              input.placementSlug,
              input.mediaType,
              cleanMedia,
              cleanMobileMedia,
              cleanPoster,
              input.altText.trim(),
              input.headline?.trim() ?? '',
              input.ctaLabel.trim(),
              cleanDest,
              input.targetCategory?.trim() ?? '',
              input.targetState?.trim() ?? '',
              input.targetOriginCountry?.trim() ?? '',
              input.status,
              input.startsAt ?? null,
              input.endsAt ?? null,
              actor.id,
            ]
          );
      if (!res.rows[0]) throw new AppError('Campaign not found.', 404);

      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason, metadata)
         values ($1,$2,'campaign_managed',$3,$4::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          `${input.id ? 'Updated' : 'Created'} ${input.advertiserName} (${input.status})`,
          JSON.stringify({ campaignId: id, placementSlug: input.placementSlug, status: input.status }),
        ]
      );
      return mapCampaign(res.rows[0]);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
      throw new AppError('Forbidden: requires settings.manage permission to publish or manage campaigns.', 403);
    }
    const s = slice(db);
    const plc = s.adPlacements.find((p) => p.slug === input.placementSlug);
    if (!plc || !plc.supportsCampaign) {
      throw new AppError('Selected placement does not accept display/video campaigns.', 400);
    }
    const now = new Date().toISOString();
    let camp = input.id ? s.adCampaigns.find((c) => c.id === input.id) : undefined;
    if (input.id && !camp) throw new AppError('Campaign not found.', 404);

    if (camp) {
      Object.assign(camp, {
        advertiserName: input.advertiserName.trim(),
        placementSlug: input.placementSlug,
        mediaType: input.mediaType,
        mediaUrl: cleanMedia,
        mobileMediaUrl: cleanMobileMedia,
        posterUrl: cleanPoster,
        altText: input.altText.trim(),
        headline: input.headline?.trim() ?? '',
        ctaLabel: input.ctaLabel.trim(),
        destinationUrl: cleanDest,
        targetCategory: input.targetCategory?.trim() ?? '',
        targetState: input.targetState?.trim() ?? '',
        targetOriginCountry: input.targetOriginCountry?.trim() ?? '',
        status: input.status,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        updatedAt: now,
      });
    } else {
      camp = {
        id: `camp-${crypto.randomUUID().slice(0, 8)}`,
        advertiserName: input.advertiserName.trim(),
        placementSlug: input.placementSlug,
        mediaType: input.mediaType,
        mediaUrl: cleanMedia,
        mobileMediaUrl: cleanMobileMedia,
        posterUrl: cleanPoster,
        altText: input.altText.trim(),
        headline: input.headline?.trim() ?? '',
        ctaLabel: input.ctaLabel.trim(),
        destinationUrl: cleanDest,
        targetCategory: input.targetCategory?.trim() ?? '',
        targetState: input.targetState?.trim() ?? '',
        targetOriginCountry: input.targetOriginCountry?.trim() ?? '',
        status: input.status,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        impressionsCount: 0,
        clicksCount: 0,
        videoPlaysCount: 0,
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      };
      s.adCampaigns.unshift(camp);
    }

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'campaign_managed',
      targetListingId: null,
      targetUserId: null,
      reportId: null,
      reason: `${input.id ? 'Updated' : 'Created'} ${camp.advertiserName} (${camp.status})`,
      metadata: { campaignId: camp.id, status: camp.status },
      createdAt: now,
    });
    writeLocalDb(db);
    return camp;
  },

  async setCampaignStatus(
    actorId: string | null,
    campaignId: string,
    status: AdCampaignStatus
  ): Promise<AdCampaign> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
        throw new AppError('Forbidden: requires settings.manage permission.', 403);
      }
      const upd = await pool.query(
        `update public.ad_campaigns set status = $2::text, updated_at = now() where id = $1::text returning *`,
        [campaignId, status]
      );
      if (!upd.rows[0]) throw new AppError('Campaign not found.', 404);
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason, metadata)
         values ($1,$2,'campaign_managed',$3,$4::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          `Campaign status changed to ${status}`,
          JSON.stringify({ campaignId, status }),
        ]
      );
      return mapCampaign(upd.rows[0]);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'settings.manage')) {
      throw new AppError('Forbidden: requires settings.manage permission.', 403);
    }
    const s = slice(db);
    const camp = s.adCampaigns.find((c) => c.id === campaignId);
    if (!camp) throw new AppError('Campaign not found.', 404);
    const now = new Date().toISOString();
    camp.status = status;
    camp.updatedAt = now;
    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'campaign_managed',
      targetListingId: null,
      targetUserId: null,
      reportId: null,
      reason: `Campaign status changed to ${status}`,
      metadata: { campaignId, status },
      createdAt: now,
    });
    writeLocalDb(db);
    return camp;
  },

  async submitBoostRequest(
    userId: string | null,
    input: {
      targetType: BoostTargetType;
      targetId: string;
      packageId: string;
      preferredStartAt?: string | null;
    }
  ): Promise<BoostRequest> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);

      // Verify ownership and eligible status of the target post
      let targetTitle = '';
      if (input.targetType === 'LISTING') {
        const res = await pool.query('select seller_id, status, title from public.listings where id = $1::text', [
          input.targetId,
        ]);
        const row = res.rows[0];
        if (!row) throw new AppError('Listing not found.', 404);
        if (row.seller_id !== user.id) throw new AppError('You can only boost your own listings.', 403);
        if (row.status !== 'active') throw new AppError('Only active listings can be boosted.', 400);
        targetTitle = row.title;
      } else if (input.targetType === 'BUYER_REQUEST') {
        const res = await pool.query('select buyer_id, status, title from public.buyer_requests where id = $1::text', [
          input.targetId,
        ]);
        const row = res.rows[0];
        if (!row) throw new AppError('Buyer request not found.', 404);
        if (row.buyer_id !== user.id) throw new AppError('You can only boost your own buyer requests.', 403);
        if (row.status !== 'open') throw new AppError('Only open buyer requests can be boosted.', 400);
        targetTitle = row.title;
      } else {
        const res = await pool.query(
          'select buyer_id, status, product_name from public.abroad_requests where id = $1::text',
          [input.targetId]
        );
        const row = res.rows[0];
        if (!row) throw new AppError('Request from abroad not found.', 404);
        if (row.buyer_id !== user.id) throw new AppError('You can only boost your own abroad requests.', 403);
        if (!['OPEN', 'QUOTING'].includes(row.status)) {
          throw new AppError('Only open abroad requests can be boosted.', 400);
        }
        targetTitle = row.product_name;
      }

      const pkgRes = await pool.query('select * from public.boost_packages where id = $1::text limit 1', [
        input.packageId,
      ]);
      const pkgRow = pkgRes.rows[0];
      if (!pkgRow || !pkgRow.is_active) throw new AppError('Boost package is unavailable.', 400);
      const pkg = mapPackage(pkgRow);
      if (!isPackageCompatibleWithTarget(pkg, input.targetType)) {
        throw new AppError(
          `${pkg.name} is only available for compatible post types (${pkg.compatibleTargetTypes.join(', ')}).`,
          400
        );
      }

      const openCheck = await pool.query(
        `select 1 from public.boost_requests
         where target_type = $1::text and target_id = $2::text
           and status in ('PENDING_REVIEW', 'APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING', 'SCHEDULED', 'ACTIVE', 'PAUSED')
         limit 1`,
        [input.targetType, input.targetId]
      );
      if (openCheck.rowCount && openCheck.rowCount > 0) {
        throw new AppError('This post already has an active or pending boost request.', 409);
      }

      const id = `bst-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.boost_requests (
          id, owner_user_id, target_type, target_id, package_id, package_name_snapshot,
          agreed_price_ngn, currency, agreed_duration_days, agreed_carousel_days, agreed_placements,
          status, preferred_start_at
        ) values ($1,$2,$3,$4,$5,$6,$7,'NGN',$8,$9,$10::jsonb,'PENDING_REVIEW',$11)
        returning *`,
        [
          id,
          user.id,
          input.targetType,
          input.targetId,
          pkg.id,
          pkg.name,
          pkg.priceNgn,
          pkg.durationDays,
          pkg.carouselDays,
          JSON.stringify(pkg.eligiblePlacements),
          input.preferredStartAt ?? null,
        ]
      );
      return { ...mapBoost(ins.rows[0]), targetTitle, ownerName: user.fullName };
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    let targetTitle = '';
    if (input.targetType === 'LISTING') {
      const l = db.listings.find((x) => x.id === input.targetId);
      if (!l) throw new AppError('Listing not found.', 404);
      if (l.sellerId !== user.id) throw new AppError('You can only boost your own listings.', 403);
      if (l.status !== 'active') throw new AppError('Only active listings can be boosted.', 400);
      targetTitle = l.title;
    } else if (input.targetType === 'BUYER_REQUEST') {
      const r = db.buyerRequests.find((x) => x.id === input.targetId);
      if (!r) throw new AppError('Buyer request not found.', 404);
      if (r.buyerId !== user.id) throw new AppError('You can only boost your own buyer requests.', 403);
      if (r.status !== 'open') throw new AppError('Only open buyer requests can be boosted.', 400);
      targetTitle = r.title;
    } else {
      const ext = (db as LocalDatabase & { abroadRequests?: Array<{ id: string; buyerId: string; status: string; productName: string }> }).abroadRequests ?? [];
      const a = ext.find((x) => x.id === input.targetId);
      if (!a) throw new AppError('Request from abroad not found.', 404);
      if (a.buyerId !== user.id) throw new AppError('You can only boost your own abroad requests.', 403);
      if (!['OPEN', 'QUOTING'].includes(a.status)) {
        throw new AppError('Only open abroad requests can be boosted.', 400);
      }
      targetTitle = a.productName;
    }

    const pkg = s.boostPackages.find((p) => p.id === input.packageId);
    if (!pkg || !pkg.isActive) throw new AppError('Boost package is unavailable.', 400);
    if (!isPackageCompatibleWithTarget(pkg, input.targetType)) {
      throw new AppError(
        `${pkg.name} is only available for compatible post types (${pkg.compatibleTargetTypes.join(', ')}).`,
        400
      );
    }

    const dup = s.boostRequests.some(
      (b) =>
        b.targetType === input.targetType &&
        b.targetId === input.targetId &&
        ['PENDING_REVIEW', 'APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(
          b.status
        )
    );
    if (dup) throw new AppError('This post already has an active or pending boost request.', 409);

    const now = new Date().toISOString();
    const created: BoostRequest = {
      id: `bst-${crypto.randomUUID().slice(0, 8)}`,
      ownerUserId: user.id,
      targetType: input.targetType,
      targetId: input.targetId,
      targetTitle,
      ownerName: user.fullName,
      packageId: pkg.id,
      packageNameSnapshot: pkg.name,
      agreedPriceNgn: pkg.priceNgn,
      currency: 'NGN',
      agreedDurationDays: pkg.durationDays,
      agreedCarouselDays: pkg.carouselDays,
      agreedPlacements: [...pkg.eligiblePlacements],
      status: 'PENDING_REVIEW',
      adminNote: '',
      reviewedBy: null,
      reviewedAt: null,
      paymentProvider: '',
      paymentOrderRef: '',
      paymentVerifiedAt: null,
      preferredStartAt: input.preferredStartAt ?? null,
      startedAt: null,
      endsAt: null,
      carouselEndsAt: null,
      remainingSeconds: null,
      carouselRemainingSeconds: null,
      pausedReason: '',
      impressionsCount: 0,
      opensCount: 0,
      enquiriesCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    s.boostRequests.unshift(created);
    writeLocalDb(db);
    return created;
  },

  async reviewBoostRequest(
    actorId: string | null,
    boostId: string,
    input: {
      decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT';
      reason: string;
    }
  ): Promise<BoostRequest> {
    const cleanReason = input.reason.trim();
    if (!cleanReason || cleanReason.length < 3) {
      throw new AppError('A clear review note or reason is required.', 400);
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'promotions.manage')) {
        throw new AppError('Forbidden: requires promotions.manage permission to review boosts.', 403);
      }
      const curRes = await pool.query('select * from public.boost_requests where id = $1::text limit 1', [boostId]);
      const cur = curRes.rows[0];
      if (!cur) throw new AppError('Boost request not found.', 404);
      if (!['PENDING_REVIEW', 'CHANGES_REQUESTED'].includes(cur.status)) {
        throw new AppError('Only pending or change-requested boosts can be reviewed.', 400);
      }

      const nextStatus =
        input.decision === 'APPROVE'
          ? 'APPROVED_AWAITING_PAYMENT'
          : input.decision === 'REQUEST_CHANGES'
            ? 'CHANGES_REQUESTED'
            : 'REJECTED';
      const orderRef = input.decision === 'APPROVE' ? cur.payment_order_ref || `bst_${boostId}` : cur.payment_order_ref;

      const upd = await pool.query(
        `update public.boost_requests
         set status = $2::text,
             admin_note = $3::text,
             reviewed_by = $4::text,
             reviewed_at = now(),
             payment_order_ref = $5::text,
             updated_at = now()
         where id = $1::text
         returning *`,
        [boostId, nextStatus, cleanReason, actor.id, orderRef]
      );
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, target_user_id, reason, metadata)
         values ($1,$2,'boost_reviewed',$3,$4,$5::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          cur.owner_user_id,
          cleanReason,
          JSON.stringify({ boostId, decision: input.decision, nextStatus }),
        ]
      );
      await pool.query(
        `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'moderation',$3,$4)`,
        [
          `alt-${crypto.randomUUID().slice(0, 8)}`,
          cur.owner_user_id,
          `Boost request ${input.decision === 'APPROVE' ? 'approved for payment' : input.decision === 'REQUEST_CHANGES' ? 'needs changes' : 'rejected'}`,
          `${cur.package_name_snapshot}: ${cleanReason}`,
        ]
      );
      return mapBoost(upd.rows[0]);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'promotions.manage')) {
      throw new AppError('Forbidden: requires promotions.manage permission to review boosts.', 403);
    }
    const s = slice(db);
    const boost = s.boostRequests.find((b) => b.id === boostId);
    if (!boost) throw new AppError('Boost request not found.', 404);
    if (!['PENDING_REVIEW', 'CHANGES_REQUESTED'].includes(boost.status)) {
      throw new AppError('Only pending or change-requested boosts can be reviewed.', 400);
    }
    const now = new Date().toISOString();
    boost.status =
      input.decision === 'APPROVE'
        ? 'APPROVED_AWAITING_PAYMENT'
        : input.decision === 'REQUEST_CHANGES'
          ? 'CHANGES_REQUESTED'
          : 'REJECTED';
    boost.adminNote = cleanReason;
    boost.reviewedBy = actor.id;
    boost.reviewedAt = now;
    if (input.decision === 'APPROVE' && !boost.paymentOrderRef) {
      boost.paymentOrderRef = `bst_${boost.id}`;
    }
    boost.updatedAt = now;

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'boost_reviewed',
      targetListingId: boost.targetType === 'LISTING' ? boost.targetId : null,
      targetUserId: boost.ownerUserId,
      reportId: null,
      reason: cleanReason,
      metadata: { boostId, decision: input.decision },
      createdAt: now,
    });
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: boost.ownerUserId,
      type: 'moderation',
      title: `Boost request ${input.decision === 'APPROVE' ? 'approved for payment' : input.decision === 'REQUEST_CHANGES' ? 'needs changes' : 'rejected'}`,
      body: `${boost.packageNameSnapshot}: ${cleanReason}`,
      listingId: boost.targetType === 'LISTING' ? boost.targetId : null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    writeLocalDb(db);
    return boost;
  },

  async resubmitAfterChanges(userId: string | null, boostId: string): Promise<BoostRequest> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const upd = await pool.query(
        `update public.boost_requests
         set status = 'PENDING_REVIEW', updated_at = now()
         where id = $1::text and owner_user_id = $2::text and status = 'CHANGES_REQUESTED'
         returning *`,
        [boostId, user.id]
      );
      if (!upd.rows[0]) throw new AppError('Boost request cannot be resubmitted.', 400);
      return mapBoost(upd.rows[0]);
    }
    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const boost = s.boostRequests.find((b) => b.id === boostId && b.ownerUserId === user.id);
    if (!boost || boost.status !== 'CHANGES_REQUESTED') {
      throw new AppError('Boost request cannot be resubmitted.', 400);
    }
    boost.status = 'PENDING_REVIEW';
    boost.updatedAt = new Date().toISOString();
    writeLocalDb(db);
    return boost;
  },

  async initiateBoostPayment(userId: string | null, boostId: string, appUrl?: string) {
    const provider = resolveActivePaymentProviderName();
    if (
      process.env.NODE_ENV === 'production' &&
      provider === 'sandbox_mock' &&
      process.env.MARKETLY_BOOST_PAYMENT_PROVIDER !== 'sandbox_mock'
    ) {
      throw new AppError(
        'Live payment gateway is not configured yet. Configure STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (or enable sandbox_mock with MARKETLY_PAYMENT_WEBHOOK_SECRET in staging).',
        503
      );
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const res = await pool.query('select * from public.boost_requests where id = $1::text limit 1', [boostId]);
      const row = res.rows[0];
      if (!row) throw new AppError('Boost request not found.', 404);
      if (row.owner_user_id !== user.id) throw new AppError('Forbidden.', 403);
      if (!['APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING'].includes(row.status)) {
        throw new AppError('Boost request must be approved before payment.', 400);
      }
      const orderRef = row.payment_order_ref || `bst_${row.id}`;
      const upd = await pool.query(
        `update public.boost_requests
         set status = 'PAYMENT_PENDING', payment_provider = $2::text, payment_order_ref = $3::text, updated_at = now()
         where id = $1::text returning *`,
        [row.id, provider, orderRef]
      );
      const boost = mapBoost(upd.rows[0]);
      if (provider === 'stripe') {
        const stripeSession = await createStripeCheckoutSession({
          boostId: boost.id,
          orderRef,
          productName: `Marketly ${boost.packageNameSnapshot} (${boost.agreedDurationDays}d)`,
          description: `Promoted placement for ${boost.targetType} (${boost.targetId})`,
          amountNgn: boost.agreedPriceNgn,
          currency: boost.currency,
          customerEmail: user.email,
          targetType: boost.targetType,
          targetId: boost.targetId,
          appUrl,
        });
        return {
          boost,
          orderRef,
          amountNgn: boost.agreedPriceNgn,
          currency: 'NGN',
          provider,
          checkoutUrl: stripeSession.checkoutUrl,
          stripeSessionId: stripeSession.sessionId,
          sandboxSignature: null,
        };
      }
      const sandboxSignature =
        provider === 'sandbox_mock'
          ? SandboxMockPaymentProvider.signSandboxPayload(
              JSON.stringify({
                boostId: boost.id,
                orderRef,
                amountNgn: boost.agreedPriceNgn,
                currency: 'NGN',
              })
            )
          : null;
      return {
        boost,
        orderRef,
        amountNgn: boost.agreedPriceNgn,
        currency: 'NGN',
        provider,
        checkoutUrl: null,
        stripeSessionId: null,
        sandboxSignature,
      };
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const boost = s.boostRequests.find((b) => b.id === boostId);
    if (!boost) throw new AppError('Boost request not found.', 404);
    if (boost.ownerUserId !== user.id) throw new AppError('Forbidden.', 403);
    if (!['APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING'].includes(boost.status)) {
      throw new AppError('Boost request must be approved before payment.', 400);
    }
    const orderRef = boost.paymentOrderRef || `bst_${boost.id}`;
    boost.status = 'PAYMENT_PENDING';
    boost.paymentProvider = provider;
    boost.paymentOrderRef = orderRef;
    boost.updatedAt = new Date().toISOString();
    writeLocalDb(db);
    if (provider === 'stripe') {
      const stripeSession = await createStripeCheckoutSession({
        boostId: boost.id,
        orderRef,
        productName: `Marketly ${boost.packageNameSnapshot} (${boost.agreedDurationDays}d)`,
        description: `Promoted placement for ${boost.targetType} (${boost.targetId})`,
        amountNgn: boost.agreedPriceNgn,
        currency: boost.currency,
        customerEmail: user.email,
        targetType: boost.targetType,
        targetId: boost.targetId,
        appUrl,
      });
      return {
        boost,
        orderRef,
        amountNgn: boost.agreedPriceNgn,
        currency: 'NGN',
        provider,
        checkoutUrl: stripeSession.checkoutUrl,
        stripeSessionId: stripeSession.sessionId,
        sandboxSignature: null,
      };
    }
    const sandboxSignature =
      provider === 'sandbox_mock'
        ? SandboxMockPaymentProvider.signSandboxPayload(
            JSON.stringify({
              boostId: boost.id,
              orderRef,
              amountNgn: boost.agreedPriceNgn,
              currency: 'NGN',
            })
          )
        : null;
    return {
      boost,
      orderRef,
      amountNgn: boost.agreedPriceNgn,
      currency: 'NGN',
      provider,
      checkoutUrl: null,
      stripeSessionId: null,
      sandboxSignature,
    };
  },

  /**
   * Server-side verification for a Stripe Checkout return session_id via Stripe REST API.
   */
  async verifyStripeBoostSession(
    userId: string | null,
    boostId: string,
    sessionId: string
  ): Promise<{ boost: BoostRequest; duplicateIgnored: boolean }> {
    const existing = await this.getBoostForOwner(userId, boostId);
    const session = await retrieveStripeCheckoutSession(sessionId);

    if (session.payment_status !== 'paid') {
      throw new AppError('Stripe Checkout session has not been paid yet.', 400);
    }
    if (session.metadata?.boostId && session.metadata.boostId !== boostId) {
      throw new AppError('Stripe Checkout session does not belong to this boost.', 400);
    }

    const paidAmountNgn = Math.round((session.amount_total ?? 0) / 100);
    const paidCurrency = (session.currency || 'NGN').toUpperCase();
    const resolvedOrderRef =
      session.metadata?.orderRef || session.client_reference_id || existing.paymentOrderRef || `bst_${boostId}`;

    return this.verifyBoostPayment({
      boostId,
      orderRef: resolvedOrderRef,
      amountNgn: paidAmountNgn,
      currency: paidCurrency,
      idempotencyKey: `stripe_cs_${session.id}`,
      provider: 'stripe',
      verifiedViaProviderApi: true,
      actorUserId: userId,
    });
  },

  async getBoostForOwner(userId: string | null, boostId: string): Promise<BoostRequest> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const res = await pool.query('select * from public.boost_requests where id = $1::text limit 1', [boostId]);
      const row = res.rows[0];
      if (!row) throw new AppError('Boost request not found.', 404);
      if (row.owner_user_id !== user.id) throw new AppError('Forbidden.', 403);
      return mapBoost(row);
    }
    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const boost = slice(db).boostRequests.find((b) => b.id === boostId);
    if (!boost) throw new AppError('Boost request not found.', 404);
    if (boost.ownerUserId !== user.id) throw new AppError('Forbidden.', 403);
    return boost;
  },

  /**
   * Server-side payment verification & idempotent boost activation/scheduling.
   * Repeated payment events never double-charge or extend active/completed durations.
   */
  async verifyBoostPayment(input: {
    boostId: string;
    orderRef: string;
    amountNgn: number;
    currency: string;
    idempotencyKey: string;
    provider?: string;
    rawSignedBody?: string;
    signatureHeader?: string | null;
    verifiedViaProviderApi?: boolean;
    actorUserId?: string | null;
  }): Promise<{ boost: BoostRequest; duplicateIgnored: boolean }> {
    const provider = input.provider || resolveActivePaymentProviderName();
    if (
      process.env.NODE_ENV === 'production' &&
      provider === 'sandbox_mock' &&
      process.env.MARKETLY_BOOST_PAYMENT_PROVIDER !== 'sandbox_mock'
    ) {
      throw new AppError('Sandbox payment verification is disabled in production without explicit opt-in.', 403);
    }
    const mustVerifySignature =
      !input.verifiedViaProviderApi &&
      (process.env.NODE_ENV === 'production' ||
        provider === 'stripe' ||
        input.rawSignedBody !== undefined ||
        Boolean(input.signatureHeader));
    if (mustVerifySignature) {
      if (!input.rawSignedBody || !input.signatureHeader) {
        throw new AppError('Signed payment payload and webhook signature are required.', 401);
      }
      if (provider === 'stripe') {
        if (!process.env.STRIPE_WEBHOOK_SECRET?.trim()) {
          throw new AppError('STRIPE_WEBHOOK_SECRET is required to verify Stripe webhooks.', 401);
        }
        if (!verifyStripeWebhookSignature(input.rawSignedBody, input.signatureHeader)) {
          throw new AppError('Invalid Stripe webhook signature.', 401);
        }
      } else if (provider === 'sandbox_mock') {
        if (!SandboxMockPaymentProvider.verifyWebhookSignature(input.rawSignedBody, input.signatureHeader)) {
          throw new AppError('Invalid payment webhook signature.', 401);
        }
      } else if (provider === 'paystack') {
        const paystackKey = process.env.PAYSTACK_SECRET_KEY;
        if (!paystackKey) {
          throw new AppError('Paystack secret/signature missing for webhook verification.', 401);
        }
        const expected = crypto.createHmac('sha512', paystackKey).update(input.rawSignedBody).digest('hex');
        const a = Buffer.from(input.signatureHeader.trim());
        const b = Buffer.from(expected);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          throw new AppError('Invalid Paystack webhook signature.', 401);
        }
      }
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const client = await pool.connect();
      try {
        await client.query('begin');
        // Check idempotency key inside transaction
        const existingEvt = await client.query(
          'select boost_id from public.boost_payment_events where idempotency_key = $1::text limit 1',
          [input.idempotencyKey]
        );
        const bRes = await client.query('select * from public.boost_requests where id = $1::text for update', [
          input.boostId,
        ]);
        const cur = bRes.rows[0];
        if (!cur) throw new AppError('Boost request not found.', 404);
        if (input.actorUserId && cur.owner_user_id !== input.actorUserId) {
          throw new AppError('Forbidden.', 403);
        }

        if (existingEvt.rowCount && existingEvt.rowCount > 0) {
          await client.query('commit');
          return { boost: mapBoost(cur), duplicateIgnored: true };
        }

        if (
          input.orderRef !== (cur.payment_order_ref || `bst_${cur.id}`) ||
          Number(input.amountNgn) !== Number(cur.agreed_price_ngn) ||
          input.currency.toUpperCase() !== String(cur.currency || 'NGN').toUpperCase()
        ) {
          await client.query(
            `insert into public.boost_payment_events (id, boost_id, idempotency_key, order_ref, provider, amount_ngn, currency, status, payload)
             values ($1,$2,$3,$4,$5,$6,$7,'REJECTED',$8::jsonb)`,
            [
              `bpe-${crypto.randomUUID().slice(0, 8)}`,
              cur.id,
              input.idempotencyKey,
              input.orderRef,
              provider,
              Math.round(input.amountNgn),
              input.currency.toUpperCase(),
              JSON.stringify({ expectedRef: cur.payment_order_ref, expectedAmount: cur.agreed_price_ngn }),
            ]
          );
          await client.query('commit');
          throw new AppError('Payment amount, currency, or order reference mismatch.', 400);
        }

        // If already paid / active / scheduled / paused / expired, ignore repeat event idempotently
        if (['SCHEDULED', 'ACTIVE', 'PAUSED', 'EXPIRED', 'ENDED'].includes(cur.status)) {
          await client.query(
            `insert into public.boost_payment_events (id, boost_id, idempotency_key, order_ref, provider, amount_ngn, currency, status)
             values ($1,$2,$3,$4,$5,$6,$7,'DUPLICATE_IGNORED')`,
            [
              `bpe-${crypto.randomUUID().slice(0, 8)}`,
              cur.id,
              input.idempotencyKey,
              input.orderRef,
              provider,
              Math.round(input.amountNgn),
              input.currency.toUpperCase(),
            ]
          );
          await client.query('commit');
          return { boost: mapBoost(cur), duplicateIgnored: true };
        }

        if (!['APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING'].includes(cur.status)) {
          throw new AppError(`Cannot pay for boost in ${cur.status} status.`, 400);
        }

        const nowMs = Date.now();
        let startMs = cur.preferred_start_at ? Math.max(nowMs, new Date(cur.preferred_start_at).getTime()) : nowMs;
        if (Number(cur.agreed_carousel_days) > 0) {
          const [plcRes, spotRes] = await Promise.all([
            client.query("select max_visible_ads from public.ad_placements where slug = 'homepage_featured_listings'"),
            client.query(
              `select started_at, carousel_ends_at from public.boost_requests
               where status in ('ACTIVE', 'SCHEDULED') and agreed_carousel_days > 0 and id <> $1::text`,
              [cur.id]
            ),
          ]);
          const avail = computeSpotlightAvailabilityDate(
            Number(plcRes.rows[0]?.max_visible_ads ?? 4),
            spotRes.rows.map((r) => ({
              startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
              carouselEndsAt: r.carousel_ends_at ? new Date(r.carousel_ends_at).toISOString() : null,
            })),
            new Date(startMs).toISOString()
          );
          startMs = Math.max(startMs, Date.parse(avail.availableFromIso));
        }

        const nextStatus = startMs > nowMs + 60_000 ? 'SCHEDULED' : 'ACTIVE';
        const startsIso = new Date(startMs).toISOString();
        const endsIso = new Date(startMs + Number(cur.agreed_duration_days) * 86_400_000).toISOString();
        const carouselEndsIso =
          Number(cur.agreed_carousel_days) > 0
            ? new Date(startMs + Number(cur.agreed_carousel_days) * 86_400_000).toISOString()
            : null;

        await client.query(
          `insert into public.boost_payment_events (id, boost_id, idempotency_key, order_ref, provider, amount_ngn, currency, status)
           values ($1,$2,$3,$4,$5,$6,$7,'VERIFIED')`,
          [
            `bpe-${crypto.randomUUID().slice(0, 8)}`,
            cur.id,
            input.idempotencyKey,
            input.orderRef,
            provider,
            Math.round(input.amountNgn),
            input.currency.toUpperCase(),
          ]
        );

        const upd = await client.query(
          `update public.boost_requests
           set status = $2::text,
               payment_provider = $3::text,
               payment_order_ref = $4::text,
               payment_verified_at = now(),
               started_at = $5::timestamptz,
               ends_at = $6::timestamptz,
               carousel_ends_at = $7::timestamptz,
               updated_at = now()
           where id = $1::text
           returning *`,
          [cur.id, nextStatus, provider, input.orderRef, startsIso, endsIso, carouselEndsIso]
        );

        if (nextStatus === 'ACTIVE' && cur.target_type === 'LISTING') {
          await client.query(
            `update public.listings
             set is_promoted = true, promoted_until = $2::timestamptz, updated_at = now()
             where id = $1::text and status = 'active'`,
            [cur.target_id, endsIso]
          );
        }

        await client.query(
          `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'payment_update',$3,$4)`,
          [
            `alt-${crypto.randomUUID().slice(0, 8)}`,
            cur.owner_user_id,
            `Boost ${nextStatus === 'ACTIVE' ? 'activated' : 'scheduled'}`,
            `${cur.package_name_snapshot} payment of ₦${Number(cur.agreed_price_ngn).toLocaleString('en-NG')} verified.`,
          ]
        );

        await client.query('commit');
        return { boost: mapBoost(upd.rows[0]), duplicateIgnored: false };
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const s = slice(db);
    const boost = s.boostRequests.find((b) => b.id === input.boostId);
    if (!boost) throw new AppError('Boost request not found.', 404);
    if (input.actorUserId && boost.ownerUserId !== input.actorUserId) {
      throw new AppError('Forbidden.', 403);
    }

    const seenKey = s.boostPaymentEvents.some((e) => e.idempotencyKey === input.idempotencyKey);
    if (seenKey) {
      return { boost, duplicateIgnored: true };
    }

    const expectedRef = boost.paymentOrderRef || `bst_${boost.id}`;
    if (
      input.orderRef !== expectedRef ||
      Number(input.amountNgn) !== Number(boost.agreedPriceNgn) ||
      input.currency.toUpperCase() !== boost.currency.toUpperCase()
    ) {
      s.boostPaymentEvents.unshift({
        id: `bpe-${crypto.randomUUID().slice(0, 8)}`,
        boostId: boost.id,
        idempotencyKey: input.idempotencyKey,
        orderRef: input.orderRef,
        provider,
        amountNgn: Math.round(input.amountNgn),
        currency: input.currency.toUpperCase(),
        status: 'REJECTED',
        payload: { expectedRef, expectedAmount: boost.agreedPriceNgn },
        createdAt: new Date().toISOString(),
      });
      writeLocalDb(db);
      throw new AppError('Payment amount, currency, or order reference mismatch.', 400);
    }

    if (['SCHEDULED', 'ACTIVE', 'PAUSED', 'EXPIRED', 'ENDED'].includes(boost.status)) {
      s.boostPaymentEvents.unshift({
        id: `bpe-${crypto.randomUUID().slice(0, 8)}`,
        boostId: boost.id,
        idempotencyKey: input.idempotencyKey,
        orderRef: input.orderRef,
        provider,
        amountNgn: Math.round(input.amountNgn),
        currency: input.currency.toUpperCase(),
        status: 'DUPLICATE_IGNORED',
        payload: {},
        createdAt: new Date().toISOString(),
      });
      writeLocalDb(db);
      return { boost, duplicateIgnored: true };
    }

    if (!['APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING'].includes(boost.status)) {
      throw new AppError(`Cannot pay for boost in ${boost.status} status.`, 400);
    }

    const nowMs = Date.now();
    let startMs = boost.preferredStartAt ? Math.max(nowMs, Date.parse(boost.preferredStartAt)) : nowMs;
    if (boost.agreedCarouselDays > 0) {
      const plc = s.adPlacements.find((p) => p.slug === 'homepage_featured_listings');
      const avail = computeSpotlightAvailabilityDate(
        plc?.maxVisibleAds ?? 4,
        s.boostRequests.filter(
          (b) => b.id !== boost.id && (b.status === 'ACTIVE' || b.status === 'SCHEDULED') && b.agreedCarouselDays > 0
        ),
        new Date(startMs).toISOString()
      );
      startMs = Math.max(startMs, Date.parse(avail.availableFromIso));
    }

    const nextStatus = startMs > nowMs + 60_000 ? 'SCHEDULED' : 'ACTIVE';
    const startsIso = new Date(startMs).toISOString();
    const endsIso = new Date(startMs + boost.agreedDurationDays * 86_400_000).toISOString();
    const carouselEndsIso =
      boost.agreedCarouselDays > 0
        ? new Date(startMs + boost.agreedCarouselDays * 86_400_000).toISOString()
        : null;

    s.boostPaymentEvents.unshift({
      id: `bpe-${crypto.randomUUID().slice(0, 8)}`,
      boostId: boost.id,
      idempotencyKey: input.idempotencyKey,
      orderRef: input.orderRef,
      provider,
      amountNgn: Math.round(input.amountNgn),
      currency: input.currency.toUpperCase(),
      status: 'VERIFIED',
      payload: {},
      createdAt: new Date(nowMs).toISOString(),
    });

    boost.status = nextStatus;
    boost.paymentProvider = provider;
    boost.paymentOrderRef = input.orderRef;
    boost.paymentVerifiedAt = new Date(nowMs).toISOString();
    boost.startedAt = startsIso;
    boost.endsAt = endsIso;
    boost.carouselEndsAt = carouselEndsIso;
    boost.updatedAt = new Date(nowMs).toISOString();

    if (nextStatus === 'ACTIVE' && boost.targetType === 'LISTING') {
      const l = db.listings.find((x) => x.id === boost.targetId);
      if (l && l.status === 'active') {
        l.isPromoted = true;
        l.promotedUntil = endsIso;
      }
    }

    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: boost.ownerUserId,
      type: 'payment_update' as never,
      title: `Boost ${nextStatus === 'ACTIVE' ? 'activated' : 'scheduled'}`,
      body: `${boost.packageNameSnapshot} payment of ₦${boost.agreedPriceNgn.toLocaleString('en-NG')} verified.`,
      listingId: boost.targetType === 'LISTING' ? boost.targetId : null,
      savedSearchId: null,
      isRead: false,
      createdAt: new Date(nowMs).toISOString(),
    });
    writeLocalDb(db);
    return { boost, duplicateIgnored: false };
  },

  /**
   * Synchronizes boost clocks when the underlying post undergoes review pause, resume, or terminal completion.
   */
  syncLocalBoostsOnTargetChange(
    db: LocalDatabase,
    targetType: BoostTargetType,
    targetId: string,
    mode: 'PAUSE_REVIEW' | 'RESUME_ACTIVE' | 'STOP_TERMINAL',
    reason = ''
  ): void {
    const s = slice(db);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    for (const boost of s.boostRequests) {
      if (boost.targetType !== targetType || boost.targetId !== targetId) continue;

      if (mode === 'PAUSE_REVIEW' && (boost.status === 'ACTIVE' || boost.status === 'SCHEDULED')) {
        const endMs = boost.endsAt ? Date.parse(boost.endsAt) : nowMs;
        const cEndMs = boost.carouselEndsAt ? Date.parse(boost.carouselEndsAt) : null;
        boost.remainingSeconds = Math.max(60, Math.ceil((endMs - nowMs) / 1000));
        boost.carouselRemainingSeconds =
          cEndMs && cEndMs > nowMs ? Math.max(60, Math.ceil((cEndMs - nowMs) / 1000)) : 0;
        boost.status = 'PAUSED';
        boost.pausedReason = reason || 'Paused while post edit undergoes review.';
        boost.updatedAt = nowIso;
        if (targetType === 'LISTING') {
          const l = db.listings.find((x) => x.id === targetId);
          if (l) l.isPromoted = false;
        }
      } else if (mode === 'RESUME_ACTIVE' && boost.status === 'PAUSED') {
        const remSec = boost.remainingSeconds ?? boost.agreedDurationDays * 86_400;
        const cRemSec = boost.carouselRemainingSeconds ?? 0;
        boost.endsAt = new Date(nowMs + remSec * 1000).toISOString();
        boost.carouselEndsAt = cRemSec > 0 ? new Date(nowMs + cRemSec * 1000).toISOString() : null;
        boost.remainingSeconds = null;
        boost.carouselRemainingSeconds = null;
        boost.pausedReason = '';
        boost.status = 'ACTIVE';
        boost.updatedAt = nowIso;
        if (targetType === 'LISTING') {
          const l = db.listings.find((x) => x.id === targetId);
          if (l && l.status === 'active') {
            l.isPromoted = true;
            l.promotedUntil = boost.endsAt;
          }
        }
      } else if (
        mode === 'STOP_TERMINAL' &&
        ['PENDING_REVIEW', 'CHANGES_REQUESTED', 'APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(
          boost.status
        )
      ) {
        boost.status = 'ENDED';
        boost.pausedReason = reason || 'Stopped because post is no longer open/active.';
        boost.updatedAt = nowIso;
        if (targetType === 'LISTING') {
          const l = db.listings.find((x) => x.id === targetId);
          if (l) {
            l.isPromoted = false;
            l.promotedUntil = null;
          }
        }
      }
    }
  },

  async syncPostgresBoostsOnTargetChange(
    pool: import('pg').Pool,
    targetType: BoostTargetType,
    targetId: string,
    mode: 'PAUSE_REVIEW' | 'RESUME_ACTIVE' | 'STOP_TERMINAL',
    reason = ''
  ): Promise<void> {
    const res = await pool.query(
      'select * from public.boost_requests where target_type = $1::text and target_id = $2::text',
      [targetType, targetId]
    );
    const nowMs = Date.now();
    for (const r of res.rows) {
      if (mode === 'PAUSE_REVIEW' && (r.status === 'ACTIVE' || r.status === 'SCHEDULED')) {
        const endMs = r.ends_at ? new Date(r.ends_at).getTime() : nowMs;
        const cEndMs = r.carousel_ends_at ? new Date(r.carousel_ends_at).getTime() : null;
        const remSec = Math.max(60, Math.ceil((endMs - nowMs) / 1000));
        const cRemSec = cEndMs && cEndMs > nowMs ? Math.max(60, Math.ceil((cEndMs - nowMs) / 1000)) : 0;
        await pool.query(
          `update public.boost_requests
           set status = 'PAUSED', remaining_seconds = $2, carousel_remaining_seconds = $3,
               paused_reason = $4, updated_at = now()
           where id = $1::text`,
          [r.id, remSec, cRemSec, reason || 'Paused while post edit undergoes review.']
        );
        if (targetType === 'LISTING') {
          await pool.query('update public.listings set is_promoted = false where id = $1::text', [targetId]);
        }
      } else if (mode === 'RESUME_ACTIVE' && r.status === 'PAUSED') {
        const remSec = r.remaining_seconds != null ? Number(r.remaining_seconds) : Number(r.agreed_duration_days) * 86_400;
        const cRemSec = r.carousel_remaining_seconds != null ? Number(r.carousel_remaining_seconds) : 0;
        const endsIso = new Date(nowMs + remSec * 1000).toISOString();
        const cEndsIso = cRemSec > 0 ? new Date(nowMs + cRemSec * 1000).toISOString() : null;
        await pool.query(
          `update public.boost_requests
           set status = 'ACTIVE', ends_at = $2::timestamptz, carousel_ends_at = $3::timestamptz,
               remaining_seconds = null, carousel_remaining_seconds = null, paused_reason = '', updated_at = now()
           where id = $1::text`,
          [r.id, endsIso, cEndsIso]
        );
        if (targetType === 'LISTING') {
          await pool.query(
            "update public.listings set is_promoted = true, promoted_until = $2::timestamptz where id = $1::text and status = 'active'",
            [targetId, endsIso]
          );
        }
      } else if (
        mode === 'STOP_TERMINAL' &&
        ['PENDING_REVIEW', 'CHANGES_REQUESTED', 'APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(
          r.status
        )
      ) {
        await pool.query(
          `update public.boost_requests set status = 'ENDED', paused_reason = $2, updated_at = now() where id = $1::text`,
          [r.id, reason || 'Stopped because post is no longer open/active.']
        );
        if (targetType === 'LISTING') {
          await pool.query(
            'update public.listings set is_promoted = false, promoted_until = null where id = $1::text',
            [targetId]
          );
        }
      }
    }
  },

  async listOwnerBoosts(userId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      await syncTimeTransitionsPostgres(pool);
      const res = await pool.query(
        'select * from public.boost_requests where owner_user_id = $1::text order by created_at desc',
        [user.id]
      );
      const boosts = res.rows.map(mapBoost);
      const targetIds = boosts.map((b) => b.targetId);
      let shareStats: Record<string, { shareTaps: number; sharedVisits: number }> = {};
      if (targetIds.length > 0) {
        const sRes = await pool.query(
          `select entity_id, event_kind, count(*)::int as cnt
           from public.ad_and_share_events
           where entity_id = any($1::text[]) and event_kind in ('SHARE_TAP', 'SHARED_VISIT')
           group by entity_id, event_kind`,
          [targetIds]
        );
        shareStats = sRes.rows.reduce<Record<string, { shareTaps: number; sharedVisits: number }>>((acc, r) => {
          acc[r.entity_id] ??= { shareTaps: 0, sharedVisits: 0 };
          if (r.event_kind === 'SHARE_TAP') acc[r.entity_id].shareTaps += Number(r.cnt);
          if (r.event_kind === 'SHARED_VISIT') acc[r.entity_id].sharedVisits += Number(r.cnt);
          return acc;
        }, {});
      }
      return { boosts, shareStats };
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    if (await syncTimeTransitionsLocal(db)) writeLocalDb(db);
    const s = slice(db);
    const boosts = s.boostRequests.filter((b) => b.ownerUserId === user.id);
    const shareStats: Record<string, { shareTaps: number; sharedVisits: number }> = {};
    for (const evt of s.adAndShareEvents) {
      if (evt.eventKind === 'SHARE_TAP' || evt.eventKind === 'SHARED_VISIT') {
        shareStats[evt.entityId] ??= { shareTaps: 0, sharedVisits: 0 };
        if (evt.eventKind === 'SHARE_TAP') shareStats[evt.entityId].shareTaps += 1;
        else shareStats[evt.entityId].sharedVisits += 1;
      }
    }
    return { boosts, shareStats };
  },

  async getAdminDashboard(actorId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      const role = normalizeRole(actor.role);
      const canReviewBoosts = hasPermission(role, 'promotions.manage');
      const canManageAds = hasPermission(role, 'settings.manage');
      if (!canReviewBoosts && !canManageAds) {
        throw new AppError('Forbidden: requires promotions.manage or settings.manage permission.', 403);
      }
      await syncTimeTransitionsPostgres(pool);
      const [plcRes, campRes, pkgRes, bstRes, shareRes] = await Promise.all([
        pool.query('select * from public.ad_placements order by id asc'),
        pool.query('select * from public.ad_campaigns order by created_at desc'),
        pool.query('select * from public.boost_packages order by sort_order asc'),
        pool.query(
          `select b.*, p.full_name as owner_name
           from public.boost_requests b
           join public.profiles p on p.id = b.owner_user_id
           order by b.created_at desc`
        ),
        pool.query(
          `select event_kind, channel, count(*)::int as cnt
           from public.ad_and_share_events
           where event_kind in ('SHARE_TAP', 'SHARED_VISIT')
           group by event_kind, channel`
        ),
      ]);
      return {
        permissions: { canReviewBoosts, canManageAds },
        placements: plcRes.rows.map(mapPlacement),
        campaigns: campRes.rows.map(mapCampaign),
        packages: pkgRes.rows.map(mapPackage),
        boosts: bstRes.rows.map(mapBoost),
        shareSummary: shareRes.rows,
      };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    const role = normalizeRole(actor.role);
    const canReviewBoosts = hasPermission(role, 'promotions.manage');
    const canManageAds = hasPermission(role, 'settings.manage');
    if (!canReviewBoosts && !canManageAds) {
      throw new AppError('Forbidden: requires promotions.manage or settings.manage permission.', 403);
    }
    if (await syncTimeTransitionsLocal(db)) writeLocalDb(db);
    const s = slice(db);
    const counts = new Map<string, { event_kind: string; channel: string; cnt: number }>();
    for (const evt of s.adAndShareEvents) {
      if (evt.eventKind !== 'SHARE_TAP' && evt.eventKind !== 'SHARED_VISIT') continue;
      const k = `${evt.eventKind}|${evt.channel}`;
      const existing = counts.get(k) ?? { event_kind: evt.eventKind, channel: evt.channel, cnt: 0 };
      existing.cnt += 1;
      counts.set(k, existing);
    }
    return {
      permissions: { canReviewBoosts, canManageAds },
      placements: s.adPlacements,
      campaigns: s.adCampaigns,
      packages: [...s.boostPackages].sort((a, b) => a.sortOrder - b.sortOrder),
      boosts: s.boostRequests.map((b) => ({
        ...b,
        ownerName: db.profiles.find((p) => p.id === b.ownerUserId)?.fullName,
      })),
      shareSummary: Array.from(counts.values()),
    };
  },

  /**
   * Public ad server for website placements, returning placements config, eligible display/video campaigns,
   * and deduplicated boosted target IDs matching the surface filters.
   */
  async resolvePublicPlacements(input: {
    surface: 'homepage' | 'category' | 'buyer_requests' | 'abroad';
    category?: string;
    state?: string;
    originCountry?: string;
    q?: string;
    candidateIds?: string[];
  }) {
    const nowMs = Date.now();
    let placements: AdPlacement[] = [];
    let campaigns: AdCampaign[] = [];
    let boosts: BoostRequest[] = [];

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      await syncTimeTransitionsPostgres(pool);
      const [plcRes, campRes, bstRes] = await Promise.all([
        pool.query('select * from public.ad_placements'),
        pool.query("select * from public.ad_campaigns where status in ('ACTIVE', 'SCHEDULED')"),
        pool.query("select * from public.boost_requests where status = 'ACTIVE'"),
      ]);
      placements = plcRes.rows.map(mapPlacement);
      campaigns = campRes.rows.map(mapCampaign);
      boosts = bstRes.rows.map(mapBoost);
    } else {
      const db = readLocalDb();
      if (await syncTimeTransitionsLocal(db)) writeLocalDb(db);
      const s = slice(db);
      placements = s.adPlacements;
      campaigns = s.adCampaigns;
      boosts = s.boostRequests.filter((b) => b.status === 'ACTIVE');
    }

    const plcMap = Object.fromEntries(placements.map((p) => [p.slug, p])) as Record<
      AdPlacementSlug,
      AdPlacement
    >;

    const eligibleCampaignsFor = (slug: AdPlacementSlug) => {
      const plc = plcMap[slug];
      if (!plc || !plc.isEnabled || plc.maxVisibleAds <= 0) return [];
      const matching = campaigns.filter(
        (c) =>
          c.placementSlug === slug &&
          isCampaignEligibleAt(c, nowMs, {
            category: input.category,
            state: input.state,
            originCountry: input.originCountry,
          })
      );
      return matching.slice(0, plc.maxVisibleAds);
    };

    const candidateSet = input.candidateIds ? new Set(input.candidateIds) : null;
    const activeBoostsByPlacement = (slug: AdPlacementSlug, targetType: BoostTargetType, excludeIds: Set<string>) => {
      const plc = plcMap[slug];
      if (!plc || !plc.isEnabled || plc.maxVisibleAds <= 0) return [];
      const out: BoostRequest[] = [];
      for (const b of boosts) {
        if (b.targetType !== targetType) continue;
        if (!b.agreedPlacements.includes(slug)) continue;
        if (b.endsAt && Date.parse(b.endsAt) <= nowMs) continue;
        if (slug === 'homepage_featured_listings' && b.carouselEndsAt && Date.parse(b.carouselEndsAt) <= nowMs) {
          continue;
        }
        if (candidateSet && !candidateSet.has(b.targetId)) continue;
        if (excludeIds.has(b.targetId)) continue;
        out.push(b);
        excludeIds.add(b.targetId);
        if (out.length >= plc.maxVisibleAds) break;
      }
      return out;
    };

    const seenListingIds = new Set<string>();
    const featuredListingBoosts =
      input.surface === 'homepage' && !input.category && !input.q
        ? activeBoostsByPlacement('homepage_featured_listings', 'LISTING', seenListingIds)
        : [];
    const searchListingBoosts = activeBoostsByPlacement('category_search_results', 'LISTING', seenListingIds);
    const seenBuyerIds = new Set<string>();
    const buyerRequestBoosts =
      input.surface === 'buyer_requests'
        ? activeBoostsByPlacement('buyer_requests', 'BUYER_REQUEST', seenBuyerIds)
        : [];
    const seenAbroadIds = new Set<string>();
    const abroadRequestBoosts =
      input.surface === 'abroad'
        ? activeBoostsByPlacement('request_from_abroad', 'ABROAD_REQUEST', seenAbroadIds)
        : [];

    return {
      placements: plcMap,
      banners: {
        homepage_sponsor_banner: eligibleCampaignsFor('homepage_sponsor_banner'),
        category_sponsor_banner: input.category ? eligibleCampaignsFor('category_sponsor_banner') : [],
        request_from_abroad: eligibleCampaignsFor('request_from_abroad'),
        buyer_requests: eligibleCampaignsFor('buyer_requests'),
      },
      videoSponsor: eligibleCampaignsFor('video_sponsor')[0] ?? null,
      boosts: {
        featuredListingBoosts,
        searchListingBoosts,
        buyerRequestBoosts,
        abroadRequestBoosts,
      },
    };
  },

  async trackEvent(input: {
    eventKind: AdShareEventKind;
    entityType: string;
    entityId: string;
    placementSlug?: string;
    channel?: string;
    actorId?: string | null;
  }) {
    const cleanChannel = (input.channel || '').slice(0, 48);
    const cleanPlacement = (input.placementSlug || '').slice(0, 64);
    const id = `ase-${crypto.randomUUID().slice(0, 8)}`;

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      await pool.query(
        `insert into public.ad_and_share_events (id, event_kind, entity_type, entity_id, placement_slug, channel, actor_id)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, input.eventKind, input.entityType, input.entityId, cleanPlacement, cleanChannel, input.actorId ?? null]
      );
      if (input.eventKind === 'CAMPAIGN_IMPRESSION') {
        await pool.query('update public.ad_campaigns set impressions_count = impressions_count + 1 where id = $1::text', [
          input.entityId,
        ]);
      } else if (input.eventKind === 'CAMPAIGN_CLICK') {
        await pool.query('update public.ad_campaigns set clicks_count = clicks_count + 1 where id = $1::text', [
          input.entityId,
        ]);
      } else if (input.eventKind === 'CAMPAIGN_VIDEO_PLAY') {
        await pool.query('update public.ad_campaigns set video_plays_count = video_plays_count + 1 where id = $1::text', [
          input.entityId,
        ]);
      } else if (input.eventKind === 'BOOST_IMPRESSION') {
        await pool.query('update public.boost_requests set impressions_count = impressions_count + 1 where id = $1::text', [
          input.entityId,
        ]);
      } else if (input.eventKind === 'BOOST_OPEN') {
        await pool.query('update public.boost_requests set opens_count = opens_count + 1 where id = $1::text', [
          input.entityId,
        ]);
      } else if (input.eventKind === 'BOOST_ENQUIRY') {
        await pool.query('update public.boost_requests set enquiries_count = enquiries_count + 1 where id = $1::text', [
          input.entityId,
        ]);
      }
      return { ok: true, id };
    }

    const db = readLocalDb();
    const s = slice(db);
    s.adAndShareEvents.unshift({
      id,
      eventKind: input.eventKind,
      entityType: input.entityType,
      entityId: input.entityId,
      placementSlug: cleanPlacement,
      channel: cleanChannel,
      actorId: input.actorId ?? null,
      createdAt: new Date().toISOString(),
    });
    if (s.adAndShareEvents.length > 5000) s.adAndShareEvents.length = 5000;

    if (
      input.eventKind === 'CAMPAIGN_IMPRESSION' ||
      input.eventKind === 'CAMPAIGN_CLICK' ||
      input.eventKind === 'CAMPAIGN_VIDEO_PLAY'
    ) {
      const c = s.adCampaigns.find((x) => x.id === input.entityId);
      if (c) {
        if (input.eventKind === 'CAMPAIGN_IMPRESSION') c.impressionsCount += 1;
        if (input.eventKind === 'CAMPAIGN_CLICK') c.clicksCount += 1;
        if (input.eventKind === 'CAMPAIGN_VIDEO_PLAY') c.videoPlaysCount += 1;
      }
    } else if (
      input.eventKind === 'BOOST_IMPRESSION' ||
      input.eventKind === 'BOOST_OPEN' ||
      input.eventKind === 'BOOST_ENQUIRY'
    ) {
      const b = s.boostRequests.find((x) => x.id === input.entityId);
      if (b) {
        if (input.eventKind === 'BOOST_IMPRESSION') b.impressionsCount += 1;
        if (input.eventKind === 'BOOST_OPEN') b.opensCount += 1;
        if (input.eventKind === 'BOOST_ENQUIRY') b.enquiriesCount += 1;
      }
    }
    writeLocalDb(db);
    return { ok: true, id };
  },
};

export function orderWithBoostsAndDedup(
  items: ListingWithSeller[],
  searchBoosts: BoostRequest[],
  excludedListingIds: Set<string>,
  maxVisibleAds: number
): { ordered: Array<{ listing: ListingWithSeller; boost?: BoostRequest }>; cappedCount: number } {
  const activeBoostMap = new Map<string, BoostRequest>();
  for (const b of searchBoosts) {
    if (!excludedListingIds.has(b.targetId)) activeBoostMap.set(b.targetId, b);
  }
  const boosted: Array<{ listing: ListingWithSeller; boost: BoostRequest }> = [];
  const rest: Array<{ listing: ListingWithSeller; boost?: BoostRequest }> = [];

  for (const item of items) {
    if (excludedListingIds.has(item.id)) continue;
    const b = activeBoostMap.get(item.id);
    if (b && boosted.length < maxVisibleAds) {
      boosted.push({ listing: item, boost: b });
    } else {
      rest.push({ listing: item });
    }
  }
  return { ordered: [...boosted, ...rest], cappedCount: boosted.length };
}

export function orderBuyerRequestsWithBoosts(
  requests: BuyerRequest[],
  boosts: BoostRequest[],
  maxVisibleAds: number
): Array<{ request: BuyerRequest; boost?: BoostRequest }> {
  const map = new Map(boosts.map((b) => [b.targetId, b]));
  const top: Array<{ request: BuyerRequest; boost: BoostRequest }> = [];
  const rest: Array<{ request: BuyerRequest }> = [];
  for (const req of requests) {
    const b = map.get(req.id);
    if (b && top.length < maxVisibleAds) {
      top.push({ request: req, boost: b });
    } else {
      rest.push({ request: req });
    }
  }
  return [...top, ...rest];
}
