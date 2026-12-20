import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { getServiceCategoryLabel, type JobStatus, type ServiceCategorySlug, type ServicePricingType } from '@/lib/jobs-services';
import { hasPermission, normalizeRole } from '@/lib/rbac';
import { ensurePostgresReady, requireActivePostgresUser } from '@/lib/server/postgres-store';
import { AppError } from '@/lib/server/errors';
import { isPostgresEnabled } from '@/lib/server/repository';
import type { LocalDatabase } from '@/lib/server/seed-data';
import {
  readLocalDb,
  requireActiveLocalProfile,
  toPublicSeller,
  writeLocalDb,
} from '@/lib/server/store';
import type {
  JobPost,
  JobPostStatus,
  JobQuote,
  JobQuoteMilestone,
  JobStatusHistoryEntry,
  ProviderPortfolioItem,
  ProviderProfile,
  ServiceOffering,
  ServiceReview,
} from '@/lib/types';

export interface LocalJobsServicesSlice {
  providerProfiles?: ProviderProfile[];
  serviceOfferings?: ServiceOffering[];
  jobPosts?: JobPost[];
  jobQuotes?: JobQuote[];
  jobStatusHistory?: JobStatusHistoryEntry[];
  serviceReviews?: ServiceReview[];
}

function dbSlice(db: LocalDatabase): Required<LocalJobsServicesSlice> {
  const ext = db as LocalDatabase & LocalJobsServicesSlice;
  ext.providerProfiles ??= [];
  ext.serviceOfferings ??= [];
  ext.jobPosts ??= [];
  ext.jobQuotes ??= [];
  ext.jobStatusHistory ??= [];
  ext.serviceReviews ??= [];
  return ext as Required<LocalJobsServicesSlice>;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
}

type DbRow = Record<string, any>;

function mapProviderRow(r: DbRow): ProviderProfile {
  return {
    id: r.id,
    userId: r.user_id,
    slug: r.slug,
    headline: r.headline,
    description: r.description,
    skills: Array.isArray(r.skills) ? r.skills : [],
    categories: Array.isArray(r.categories) ? r.categories : [],
    yearsExperience: Number(r.years_experience ?? 1),
    locationsCovered: Array.isArray(r.locations_covered) ? r.locations_covered : [],
    workMode: r.work_mode,
    availability: r.availability,
    startingPriceNgn: r.starting_price_ngn != null ? Number(r.starting_price_ngn) : null,
    emergencyAvailable: Boolean(r.emergency_available),
    portfolio: Array.isArray(r.portfolio) ? r.portfolio : [],
    qualifications: Array.isArray(r.qualifications) ? r.qualifications : [],
    avgRating: r.avg_rating != null ? Number(Number(r.avg_rating).toFixed(1)) : null,
    reviewCount: Number(r.review_count ?? 0),
    completedJobsCount: Number(r.completed_jobs_count ?? 0),
    isActive: Boolean(r.is_active),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapServiceRow(r: DbRow): ServiceOffering {
  return {
    id: r.id,
    providerId: r.provider_id,
    userId: r.user_id,
    title: r.title,
    description: r.description,
    category: r.category,
    pricingType: r.pricing_type,
    priceNgn: r.price_ngn != null ? Number(r.price_ngn) : null,
    workMode: r.work_mode,
    state: r.state,
    city: r.city,
    locationsCovered: Array.isArray(r.locations_covered) ? r.locations_covered : [],
    isEmergency: Boolean(r.is_emergency),
    photos: Array.isArray(r.photos) ? r.photos : [],
    status: r.status,
    moderationNote: r.moderation_note ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapJobRow(r: DbRow): JobPost {
  return {
    id: r.id,
    customerId: r.customer_id,
    title: r.title,
    description: r.description,
    category: r.category,
    requiredSkills: Array.isArray(r.required_skills) ? r.required_skills : [],
    budgetType: r.budget_type,
    budgetMinNgn: r.budget_min_ngn != null ? Number(r.budget_min_ngn) : null,
    budgetMaxNgn: r.budget_max_ngn != null ? Number(r.budget_max_ngn) : null,
    state: r.state,
    city: r.city,
    area: r.area ?? '',
    workMode: r.work_mode,
    desiredStartDate: r.desired_start_date ?? null,
    quoteDeadline: r.quote_deadline ?? null,
    urgency: r.urgency,
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
    status: r.status as JobPostStatus,
    assignedProviderId: r.assigned_provider_id ?? null,
    acceptedQuoteId: r.accepted_quote_id ?? null,
    moderationNote: r.moderation_note ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    quoteCount: r.quote_count != null ? Number(r.quote_count) : undefined,
  };
}

function mapQuoteRow(r: DbRow): JobQuote {
  return {
    id: r.id,
    jobId: r.job_id,
    providerId: r.provider_id,
    providerUserId: r.provider_user_id,
    priceNgn: Number(r.price_ngn),
    message: r.message,
    estimatedDuration: r.estimated_duration,
    proposedStartDate: r.proposed_start_date ?? null,
    milestones: Array.isArray(r.milestones) ? r.milestones : [],
    expiresAt: r.expires_at ?? null,
    status: r.status,
    revisionNote: r.revision_note ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapServiceReviewRow(r: DbRow): ServiceReview {
  return {
    id: r.id,
    contextType: r.context_type,
    targetUserId: r.target_user_id,
    reviewerId: r.reviewer_id,
    reviewerName: r.reviewer_name ?? undefined,
    reviewerRole: r.reviewer_role,
    jobId: r.job_id ?? null,
    serviceId: r.service_id ?? null,
    rating: Number(r.rating),
    comment: r.comment,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

async function notifyUserPg(
  pool: Pool,
  userId: string,
  type: 'job_match' | 'job_quote' | 'job_status' | 'review_posted' | 'moderation',
  title: string,
  body: string
) {
  await pool.query(
    `insert into public.alerts (id, user_id, type, title, body) values ($1::text, $2::text, $3::text, $4::text, $5::text)`,
    [`alt-${crypto.randomUUID().slice(0, 8)}`, userId, type, title, body]
  );
}

function notifyUserLocal(
  db: LocalDatabase,
  userId: string,
  type: 'job_match' | 'job_quote' | 'job_status' | 'review_posted' | 'moderation',
  title: string,
  body: string
) {
  db.alerts.unshift({
    id: `alt-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    type: type as never,
    title,
    body,
    listingId: null,
    savedSearchId: null,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
}

function computeProviderRatingLocal(db: LocalDatabase, providerUserId: string) {
  const s = dbSlice(db);
  const revs = s.serviceReviews.filter((r) => r.targetUserId === providerUserId);
  if (revs.length === 0) return { avgRating: null, reviewCount: 0 };
  const sum = revs.reduce((acc, r) => acc + r.rating, 0);
  return { avgRating: Number((sum / revs.length).toFixed(1)), reviewCount: revs.length };
}

export interface UpsertProviderInput {
  slug?: string;
  headline: string;
  description: string;
  skills: string[];
  categories: ServiceCategorySlug[];
  yearsExperience: number;
  locationsCovered: string[];
  workMode: 'on_site' | 'remote' | 'both';
  availability: string;
  startingPriceNgn: number | null;
  emergencyAvailable: boolean;
  portfolio?: ProviderPortfolioItem[];
  qualifications?: string[];
  isActive?: boolean;
}

export interface UpsertServiceInput {
  id?: string;
  title: string;
  description: string;
  category: ServiceCategorySlug;
  pricingType: ServicePricingType;
  priceNgn: number | null;
  workMode: 'on_site' | 'remote' | 'both';
  state: string;
  city: string;
  locationsCovered?: string[];
  isEmergency?: boolean;
  photos?: string[];
  status?: 'draft' | 'active' | 'paused';
}

export interface SaveJobInput {
  id?: string;
  title: string;
  description: string;
  category: ServiceCategorySlug;
  requiredSkills: string[];
  budgetType: 'fixed' | 'range' | 'quote';
  budgetMinNgn: number | null;
  budgetMaxNgn: number | null;
  state: string;
  city: string;
  area: string;
  workMode: 'on_site' | 'remote' | 'both';
  desiredStartDate?: string | null;
  quoteDeadline?: string | null;
  urgency: 'low' | 'medium' | 'high' | 'urgent';
  attachments?: string[];
  publish: boolean;
}

export const jobsServicesStore = {
  async upsertProviderProfile(userId: string | null, input: UpsertProviderInput): Promise<ProviderProfile> {
    const cleanSkills = input.skills.map((s) => s.trim()).filter(Boolean).slice(0, 20);
    const cleanLocs = input.locationsCovered.map((s) => s.trim()).filter(Boolean).slice(0, 20);
    const cleanQuals = (input.qualifications ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 15);
    const portfolio = (input.portfolio ?? []).slice(0, 12);

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const existing = await pool.query('select * from public.provider_profiles where user_id = $1::text limit 1', [
        user.id,
      ]);
      const baseSlug = slugify(input.slug?.trim() || user.businessSlug || user.fullName) || user.id;
      const slugTaken = await pool.query(
        'select 1 from public.provider_profiles where slug = $1::text and user_id <> $2::text limit 1',
        [baseSlug, user.id]
      );
      const finalSlug = slugTaken.rowCount ? `${baseSlug}-${user.id.slice(-4)}` : baseSlug;

      if (existing.rows[0]) {
        const res = await pool.query(
          `update public.provider_profiles
           set slug = $2::text, headline = $3::text, description = $4::text, skills = $5::jsonb,
               categories = $6::jsonb, years_experience = $7::int, locations_covered = $8::jsonb,
               work_mode = $9::text, availability = $10::text, starting_price_ngn = $11::bigint,
               emergency_available = $12::boolean, portfolio = $13::jsonb, qualifications = $14::jsonb,
               is_active = $15::boolean, updated_at = now()
           where user_id = $1::text returning *`,
          [
            user.id,
            finalSlug,
            input.headline.trim(),
            input.description.trim(),
            JSON.stringify(cleanSkills),
            JSON.stringify(input.categories),
            input.yearsExperience,
            JSON.stringify(cleanLocs),
            input.workMode,
            input.availability.trim(),
            input.startingPriceNgn,
            input.emergencyAvailable,
            JSON.stringify(portfolio),
            JSON.stringify(cleanQuals),
            input.isActive ?? true,
          ]
        );
        return mapProviderRow(res.rows[0]);
      }

      const id = `prov-${crypto.randomUUID().slice(0, 8)}`;
      const res = await pool.query(
        `insert into public.provider_profiles (
          id, user_id, slug, headline, description, skills, categories, years_experience,
          locations_covered, work_mode, availability, starting_price_ngn, emergency_available,
          portfolio, qualifications, is_active
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning *`,
        [
          id,
          user.id,
          finalSlug,
          input.headline.trim(),
          input.description.trim(),
          JSON.stringify(cleanSkills),
          JSON.stringify(input.categories),
          input.yearsExperience,
          JSON.stringify(cleanLocs),
          input.workMode,
          input.availability.trim(),
          input.startingPriceNgn,
          input.emergencyAvailable,
          JSON.stringify(portfolio),
          JSON.stringify(cleanQuals),
          input.isActive ?? true,
        ]
      );
      return mapProviderRow(res.rows[0]);
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = dbSlice(db);
    const now = new Date().toISOString();
    const existing = s.providerProfiles.find((p) => p.userId === user.id);
    const baseSlug = slugify(input.slug?.trim() || user.businessSlug || user.fullName) || user.id;
    const conflict = s.providerProfiles.some((p) => p.slug === baseSlug && p.userId !== user.id);
    const finalSlug = conflict ? `${baseSlug}-${user.id.slice(-4)}` : baseSlug;

    if (existing) {
      existing.slug = finalSlug;
      existing.headline = input.headline.trim();
      existing.description = input.description.trim();
      existing.skills = cleanSkills;
      existing.categories = input.categories;
      existing.yearsExperience = input.yearsExperience;
      existing.locationsCovered = cleanLocs;
      existing.workMode = input.workMode;
      existing.availability = input.availability.trim();
      existing.startingPriceNgn = input.startingPriceNgn;
      existing.emergencyAvailable = input.emergencyAvailable;
      existing.portfolio = portfolio;
      existing.qualifications = cleanQuals;
      existing.isActive = input.isActive ?? true;
      existing.updatedAt = now;
      writeLocalDb(db);
      return existing;
    }

    const created: ProviderProfile = {
      id: `prov-${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      slug: finalSlug,
      headline: input.headline.trim(),
      description: input.description.trim(),
      skills: cleanSkills,
      categories: input.categories,
      yearsExperience: input.yearsExperience,
      locationsCovered: cleanLocs,
      workMode: input.workMode,
      availability: input.availability.trim(),
      startingPriceNgn: input.startingPriceNgn,
      emergencyAvailable: input.emergencyAvailable,
      portfolio,
      qualifications: cleanQuals,
      avgRating: null,
      reviewCount: 0,
      completedJobsCount: 0,
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    s.providerProfiles.unshift(created);
    writeLocalDb(db);
    return created;
  },

  async getMyProviderProfile(userId: string | null): Promise<ProviderProfile | null> {
    if (!userId) throw new AppError('Authentication required.', 401);
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const res = await pool.query('select * from public.provider_profiles where user_id = $1::text limit 1', [
        userId,
      ]);
      return res.rows[0] ? mapProviderRow(res.rows[0]) : null;
    }
    const db = readLocalDb();
    return dbSlice(db).providerProfiles.find((p) => p.userId === userId) ?? null;
  },

  async getProviderBySlugOrId(idOrSlug: string) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const res = await pool.query(
        `select p.*,
                (select avg(sr.rating)::float from public.service_reviews sr where sr.target_user_id = p.user_id) as avg_rating,
                (select count(*)::int from public.service_reviews sr where sr.target_user_id = p.user_id) as review_count
         from public.provider_profiles p
         where p.id = $1::text or p.slug = $1::text or p.user_id = $1::text
         limit 1`,
        [idOrSlug]
      );
      if (!res.rows[0]) return null;
      const provider = mapProviderRow(res.rows[0]);
      const [userRes, servicesRes, reviewsRes] = await Promise.all([
        pool.query('select * from public.profiles where id = $1::text', [provider.userId]),
        pool.query(
          `select * from public.service_offerings where provider_id = $1::text and status = 'active' order by created_at desc`,
          [provider.id]
        ),
        pool.query(
          `select sr.*, rp.full_name as reviewer_name
           from public.service_reviews sr
           join public.profiles rp on rp.id = sr.reviewer_id
           where sr.target_user_id = $1::text
           order by sr.created_at desc`,
          [provider.userId]
        ),
      ]);
      const u = userRes.rows[0];
      if (!u || u.is_suspended) return null;
      const userPublic = {
        id: u.id,
        fullName: u.full_name,
        accountType: u.account_type,
        businessName: u.business_name,
        businessSlug: u.business_slug,
        businessBio: u.business_bio,
        openingHours: u.opening_hours,
        websiteUrl: u.website_url,
        instagramHandle: u.instagram_handle,
        state: u.state,
        city: u.city,
        area: u.area,
        avatarUrl: u.avatar_url,
        phoneVerified: Boolean(u.phone_verified),
        emailVerified: Boolean(u.email_verified),
        idVerified: Boolean(u.id_verified),
        businessVerified: Boolean(u.business_verified),
        verifiedSeller: Boolean(u.verified_seller || u.external_verified),
        verifiedProvider: Boolean(u.verified_provider),
        verifiedLogisticsPartner: Boolean(u.verified_logistics_partner),
        verifiedOverseasAgent: Boolean(u.verified_overseas_agent),
        externalVerified: Boolean(u.external_verified),
        isSuspended: Boolean(u.is_suspended),
        lastActiveAt: new Date(u.last_active_at || u.created_at).toISOString(),
        avgRating: null,
        reviewCount: 0,
        responseRatePct: null,
        avgResponseMinutes: null,
        createdAt: new Date(u.created_at).toISOString(),
      };
      return {
        provider: { ...provider, user: userPublic },
        services: servicesRes.rows.map(mapServiceRow),
        reviews: reviewsRes.rows.map(mapServiceReviewRow),
      };
    }

    const db = readLocalDb();
    const s = dbSlice(db);
    const provider = s.providerProfiles.find(
      (p) => p.id === idOrSlug || p.slug === idOrSlug || p.userId === idOrSlug
    );
    if (!provider) return null;
    const u = db.profiles.find((p) => p.id === provider.userId);
    if (!u || u.isSuspended) return null;
    const metrics = computeProviderRatingLocal(db, provider.userId);
    const services = s.serviceOfferings.filter((sv) => sv.providerId === provider.id && sv.status === 'active');
    const reviews = s.serviceReviews
      .filter((r) => r.targetUserId === provider.userId)
      .map((r) => ({
        ...r,
        reviewerName: db.profiles.find((p) => p.id === r.reviewerId)?.fullName ?? 'Member',
      }));
    return {
      provider: { ...provider, ...metrics, user: toPublicSeller(u, false, db) },
      services,
      reviews,
    };
  },

  async upsertServiceOffering(userId: string | null, input: UpsertServiceInput): Promise<ServiceOffering> {
    if (input.pricingType !== 'request_quote' && (!input.priceNgn || input.priceNgn <= 0)) {
      throw new AppError('Provide a positive ₦ price or select "Request a Quote".', 400);
    }
    const locs = (input.locationsCovered ?? [`${input.city}, ${input.state}`]).filter(Boolean);

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const provRes = await pool.query('select * from public.provider_profiles where user_id = $1::text limit 1', [
        user.id,
      ]);
      const prov = provRes.rows[0];
      if (!prov) {
        throw new AppError('Create your provider profile first before publishing service offerings.', 400);
      }

      if (input.id) {
        const res = await pool.query(
          `update public.service_offerings
           set title = $3::text, description = $4::text, category = $5::text, pricing_type = $6::text,
               price_ngn = $7::bigint, work_mode = $8::text, state = $9::text, city = $10::text,
               locations_covered = $11::jsonb, is_emergency = $12::boolean, photos = $13::jsonb,
               status = $14::text, updated_at = now()
           where id = $1::text and user_id = $2::text returning *`,
          [
            input.id,
            user.id,
            input.title.trim(),
            input.description.trim(),
            input.category,
            input.pricingType,
            input.pricingType === 'request_quote' ? null : input.priceNgn,
            input.workMode,
            input.state,
            input.city,
            JSON.stringify(locs),
            Boolean(input.isEmergency),
            JSON.stringify(input.photos ?? []),
            input.status ?? 'active',
          ]
        );
        if (!res.rows[0]) throw new AppError('Service offering not found.', 404);
        return mapServiceRow(res.rows[0]);
      }

      const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
      const res = await pool.query(
        `insert into public.service_offerings (
          id, provider_id, user_id, title, description, category, pricing_type, price_ngn,
          work_mode, state, city, locations_covered, is_emergency, photos, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning *`,
        [
          id,
          prov.id,
          user.id,
          input.title.trim(),
          input.description.trim(),
          input.category,
          input.pricingType,
          input.pricingType === 'request_quote' ? null : input.priceNgn,
          input.workMode,
          input.state,
          input.city,
          JSON.stringify(locs),
          Boolean(input.isEmergency),
          JSON.stringify(input.photos ?? []),
          input.status ?? 'active',
        ]
      );
      return mapServiceRow(res.rows[0]);
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = dbSlice(db);
    const prov = s.providerProfiles.find((p) => p.userId === user.id);
    if (!prov) {
      throw new AppError('Create your provider profile first before publishing service offerings.', 400);
    }
    const now = new Date().toISOString();

    if (input.id) {
      const existing = s.serviceOfferings.find((sv) => sv.id === input.id && sv.userId === user.id);
      if (!existing) throw new AppError('Service offering not found.', 404);
      existing.title = input.title.trim();
      existing.description = input.description.trim();
      existing.category = input.category;
      existing.pricingType = input.pricingType;
      existing.priceNgn = input.pricingType === 'request_quote' ? null : input.priceNgn;
      existing.workMode = input.workMode;
      existing.state = input.state;
      existing.city = input.city;
      existing.locationsCovered = locs;
      existing.isEmergency = Boolean(input.isEmergency);
      existing.photos = input.photos ?? [];
      existing.status = input.status ?? 'active';
      existing.updatedAt = now;
      writeLocalDb(db);
      return existing;
    }

    const created: ServiceOffering = {
      id: `srv-${crypto.randomUUID().slice(0, 8)}`,
      providerId: prov.id,
      userId: user.id,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      pricingType: input.pricingType,
      priceNgn: input.pricingType === 'request_quote' ? null : input.priceNgn,
      workMode: input.workMode,
      state: input.state,
      city: input.city,
      locationsCovered: locs,
      isEmergency: Boolean(input.isEmergency),
      photos: input.photos ?? [],
      status: input.status ?? 'active',
      moderationNote: null,
      createdAt: now,
      updatedAt: now,
    };
    s.serviceOfferings.unshift(created);
    writeLocalDb(db);
    return created;
  },

  async searchServices(params: {
    q?: string;
    category?: string;
    state?: string;
    workMode?: string;
    pricingType?: string;
    emergencyOnly?: boolean;
  } = {}): Promise<ServiceOffering[]> {
    const q = (params.q ?? '').trim().toLowerCase();
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const res = await pool.query(
        `select sv.*, p.slug as prov_slug, p.headline as prov_headline, p.description as prov_desc,
                p.skills as prov_skills, p.categories as prov_cats, p.years_experience as prov_exp,
                p.locations_covered as prov_locs, p.work_mode as prov_mode, p.availability as prov_avail,
                p.starting_price_ngn as prov_start, p.emergency_available as prov_emerg,
                p.completed_jobs_count as prov_done, p.is_active as prov_active,
                p.created_at as prov_created, p.updated_at as prov_updated,
                pr.full_name, pr.verified_provider, pr.id_verified, pr.phone_verified,
                pr.email_verified, pr.business_verified, pr.verified_seller, pr.verified_logistics_partner,
                pr.verified_overseas_agent, pr.external_verified, pr.business_name, pr.account_type,
                pr.state as u_state, pr.city as u_city, pr.area as u_area, pr.created_at as u_created,
                pr.is_suspended as u_suspended
         from public.service_offerings sv
         join public.provider_profiles p on p.id = sv.provider_id
         join public.profiles pr on pr.id = sv.user_id
         where sv.status = 'active' and p.is_active = true and pr.is_suspended = false
         order by sv.created_at desc`
      );
      return res.rows
        .filter((r) => {
          if (params.category && r.category !== params.category) return false;
          if (params.state && r.state !== params.state) return false;
          if (params.workMode && r.work_mode !== params.workMode && r.work_mode !== 'both') return false;
          if (params.pricingType && r.pricing_type !== params.pricingType) return false;
          if (params.emergencyOnly && !r.is_emergency) return false;
          if (!q) return true;
          return (
            String(r.title).toLowerCase().includes(q) ||
            String(r.description).toLowerCase().includes(q) ||
            String(r.prov_headline).toLowerCase().includes(q) ||
            String(r.city).toLowerCase().includes(q)
          );
        })
        .map((r) => ({
          ...mapServiceRow(r),
          provider: {
            id: r.provider_id,
            userId: r.user_id,
            slug: r.prov_slug,
            headline: r.prov_headline,
            description: r.prov_desc,
            skills: Array.isArray(r.prov_skills) ? r.prov_skills : [],
            categories: Array.isArray(r.prov_cats) ? r.prov_cats : [],
            yearsExperience: Number(r.prov_exp ?? 1),
            locationsCovered: Array.isArray(r.prov_locs) ? r.prov_locs : [],
            workMode: r.prov_mode,
            availability: r.prov_avail,
            startingPriceNgn: r.prov_start != null ? Number(r.prov_start) : null,
            emergencyAvailable: Boolean(r.prov_emerg),
            portfolio: [],
            qualifications: [],
            avgRating: null,
            reviewCount: 0,
            completedJobsCount: Number(r.prov_done ?? 0),
            isActive: Boolean(r.prov_active),
            createdAt: new Date(r.prov_created).toISOString(),
            updatedAt: new Date(r.prov_updated).toISOString(),
            user: {
              id: r.user_id,
              fullName: r.full_name,
              accountType: r.account_type,
              businessName: r.business_name,
              businessSlug: null,
              businessBio: null,
              openingHours: null,
              websiteUrl: null,
              instagramHandle: null,
              state: r.u_state,
              city: r.u_city,
              area: r.u_area,
              avatarUrl: null,
              phoneVerified: Boolean(r.phone_verified),
              emailVerified: Boolean(r.email_verified),
              idVerified: Boolean(r.id_verified),
              businessVerified: Boolean(r.business_verified),
              verifiedSeller: Boolean(r.verified_seller || r.external_verified),
              verifiedProvider: Boolean(r.verified_provider),
              verifiedLogisticsPartner: Boolean(r.verified_logistics_partner),
              verifiedOverseasAgent: Boolean(r.verified_overseas_agent),
              externalVerified: Boolean(r.external_verified),
              isSuspended: Boolean(r.u_suspended),
              lastActiveAt: new Date(r.u_created).toISOString(),
              avgRating: null,
              reviewCount: 0,
              responseRatePct: null,
              avgResponseMinutes: null,
              createdAt: new Date(r.u_created).toISOString(),
            },
          },
        }));
    }

    const db = readLocalDb();
    const s = dbSlice(db);
    return s.serviceOfferings
      .filter((sv) => {
        if (sv.status !== 'active') return false;
        const prov = s.providerProfiles.find((p) => p.id === sv.providerId);
        const owner = db.profiles.find((u) => u.id === sv.userId);
        if (!prov || !prov.isActive || !owner || owner.isSuspended) return false;
        if (params.category && sv.category !== params.category) return false;
        if (params.state && sv.state !== params.state) return false;
        if (params.workMode && sv.workMode !== params.workMode && sv.workMode !== 'both') return false;
        if (params.pricingType && sv.pricingType !== params.pricingType) return false;
        if (params.emergencyOnly && !sv.isEmergency) return false;
        if (!q) return true;
        return (
          sv.title.toLowerCase().includes(q) ||
          sv.description.toLowerCase().includes(q) ||
          prov.headline.toLowerCase().includes(q) ||
          sv.city.toLowerCase().includes(q)
        );
      })
      .map((sv) => {
        const prov = s.providerProfiles.find((p) => p.id === sv.providerId)!;
        const owner = db.profiles.find((u) => u.id === sv.userId)!;
        const metrics = computeProviderRatingLocal(db, owner.id);
        return {
          ...sv,
          provider: {
            ...prov,
            ...metrics,
            user: toPublicSeller(owner, false, db),
          },
        };
      });
  },

  async getServiceById(serviceId: string): Promise<{ service: ServiceOffering; reviews: ServiceReview[] } | null> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const svRes = await pool.query('select * from public.service_offerings where id = $1::text limit 1', [
        serviceId,
      ]);
      if (!svRes.rows[0]) return null;
      const sv = mapServiceRow(svRes.rows[0]);
      const provDetail = await this.getProviderBySlugOrId(sv.providerId);
      const revRes = await pool.query(
        `select sr.*, p.full_name as reviewer_name from public.service_reviews sr
         join public.profiles p on p.id = sr.reviewer_id
         where sr.service_id = $1::text or sr.target_user_id = $2::text
         order by sr.created_at desc`,
        [sv.id, sv.userId]
      );
      return {
        service: { ...sv, provider: provDetail?.provider },
        reviews: revRes.rows.map(mapServiceReviewRow),
      };
    }

    const db = readLocalDb();
    const s = dbSlice(db);
    const sv = s.serviceOfferings.find((item) => item.id === serviceId);
    if (!sv) return null;
    const provDetail = await this.getProviderBySlugOrId(sv.providerId);
    const reviews = s.serviceReviews
      .filter((r) => r.serviceId === sv.id || r.targetUserId === sv.userId)
      .map((r) => ({
        ...r,
        reviewerName: db.profiles.find((p) => p.id === r.reviewerId)?.fullName ?? 'Member',
      }));
    return { service: { ...sv, provider: provDetail?.provider }, reviews };
  },

  async listMyServices(userId: string | null): Promise<ServiceOffering[]> {
    if (!userId) throw new AppError('Authentication required.', 401);
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const res = await pool.query(
        'select * from public.service_offerings where user_id = $1::text order by updated_at desc',
        [userId]
      );
      return res.rows.map(mapServiceRow);
    }
    const db = readLocalDb();
    return dbSlice(db).serviceOfferings.filter((sv) => sv.userId === userId);
  },

  async saveOrPublishJob(userId: string | null, input: SaveJobInput): Promise<JobPost> {
    const cleanSkills = input.requiredSkills.map((s) => s.trim()).filter(Boolean).slice(0, 20);
    const attachments = (input.attachments ?? []).slice(0, 8);
    const requiresPhoneGate = input.publish && (input.workMode === 'on_site' || input.workMode === 'both');

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      if (requiresPhoneGate && !user.phoneVerified) {
        throw new AppError(
          'Phone verification is required before publishing an on-site job. Verify your +234 number inline without losing your draft.',
          403
        );
      }
      const nextStatus: JobPostStatus = input.publish ? 'OPEN' : 'DRAFT';

      if (input.id) {
        const existingRes = await pool.query(
          'select * from public.job_posts where id = $1::text and customer_id = $2::text limit 1',
          [input.id, user.id]
        );
        const existing = existingRes.rows[0];
        if (!existing) throw new AppError('Job post not found.', 404);
        if (!['DRAFT', 'OPEN', 'QUOTING'].includes(existing.status)) {
          throw new AppError('Only draft or open jobs can be edited.', 400);
        }
        const upd = await pool.query(
          `update public.job_posts
           set title = $3::text, description = $4::text, category = $5::text, required_skills = $6::jsonb,
               budget_type = $7::text, budget_min_ngn = $8::bigint, budget_max_ngn = $9::bigint,
               state = $10::text, city = $11::text, area = $12::text, work_mode = $13::text,
               desired_start_date = $14::text, quote_deadline = $15::text, urgency = $16::text,
               attachments = $17::jsonb, status = $18::text, updated_at = now()
           where id = $1::text and customer_id = $2::text returning *`,
          [
            input.id,
            user.id,
            input.title.trim(),
            input.description.trim(),
            input.category,
            JSON.stringify(cleanSkills),
            input.budgetType,
            input.budgetMinNgn,
            input.budgetMaxNgn,
            input.state,
            input.city,
            input.area.trim(),
            input.workMode,
            input.desiredStartDate ?? null,
            input.quoteDeadline ?? null,
            input.urgency,
            JSON.stringify(attachments),
            existing.status === 'DRAFT' ? nextStatus : existing.status,
          ]
        );
        if (existing.status === 'DRAFT' && nextStatus === 'OPEN') {
          await pool.query(
            `insert into public.job_status_history (id, job_id, actor_id, from_status, to_status, note)
             values ($1::text, $2::text, $3::text, 'DRAFT', 'OPEN', 'Job published')`,
            [`jhist-${crypto.randomUUID().slice(0, 8)}`, input.id, user.id]
          );
          await matchProvidersForJobPg(pool, mapJobRow(upd.rows[0]));
        }
        return mapJobRow(upd.rows[0]);
      }

      const id = `job-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.job_posts (
          id, customer_id, title, description, category, required_skills, budget_type,
          budget_min_ngn, budget_max_ngn, state, city, area, work_mode, desired_start_date,
          quote_deadline, urgency, attachments, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning *`,
        [
          id,
          user.id,
          input.title.trim(),
          input.description.trim(),
          input.category,
          JSON.stringify(cleanSkills),
          input.budgetType,
          input.budgetMinNgn,
          input.budgetMaxNgn,
          input.state,
          input.city,
          input.area.trim(),
          input.workMode,
          input.desiredStartDate ?? null,
          input.quoteDeadline ?? null,
          input.urgency,
          JSON.stringify(attachments),
          nextStatus,
        ]
      );
      await pool.query(
        `insert into public.job_status_history (id, job_id, actor_id, from_status, to_status, note)
         values ($1::text, $2::text, $3::text, null, $4::text, $5::text)`,
        [
          `jhist-${crypto.randomUUID().slice(0, 8)}`,
          id,
          user.id,
          nextStatus,
          input.publish ? 'Job published' : 'Draft saved',
        ]
      );
      const job = mapJobRow(ins.rows[0]);
      if (job.status === 'OPEN') {
        await matchProvidersForJobPg(pool, job);
      }
      return job;
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    if (requiresPhoneGate && !user.phoneVerified) {
      throw new AppError(
        'Phone verification is required before publishing an on-site job. Verify your +234 number inline without losing your draft.',
        403
      );
    }

    const s = dbSlice(db);
    const now = new Date().toISOString();
    const nextStatus: JobPostStatus = input.publish ? 'OPEN' : 'DRAFT';

    if (input.id) {
      const existing = s.jobPosts.find((j) => j.id === input.id && j.customerId === user.id);
      if (!existing) throw new AppError('Job post not found.', 404);
      if (!['DRAFT', 'OPEN', 'QUOTING'].includes(existing.status)) {
        throw new AppError('Only draft or open jobs can be edited.', 400);
      }
      const prevStatus = existing.status;
      existing.title = input.title.trim();
      existing.description = input.description.trim();
      existing.category = input.category;
      existing.requiredSkills = cleanSkills;
      existing.budgetType = input.budgetType;
      existing.budgetMinNgn = input.budgetMinNgn;
      existing.budgetMaxNgn = input.budgetMaxNgn;
      existing.state = input.state;
      existing.city = input.city;
      existing.area = input.area.trim();
      existing.workMode = input.workMode;
      existing.desiredStartDate = input.desiredStartDate ?? null;
      existing.quoteDeadline = input.quoteDeadline ?? null;
      existing.urgency = input.urgency;
      existing.attachments = attachments;
      if (prevStatus === 'DRAFT') {
        existing.status = nextStatus;
      }
      existing.updatedAt = now;

      if (prevStatus === 'DRAFT' && nextStatus === 'OPEN') {
        s.jobStatusHistory.unshift({
          id: `jhist-${crypto.randomUUID().slice(0, 8)}`,
          jobId: existing.id,
          actorId: user.id,
          fromStatus: 'DRAFT',
          toStatus: 'OPEN',
          note: 'Job published',
          createdAt: now,
        });
        matchProvidersForJobLocal(db, existing);
      }
      writeLocalDb(db);
      return existing;
    }

    const created: JobPost = {
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      customerId: user.id,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      requiredSkills: cleanSkills,
      budgetType: input.budgetType,
      budgetMinNgn: input.budgetMinNgn,
      budgetMaxNgn: input.budgetMaxNgn,
      state: input.state,
      city: input.city,
      area: input.area.trim(),
      workMode: input.workMode,
      desiredStartDate: input.desiredStartDate ?? null,
      quoteDeadline: input.quoteDeadline ?? null,
      urgency: input.urgency,
      attachments,
      status: nextStatus,
      assignedProviderId: null,
      acceptedQuoteId: null,
      moderationNote: null,
      createdAt: now,
      updatedAt: now,
    };
    s.jobPosts.unshift(created);
    s.jobStatusHistory.unshift({
      id: `jhist-${crypto.randomUUID().slice(0, 8)}`,
      jobId: created.id,
      actorId: user.id,
      fromStatus: null,
      toStatus: nextStatus,
      note: input.publish ? 'Job published' : 'Draft saved',
      createdAt: now,
    });
    if (created.status === 'OPEN') {
      matchProvidersForJobLocal(db, created);
    }
    writeLocalDb(db);
    return created;
  },

  async listOpenJobs(params: { q?: string; category?: string; state?: string; workMode?: string; urgency?: string } = {}) {
    const q = (params.q ?? '').trim().toLowerCase();
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const res = await pool.query(
        `select j.*,
                (select count(*)::int from public.job_quotes jq where jq.job_id = j.id and jq.status <> 'WITHDRAWN') as quote_count,
                p.full_name, p.account_type, p.business_name, p.state as u_state, p.city as u_city,
                p.area as u_area, p.phone_verified, p.email_verified, p.id_verified, p.business_verified,
                p.verified_seller, p.verified_provider, p.verified_logistics_partner, p.verified_overseas_agent,
                p.external_verified, p.is_suspended, p.created_at as u_created
         from public.job_posts j
         join public.profiles p on p.id = j.customer_id
         where j.status in ('OPEN', 'QUOTING') and p.is_suspended = false
         order by j.created_at desc`
      );
      return res.rows
        .filter((r) => {
          if (params.category && r.category !== params.category) return false;
          if (params.state && r.state !== params.state) return false;
          if (params.workMode && r.work_mode !== params.workMode) return false;
          if (params.urgency && r.urgency !== params.urgency) return false;
          if (!q) return true;
          return (
            String(r.title).toLowerCase().includes(q) ||
            String(r.description).toLowerCase().includes(q) ||
            String(r.city).toLowerCase().includes(q)
          );
        })
        .map((r) => ({
          ...mapJobRow(r),
          customer: {
            id: r.customer_id,
            fullName: r.full_name,
            accountType: r.account_type,
            businessName: r.business_name,
            businessSlug: null,
            businessBio: null,
            openingHours: null,
            websiteUrl: null,
            instagramHandle: null,
            state: r.u_state,
            city: r.u_city,
            area: r.u_area,
            avatarUrl: null,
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
            lastActiveAt: new Date(r.u_created).toISOString(),
            avgRating: null,
            reviewCount: 0,
            responseRatePct: null,
            avgResponseMinutes: null,
            createdAt: new Date(r.u_created).toISOString(),
          },
        }));
    }

    const db = readLocalDb();
    const s = dbSlice(db);
    return s.jobPosts
      .filter((j) => {
        if (j.status !== 'OPEN' && j.status !== 'QUOTING') return false;
        const cust = db.profiles.find((p) => p.id === j.customerId);
        if (!cust || cust.isSuspended) return false;
        if (params.category && j.category !== params.category) return false;
        if (params.state && j.state !== params.state) return false;
        if (params.workMode && j.workMode !== params.workMode) return false;
        if (params.urgency && j.urgency !== params.urgency) return false;
        if (!q) return true;
        return (
          j.title.toLowerCase().includes(q) ||
          j.description.toLowerCase().includes(q) ||
          j.city.toLowerCase().includes(q)
        );
      })
      .map((j) => ({
        ...j,
        customer: toPublicSeller(db.profiles.find((p) => p.id === j.customerId)!, false, db),
        quoteCount: s.jobQuotes.filter((qt) => qt.jobId === j.id && qt.status !== 'WITHDRAWN').length,
      }));
  },

  async getJobDetail(jobId: string, viewerId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const res = await pool.query('select * from public.job_posts where id = $1::text limit 1', [jobId]);
      if (!res.rows[0]) return null;
      const job = mapJobRow(res.rows[0]);
      if (job.status === 'DRAFT' && job.customerId !== viewerId) {
        return null;
      }
      const [custRes, quotesRes, histRes, revRes] = await Promise.all([
        pool.query('select * from public.profiles where id = $1::text', [job.customerId]),
        pool.query(
          `select jq.*, p.slug as prov_slug, p.headline as prov_headline, p.years_experience as prov_exp,
                  pr.full_name as prov_name, pr.verified_provider, pr.id_verified, pr.phone_verified
           from public.job_quotes jq
           join public.provider_profiles p on p.id = jq.provider_id
           join public.profiles pr on pr.id = jq.provider_user_id
           where jq.job_id = $1::text
           order by jq.created_at desc`,
          [job.id]
        ),
        pool.query('select * from public.job_status_history where job_id = $1::text order by created_at desc', [
          job.id,
        ]),
        pool.query(
          `select sr.*, p.full_name as reviewer_name from public.service_reviews sr
           join public.profiles p on p.id = sr.reviewer_id
           where sr.job_id = $1::text order by sr.created_at desc`,
          [job.id]
        ),
      ]);

      const isCustomer = viewerId === job.customerId;
      const allQuotes = quotesRes.rows.map((r) => ({
        ...mapQuoteRow(r),
        provider: {
          id: r.provider_id,
          userId: r.provider_user_id,
          slug: r.prov_slug,
          headline: r.prov_headline,
          description: '',
          skills: [],
          categories: [],
          yearsExperience: Number(r.prov_exp ?? 1),
          locationsCovered: [],
          workMode: 'both' as const,
          availability: 'available',
          startingPriceNgn: null,
          emergencyAvailable: false,
          portfolio: [],
          qualifications: [],
          avgRating: null,
          reviewCount: 0,
          completedJobsCount: 0,
          isActive: true,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          user: {
            id: r.provider_user_id,
            fullName: r.prov_name,
            accountType: 'individual' as const,
            businessName: null,
            businessSlug: null,
            businessBio: null,
            openingHours: null,
            websiteUrl: null,
            instagramHandle: null,
            state: job.state,
            city: job.city,
            area: null,
            avatarUrl: null,
            phoneVerified: Boolean(r.phone_verified),
            emailVerified: false,
            idVerified: Boolean(r.id_verified),
            businessVerified: false,
            verifiedSeller: false,
            verifiedProvider: Boolean(r.verified_provider),
            verifiedLogisticsPartner: false,
            verifiedOverseasAgent: false,
            externalVerified: false,
            isSuspended: false,
            lastActiveAt: job.updatedAt,
            avgRating: null,
            reviewCount: 0,
            responseRatePct: null,
            avgResponseMinutes: null,
            createdAt: job.createdAt,
          },
        },
      }));

      const visibleQuotes = isCustomer
        ? allQuotes
        : viewerId
          ? allQuotes.filter((q) => q.providerUserId === viewerId)
          : [];

      const custRow = custRes.rows[0];
      return {
        job: {
          ...job,
          quoteCount: allQuotes.filter((q) => q.status !== 'WITHDRAWN').length,
          customer: custRow
            ? {
                id: custRow.id,
                fullName: custRow.full_name,
                accountType: custRow.account_type,
                businessName: custRow.business_name,
                businessSlug: custRow.business_slug,
                businessBio: null,
                openingHours: null,
                websiteUrl: null,
                instagramHandle: null,
                state: custRow.state,
                city: custRow.city,
                area: custRow.area,
                avatarUrl: null,
                phoneVerified: Boolean(custRow.phone_verified),
                emailVerified: Boolean(custRow.email_verified),
                idVerified: Boolean(custRow.id_verified),
                businessVerified: Boolean(custRow.business_verified),
                verifiedSeller: Boolean(custRow.verified_seller || custRow.external_verified),
                verifiedProvider: Boolean(custRow.verified_provider),
                verifiedLogisticsPartner: Boolean(custRow.verified_logistics_partner),
                verifiedOverseasAgent: Boolean(custRow.verified_overseas_agent),
                externalVerified: Boolean(custRow.external_verified),
                isSuspended: Boolean(custRow.is_suspended),
                lastActiveAt: new Date(custRow.created_at).toISOString(),
                avgRating: null,
                reviewCount: 0,
                responseRatePct: null,
                avgResponseMinutes: null,
                createdAt: new Date(custRow.created_at).toISOString(),
              }
            : undefined,
        },
        quotes: visibleQuotes,
        history: histRes.rows.map((h) => ({
          id: h.id,
          jobId: h.job_id,
          actorId: h.actor_id,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          note: h.note,
          createdAt: new Date(h.created_at).toISOString(),
        })) as JobStatusHistoryEntry[],
        reviews: revRes.rows.map(mapServiceReviewRow),
      };
    }

    const db = readLocalDb();
    const s = dbSlice(db);
    const job = s.jobPosts.find((j) => j.id === jobId);
    if (!job) return null;
    if (job.status === 'DRAFT' && job.customerId !== viewerId) return null;

    const cust = db.profiles.find((p) => p.id === job.customerId);
    const allQuotes = s.jobQuotes
      .filter((q) => q.jobId === job.id)
      .map((q) => {
        const prov = s.providerProfiles.find((p) => p.id === q.providerId);
        const pUser = db.profiles.find((u) => u.id === q.providerUserId);
        return {
          ...q,
          provider: prov
            ? { ...prov, user: pUser ? toPublicSeller(pUser, false, db) : undefined }
            : undefined,
        };
      });

    const isCustomer = viewerId === job.customerId;
    const visibleQuotes = isCustomer
      ? allQuotes
      : viewerId
        ? allQuotes.filter((q) => q.providerUserId === viewerId)
        : [];

    const history = s.jobStatusHistory.filter((h) => h.jobId === job.id);
    const reviews = s.serviceReviews
      .filter((r) => r.jobId === job.id)
      .map((r) => ({
        ...r,
        reviewerName: db.profiles.find((p) => p.id === r.reviewerId)?.fullName ?? 'Member',
      }));

    return {
      job: {
        ...job,
        quoteCount: allQuotes.filter((q) => q.status !== 'WITHDRAWN').length,
        customer: cust ? toPublicSeller(cust, false, db) : undefined,
      },
      quotes: visibleQuotes,
      history,
      reviews,
    };
  },

  async listMyJobsAndQuotes(userId: string | null) {
    if (!userId) throw new AppError('Authentication required.', 401);
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const [jobsRes, quotesRes] = await Promise.all([
        pool.query(
          `select j.*,
                  (select count(*)::int from public.job_quotes jq where jq.job_id = j.id and jq.status <> 'WITHDRAWN') as quote_count
           from public.job_posts j
           where j.customer_id = $1::text
              or exists (select 1 from public.provider_profiles p where p.id = j.assigned_provider_id and p.user_id = $1::text)
           order by j.updated_at desc`,
          [userId]
        ),
        pool.query(
          `select jq.*, jp.title as job_title, jp.status as job_status
           from public.job_quotes jq
           join public.job_posts jp on jp.id = jq.job_id
           where jq.provider_user_id = $1::text
           order by jq.updated_at desc`,
          [userId]
        ),
      ]);
      return {
        jobs: jobsRes.rows.map(mapJobRow),
        quotes: quotesRes.rows.map((r) => ({
          ...mapQuoteRow(r),
          jobTitle: r.job_title as string,
          jobStatus: r.job_status as JobPostStatus,
        })),
      };
    }

    const db = readLocalDb();
    const s = dbSlice(db);
    const myProv = s.providerProfiles.find((p) => p.userId === userId);
    const jobs = s.jobPosts
      .filter((j) => j.customerId === userId || (myProv && j.assignedProviderId === myProv.id))
      .map((j) => ({
        ...j,
        quoteCount: s.jobQuotes.filter((q) => q.jobId === j.id && q.status !== 'WITHDRAWN').length,
      }));
    const quotes = s.jobQuotes
      .filter((q) => q.providerUserId === userId)
      .map((q) => {
        const job = s.jobPosts.find((j) => j.id === q.jobId);
        return {
          ...q,
          jobTitle: job?.title ?? 'Job',
          jobStatus: job?.status ?? ('OPEN' as JobPostStatus),
        };
      });
    return { jobs, quotes };
  },

  async submitOrReviseQuote(
    userId: string | null,
    jobId: string,
    input: {
      priceNgn: number;
      message: string;
      estimatedDuration: string;
      proposedStartDate?: string | null;
      milestones?: JobQuoteMilestone[];
      expiresAt?: string | null;
    }
  ): Promise<JobQuote> {
    if (input.priceNgn <= 0) throw new AppError('Quote amount must be greater than ₦0.', 400);
    const milestones = (input.milestones ?? []).slice(0, 6);

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const provRes = await pool.query('select * from public.provider_profiles where user_id = $1::text limit 1', [
        user.id,
      ]);
      const prov = provRes.rows[0];
      if (!prov) throw new AppError('Set up your provider profile before submitting a quote.', 400);

      const jobRes = await pool.query('select * from public.job_posts where id = $1::text limit 1', [jobId]);
      const job = jobRes.rows[0];
      if (!job || !['OPEN', 'QUOTING'].includes(job.status)) {
        throw new AppError('This job is not open for quotations.', 400);
      }
      if (job.customer_id === user.id) {
        throw new AppError('You cannot submit a quotation on your own job post.', 400);
      }

      const activeRes = await pool.query(
        `select * from public.job_quotes
         where job_id = $1::text and provider_user_id = $2::text
           and status in ('PENDING', 'SHORTLISTED', 'REVISION_REQUESTED', 'ACCEPTED')
         limit 1`,
        [jobId, user.id]
      );
      const existingActive = activeRes.rows[0];
      if (existingActive) {
        if (existingActive.status === 'ACCEPTED') {
          throw new AppError('Your quotation has already been accepted.', 400);
        }
        if (existingActive.status !== 'REVISION_REQUESTED' && existingActive.status !== 'PENDING') {
          throw new AppError('You already have an active quotation on this job.', 409);
        }
        const upd = await pool.query(
          `update public.job_quotes
           set price_ngn = $2::bigint, message = $3::text, estimated_duration = $4::text,
               proposed_start_date = $5::text, milestones = $6::jsonb, expires_at = $7::text,
               status = 'PENDING', revision_note = null, updated_at = now()
           where id = $1::text returning *`,
          [
            existingActive.id,
            input.priceNgn,
            input.message.trim(),
            input.estimatedDuration.trim(),
            input.proposedStartDate ?? null,
            JSON.stringify(milestones),
            input.expiresAt ?? null,
          ]
        );
        await notifyUserPg(
          pool,
          job.customer_id,
          'job_quote',
          'Quotation updated on your job',
          `${user.fullName} updated their quote to ₦${input.priceNgn.toLocaleString('en-NG')} on "${job.title}".`
        );
        return mapQuoteRow(upd.rows[0]);
      }

      const id = `jq-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.job_quotes (
          id, job_id, provider_id, provider_user_id, price_ngn, message,
          estimated_duration, proposed_start_date, milestones, expires_at, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING') returning *`,
        [
          id,
          jobId,
          prov.id,
          user.id,
          input.priceNgn,
          input.message.trim(),
          input.estimatedDuration.trim(),
          input.proposedStartDate ?? null,
          JSON.stringify(milestones),
          input.expiresAt ?? null,
        ]
      );
      if (job.status === 'OPEN') {
        await pool.query("update public.job_posts set status = 'QUOTING', updated_at = now() where id = $1::text", [
          jobId,
        ]);
        await pool.query(
          `insert into public.job_status_history (id, job_id, actor_id, from_status, to_status, note)
           values ($1::text, $2::text, $3::text, 'OPEN', 'QUOTING', 'First quotation received')`,
          [`jhist-${crypto.randomUUID().slice(0, 8)}`, jobId, user.id]
        );
      }
      await notifyUserPg(
        pool,
        job.customer_id,
        'job_quote',
        'New quotation received',
        `${user.fullName} quoted ₦${input.priceNgn.toLocaleString('en-NG')} on "${job.title}".`
      );
      return mapQuoteRow(ins.rows[0]);
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = dbSlice(db);
    const prov = s.providerProfiles.find((p) => p.userId === user.id);
    if (!prov) throw new AppError('Set up your provider profile before submitting a quote.', 400);

    const job = s.jobPosts.find((j) => j.id === jobId);
    if (!job || !['OPEN', 'QUOTING'].includes(job.status)) {
      throw new AppError('This job is not open for quotations.', 400);
    }
    if (job.customerId === user.id) {
      throw new AppError('You cannot submit a quotation on your own job post.', 400);
    }

    const now = new Date().toISOString();
    const existingActive = s.jobQuotes.find(
      (q) =>
        q.jobId === jobId &&
        q.providerUserId === user.id &&
        ['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED', 'ACCEPTED'].includes(q.status)
    );

    if (existingActive) {
      if (existingActive.status === 'ACCEPTED') {
        throw new AppError('Your quotation has already been accepted.', 400);
      }
      if (existingActive.status !== 'REVISION_REQUESTED' && existingActive.status !== 'PENDING') {
        throw new AppError('You already have an active quotation on this job.', 409);
      }
      existingActive.priceNgn = input.priceNgn;
      existingActive.message = input.message.trim();
      existingActive.estimatedDuration = input.estimatedDuration.trim();
      existingActive.proposedStartDate = input.proposedStartDate ?? null;
      existingActive.milestones = milestones;
      existingActive.expiresAt = input.expiresAt ?? null;
      existingActive.status = 'PENDING';
      existingActive.revisionNote = null;
      existingActive.updatedAt = now;
      notifyUserLocal(
        db,
        job.customerId,
        'job_quote',
        'Quotation updated on your job',
        `${user.fullName} updated their quote to ₦${input.priceNgn.toLocaleString('en-NG')} on "${job.title}".`
      );
      writeLocalDb(db);
      return existingActive;
    }

    const created: JobQuote = {
      id: `jq-${crypto.randomUUID().slice(0, 8)}`,
      jobId,
      providerId: prov.id,
      providerUserId: user.id,
      priceNgn: input.priceNgn,
      message: input.message.trim(),
      estimatedDuration: input.estimatedDuration.trim(),
      proposedStartDate: input.proposedStartDate ?? null,
      milestones,
      expiresAt: input.expiresAt ?? null,
      status: 'PENDING',
      revisionNote: null,
      createdAt: now,
      updatedAt: now,
    };
    s.jobQuotes.unshift(created);
    if (job.status === 'OPEN') {
      job.status = 'QUOTING';
      job.updatedAt = now;
      s.jobStatusHistory.unshift({
        id: `jhist-${crypto.randomUUID().slice(0, 8)}`,
        jobId: job.id,
        actorId: user.id,
        fromStatus: 'OPEN',
        toStatus: 'QUOTING',
        note: 'First quotation received',
        createdAt: now,
      });
    }
    notifyUserLocal(
      db,
      job.customerId,
      'job_quote',
      'New quotation received',
      `${user.fullName} quoted ₦${input.priceNgn.toLocaleString('en-NG')} on "${job.title}".`
    );
    writeLocalDb(db);
    return created;
  },

  async actOnQuote(
    userId: string | null,
    quoteId: string,
    action: 'shortlist' | 'request_revision' | 'decline' | 'withdraw' | 'accept',
    note?: string
  ): Promise<{ jobId: string; quoteStatus: string }> {
    if (action === 'accept') {
      return this.acceptQuoteAtomically(userId, quoteId);
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, userId);
      const qRes = await pool.query('select * from public.job_quotes where id = $1::text limit 1', [quoteId]);
      const quote = qRes.rows[0];
      if (!quote) throw new AppError('Quotation not found.', 404);
      const jobRes = await pool.query('select * from public.job_posts where id = $1::text limit 1', [quote.job_id]);
      const job = jobRes.rows[0];
      if (!job) throw new AppError('Job not found.', 404);

      if (action === 'withdraw') {
        if (quote.provider_user_id !== actor.id) {
          throw new AppError('Only the provider who submitted this quotation can withdraw it.', 403);
        }
        if (quote.status === 'ACCEPTED') throw new AppError('Cannot withdraw an accepted quotation.', 400);
        await pool.query("update public.job_quotes set status = 'WITHDRAWN', updated_at = now() where id = $1::text", [
          quoteId,
        ]);
        return { jobId: job.id, quoteStatus: 'WITHDRAWN' };
      }

      if (job.customer_id !== actor.id) {
        throw new AppError('Only the job owner can shortlist, request revisions, or decline quotations.', 403);
      }
      if (!['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(quote.status)) {
        throw new AppError('This quotation can no longer be updated.', 400);
      }
      const nextStatus =
        action === 'shortlist'
          ? 'SHORTLISTED'
          : action === 'request_revision'
            ? 'REVISION_REQUESTED'
            : 'DECLINED';
      await pool.query(
        'update public.job_quotes set status = $2::text, revision_note = $3::text, updated_at = now() where id = $1::text',
        [quoteId, nextStatus, note?.trim() ?? null]
      );
      await notifyUserPg(
        pool,
        quote.provider_user_id,
        'job_quote',
        `Quotation ${nextStatus.toLowerCase().replace(/_/g, ' ')}`,
        `Your quotation on "${job.title}" is now ${nextStatus}${note ? `: ${note}` : '.'}`
      );
      return { jobId: job.id, quoteStatus: nextStatus };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, userId);
    const s = dbSlice(db);
    const quote = s.jobQuotes.find((q) => q.id === quoteId);
    if (!quote) throw new AppError('Quotation not found.', 404);
    const job = s.jobPosts.find((j) => j.id === quote.jobId);
    if (!job) throw new AppError('Job not found.', 404);
    const now = new Date().toISOString();

    if (action === 'withdraw') {
      if (quote.providerUserId !== actor.id) {
        throw new AppError('Only the provider who submitted this quotation can withdraw it.', 403);
      }
      if (quote.status === 'ACCEPTED') throw new AppError('Cannot withdraw an accepted quotation.', 400);
      quote.status = 'WITHDRAWN';
      quote.updatedAt = now;
      writeLocalDb(db);
      return { jobId: job.id, quoteStatus: 'WITHDRAWN' };
    }

    if (job.customerId !== actor.id) {
      throw new AppError('Only the job owner can shortlist, request revisions, or decline quotations.', 403);
    }
    if (!['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(quote.status)) {
      throw new AppError('This quotation can no longer be updated.', 400);
    }
    const nextStatus =
      action === 'shortlist'
        ? 'SHORTLISTED'
        : action === 'request_revision'
          ? 'REVISION_REQUESTED'
          : 'DECLINED';
    quote.status = nextStatus;
    quote.revisionNote = note?.trim() ?? null;
    quote.updatedAt = now;
    notifyUserLocal(
      db,
      quote.providerUserId,
      'job_quote',
      `Quotation ${nextStatus.toLowerCase().replace(/_/g, ' ')}`,
      `Your quotation on "${job.title}" is now ${nextStatus}${note ? `: ${note}` : '.'}`
    );
    writeLocalDb(db);
    return { jobId: job.id, quoteStatus: nextStatus };
  },

  async acceptQuoteAtomically(userId: string | null, quoteId: string): Promise<{ jobId: string; quoteStatus: string }> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const customer = await requireActivePostgresUser(pool, userId);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const qRes = await client.query('select * from public.job_quotes where id = $1::text for update', [
          quoteId,
        ]);
        const quote = qRes.rows[0];
        if (!quote) throw new AppError('Quotation not found.', 404);
        const jRes = await client.query('select * from public.job_posts where id = $1::text for update', [
          quote.job_id,
        ]);
        const job = jRes.rows[0];
        if (!job) throw new AppError('Job not found.', 404);
        if (job.customer_id !== customer.id) {
          throw new AppError('Only the job customer can accept a quotation.', 403);
        }
        if (!['OPEN', 'QUOTING'].includes(job.status)) {
          throw new AppError('A quotation has already been accepted or job is no longer open.', 409);
        }
        if (!['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(quote.status)) {
          throw new AppError('This quotation cannot be accepted.', 400);
        }

        await client.query("update public.job_quotes set status = 'ACCEPTED', updated_at = now() where id = $1::text", [
          quote.id,
        ]);
        const declinedRes = await client.query(
          `update public.job_quotes
           set status = 'DECLINED', updated_at = now()
           where job_id = $1::text and id <> $2::text and status in ('PENDING', 'SHORTLISTED', 'REVISION_REQUESTED')
           returning provider_user_id`,
          [job.id, quote.id]
        );
        await client.query(
          `update public.job_posts
           set status = 'ASSIGNED', assigned_provider_id = $2::text, accepted_quote_id = $3::text, updated_at = now()
           where id = $1::text`,
          [job.id, quote.provider_id, quote.id]
        );
        await client.query(
          `insert into public.job_status_history (id, job_id, actor_id, from_status, to_status, note)
           values ($1::text, $2::text, $3::text, $4::text, 'ASSIGNED', $5::text)`,
          [
            `jhist-${crypto.randomUUID().slice(0, 8)}`,
            job.id,
            customer.id,
            job.status,
            `Accepted quotation ${quote.id}`,
          ]
        );

        await client.query(
          `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'job_status',$3,$4)`,
          [
            `alt-${crypto.randomUUID().slice(0, 8)}`,
            quote.provider_user_id,
            'Quotation accepted — job assigned',
            `Your quote for "${job.title}" (₦${Number(quote.price_ngn).toLocaleString('en-NG')}) was accepted.`,
          ]
        );
        await client.query(
          `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'job_status',$3,$4)`,
          [
            `alt-${crypto.randomUUID().slice(0, 8)}`,
            customer.id,
            'Provider assigned to job',
            `You accepted a quotation for "${job.title}". Marketly does not hold payment; coordinate scope safely in Inbox.`,
          ]
        );
        for (const comp of declinedRes.rows) {
          await client.query(
            `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'job_quote',$3,$4)`,
            [
              `alt-${crypto.randomUUID().slice(0, 8)}`,
              comp.provider_user_id,
              'Job assigned to another provider',
              `Another quotation was accepted for "${job.title}".`,
            ]
          );
        }

        await client.query('commit');
        return { jobId: job.id, quoteStatus: 'ACCEPTED' };
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const customer = requireActiveLocalProfile(db, userId);
    const s = dbSlice(db);
    const quote = s.jobQuotes.find((q) => q.id === quoteId);
    if (!quote) throw new AppError('Quotation not found.', 404);
    const job = s.jobPosts.find((j) => j.id === quote.jobId);
    if (!job) throw new AppError('Job not found.', 404);
    if (job.customerId !== customer.id) {
      throw new AppError('Only the job customer can accept a quotation.', 403);
    }
    if (!['OPEN', 'QUOTING'].includes(job.status)) {
      throw new AppError('A quotation has already been accepted or job is no longer open.', 409);
    }
    if (!['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(quote.status)) {
      throw new AppError('This quotation cannot be accepted.', 400);
    }

    const now = new Date().toISOString();
    const prevStatus = job.status;
    quote.status = 'ACCEPTED';
    quote.updatedAt = now;

    for (const other of s.jobQuotes) {
      if (
        other.jobId === job.id &&
        other.id !== quote.id &&
        ['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(other.status)
      ) {
        other.status = 'DECLINED';
        other.updatedAt = now;
        notifyUserLocal(
          db,
          other.providerUserId,
          'job_quote',
          'Job assigned to another provider',
          `Another quotation was accepted for "${job.title}".`
        );
      }
    }

    job.status = 'ASSIGNED';
    job.assignedProviderId = quote.providerId;
    job.acceptedQuoteId = quote.id;
    job.updatedAt = now;

    s.jobStatusHistory.unshift({
      id: `jhist-${crypto.randomUUID().slice(0, 8)}`,
      jobId: job.id,
      actorId: customer.id,
      fromStatus: prevStatus,
      toStatus: 'ASSIGNED',
      note: `Accepted quotation ${quote.id}`,
      createdAt: now,
    });

    notifyUserLocal(
      db,
      quote.providerUserId,
      'job_status',
      'Quotation accepted — job assigned',
      `Your quote for "${job.title}" (₦${quote.priceNgn.toLocaleString('en-NG')}) was accepted.`
    );
    notifyUserLocal(
      db,
      customer.id,
      'job_status',
      'Provider assigned to job',
      `You accepted a quotation for "${job.title}".`
    );

    writeLocalDb(db);
    return { jobId: job.id, quoteStatus: 'ACCEPTED' };
  },

  async transitionJobStatus(
    userId: string | null,
    jobId: string,
    nextStatus: JobStatus,
    note?: string
  ): Promise<JobPost> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, userId);
      const jRes = await pool.query('select * from public.job_posts where id = $1::text limit 1', [jobId]);
      const job = jRes.rows[0];
      if (!job) throw new AppError('Job post not found.', 404);

      const provRes = job.assigned_provider_id
        ? await pool.query('select user_id from public.provider_profiles where id = $1::text limit 1', [
            job.assigned_provider_id,
          ])
        : { rows: [] as DbRow[] };
      const assignedUserId = provRes.rows[0]?.user_id as string | undefined;

      const isCustomer = actor.id === job.customer_id;
      const isProvider = Boolean(assignedUserId && actor.id === assignedUserId);
      const isModerator = hasPermission(normalizeRole(actor.role), 'jobs.moderate');

      validateJobTransition(job.status as JobStatus, nextStatus, { isCustomer, isProvider, isModerator }, note);

      const upd = await pool.query(
        'update public.job_posts set status = $2::text, moderation_note = coalesce($3::text, moderation_note), updated_at = now() where id = $1::text returning *',
        [job.id, nextStatus, isModerator && nextStatus === 'REMOVED' ? note?.trim() ?? null : null]
      );
      if (nextStatus === 'COMPLETED' && job.assigned_provider_id && job.status !== 'COMPLETED') {
        await pool.query(
          'update public.provider_profiles set completed_jobs_count = completed_jobs_count + 1 where id = $1::text',
          [job.assigned_provider_id]
        );
      }
      await pool.query(
        `insert into public.job_status_history (id, job_id, actor_id, from_status, to_status, note)
         values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text)`,
        [`jhist-${crypto.randomUUID().slice(0, 8)}`, job.id, actor.id, job.status, nextStatus, note?.trim() || '']
      );
      if (isModerator && nextStatus === 'REMOVED') {
        await pool.query(
          `insert into public.moderation_audit_logs (id, actor_id, action, target_user_id, reason, metadata)
           values ($1::text, $2::text, 'job_moderated', $3::text, $4::text, $5::jsonb)`,
          [
            `aud-${crypto.randomUUID().slice(0, 8)}`,
            actor.id,
            job.customer_id,
            note?.trim() || 'Job removed by moderator',
            JSON.stringify({ jobId: job.id, fromStatus: job.status, toStatus: nextStatus }),
          ]
        );
      }
      return mapJobRow(upd.rows[0]);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, userId);
    const s = dbSlice(db);
    const job = s.jobPosts.find((j) => j.id === jobId);
    if (!job) throw new AppError('Job post not found.', 404);
    const assignedProv = job.assignedProviderId
      ? s.providerProfiles.find((p) => p.id === job.assignedProviderId)
      : undefined;

    const isCustomer = actor.id === job.customerId;
    const isProvider = Boolean(assignedProv && assignedProv.userId === actor.id);
    const isModerator = hasPermission(normalizeRole(actor.role), 'jobs.moderate');

    validateJobTransition(job.status, nextStatus, { isCustomer, isProvider, isModerator }, note);

    const prevStatus = job.status;
    const now = new Date().toISOString();
    job.status = nextStatus;
    if (isModerator && nextStatus === 'REMOVED') {
      job.moderationNote = note?.trim() ?? null;
      db.moderationAuditLogs.unshift({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        actorId: actor.id,
        action: 'job_moderated',
        targetListingId: null,
        targetUserId: job.customerId,
        reportId: null,
        reason: note?.trim() || 'Job removed by moderator',
        metadata: { jobId: job.id, fromStatus: prevStatus, toStatus: nextStatus },
        createdAt: now,
      });
    }
    if (nextStatus === 'COMPLETED' && assignedProv && prevStatus !== 'COMPLETED') {
      assignedProv.completedJobsCount += 1;
    }
    job.updatedAt = now;
    s.jobStatusHistory.unshift({
      id: `jhist-${crypto.randomUUID().slice(0, 8)}`,
      jobId: job.id,
      actorId: actor.id,
      fromStatus: prevStatus,
      toStatus: nextStatus,
      note: note?.trim() ?? '',
      createdAt: now,
    });
    writeLocalDb(db);
    return job;
  },

  async submitServiceReview(
    userId: string | null,
    input: {
      contextType: 'SERVICE' | 'JOB';
      jobId?: string;
      serviceId?: string;
      targetUserId: string;
      rating: number;
      comment: string;
    }
  ): Promise<ServiceReview> {
    if (input.rating < 1 || input.rating > 5) throw new AppError('Rating must be between 1 and 5.', 400);

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const reviewer = await requireActivePostgresUser(pool, userId);
      if (reviewer.id === input.targetUserId) {
        throw new AppError('You cannot review yourself.', 400);
      }

      let reviewerRole: 'customer' | 'provider' = 'customer';
      if (input.contextType === 'JOB') {
        if (!input.jobId) throw new AppError('jobId is required for a job review.', 400);
        const jRes = await pool.query('select * from public.job_posts where id = $1::text limit 1', [
          input.jobId,
        ]);
        const job = jRes.rows[0];
        if (!job || job.status !== 'COMPLETED') {
          throw new AppError('Job reviews unlock only after the job is COMPLETED.', 400);
        }
        const provRes = await pool.query('select user_id from public.provider_profiles where id = $1::text', [
          job.assigned_provider_id,
        ]);
        const providerUserId = provRes.rows[0]?.user_id as string | undefined;
        if (reviewer.id === job.customer_id && input.targetUserId === providerUserId) {
          reviewerRole = 'customer';
        } else if (reviewer.id === providerUserId && input.targetUserId === job.customer_id) {
          reviewerRole = 'provider';
        } else {
          throw new AppError('Only verified parties to the completed job can submit a review.', 403);
        }

        const dupRes = await pool.query(
          'select 1 from public.service_reviews where job_id = $1::text and reviewer_id = $2::text',
          [input.jobId, reviewer.id]
        );
        if (dupRes.rowCount) {
          throw new AppError('You have already submitted a review for this completed job.', 409);
        }
      } else {
        if (!input.serviceId) throw new AppError('serviceId is required for a service review.', 400);
        const convRes = await pool.query(
          `select 1 from public.conversations
           where context_type = 'SERVICE_OFFERING' and context_id = $1::text
             and ((buyer_id = $2::text and seller_id = $3::text) or (seller_id = $2::text and buyer_id = $3::text))`,
          [input.serviceId, reviewer.id, input.targetUserId]
        );
        if (!convRes.rowCount) {
          throw new AppError('Discuss this service in Inbox before leaving a verified review.', 403);
        }
      }

      const id = `srev-${crypto.randomUUID().slice(0, 8)}`;
      const res = await pool.query(
        `insert into public.service_reviews (
          id, context_type, target_user_id, reviewer_id, reviewer_role, job_id, service_id, rating, comment
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
        [
          id,
          input.contextType,
          input.targetUserId,
          reviewer.id,
          reviewerRole,
          input.jobId ?? null,
          input.serviceId ?? null,
          input.rating,
          input.comment.trim(),
        ]
      );
      await notifyUserPg(
        pool,
        input.targetUserId,
        'review_posted',
        `New ${input.rating}-star ${input.contextType.toLowerCase()} review`,
        `${reviewer.fullName} left a verified review.`
      );
      return { ...mapServiceReviewRow(res.rows[0]), reviewerName: reviewer.fullName };
    }

    const db = readLocalDb();
    const reviewer = requireActiveLocalProfile(db, userId);
    if (reviewer.id === input.targetUserId) {
      throw new AppError('You cannot review yourself.', 400);
    }
    const s = dbSlice(db);
    let reviewerRole: 'customer' | 'provider' = 'customer';

    if (input.contextType === 'JOB') {
      if (!input.jobId) throw new AppError('jobId is required for a job review.', 400);
      const job = s.jobPosts.find((j) => j.id === input.jobId);
      if (!job || job.status !== 'COMPLETED') {
        throw new AppError('Job reviews unlock only after the job is COMPLETED.', 400);
      }
      const prov = s.providerProfiles.find((p) => p.id === job.assignedProviderId);
      if (reviewer.id === job.customerId && prov && input.targetUserId === prov.userId) {
        reviewerRole = 'customer';
      } else if (prov && reviewer.id === prov.userId && input.targetUserId === job.customerId) {
        reviewerRole = 'provider';
      } else {
        throw new AppError('Only verified parties to the completed job can submit a review.', 403);
      }
      if (s.serviceReviews.some((r) => r.jobId === input.jobId && r.reviewerId === reviewer.id)) {
        throw new AppError('You have already submitted a review for this completed job.', 409);
      }
    } else {
      if (!input.serviceId) throw new AppError('serviceId is required for a service review.', 400);
      const hasConv = db.conversations.some(
        (c) =>
          c.contextType === 'SERVICE_OFFERING' &&
          c.contextId === input.serviceId &&
          ((c.buyerId === reviewer.id && c.sellerId === input.targetUserId) ||
            (c.sellerId === reviewer.id && c.buyerId === input.targetUserId))
      );
      if (!hasConv) {
        throw new AppError('Discuss this service in Inbox before leaving a verified review.', 403);
      }
    }

    const rev: ServiceReview = {
      id: `srev-${crypto.randomUUID().slice(0, 8)}`,
      contextType: input.contextType,
      targetUserId: input.targetUserId,
      reviewerId: reviewer.id,
      reviewerName: reviewer.fullName,
      reviewerRole,
      jobId: input.jobId ?? null,
      serviceId: input.serviceId ?? null,
      rating: input.rating,
      comment: input.comment.trim(),
      createdAt: new Date().toISOString(),
    };
    s.serviceReviews.unshift(rev);
    notifyUserLocal(
      db,
      input.targetUserId,
      'review_posted',
      `New ${input.rating}-star ${input.contextType.toLowerCase()} review`,
      `${reviewer.fullName} left a verified review.`
    );
    writeLocalDb(db);
    return rev;
  },
};

function validateJobTransition(
  from: JobStatus,
  to: JobStatus,
  roles: { isCustomer: boolean; isProvider: boolean; isModerator: boolean },
  note?: string
) {
  if (roles.isModerator && (to === 'REMOVED' || from === 'DISPUTED')) {
    if (!note || note.trim().length < 3) {
      throw new AppError('Moderator job actions require a clear reason.', 400);
    }
    return;
  }
  if (roles.isProvider && !roles.isCustomer) {
    if (from === 'ASSIGNED' && to === 'IN_PROGRESS') return;
    if (from === 'IN_PROGRESS' && to === 'COMPLETION_REQUESTED') return;
    if (['ASSIGNED', 'IN_PROGRESS'].includes(from) && to === 'DISPUTED') return;
    throw new AppError(`Assigned provider cannot transition job from ${from} to ${to}.`, 403);
  }
  if (roles.isCustomer) {
    if (['DRAFT', 'OPEN', 'QUOTING', 'ASSIGNED'].includes(from) && to === 'CANCELLED') return;
    if (['COMPLETION_REQUESTED', 'IN_PROGRESS'].includes(from) && to === 'COMPLETED') return;
    if (['ASSIGNED', 'IN_PROGRESS', 'COMPLETION_REQUESTED'].includes(from) && to === 'DISPUTED') return;
    throw new AppError(`Customer cannot transition job from ${from} to ${to}.`, 403);
  }
  throw new AppError('You do not have permission to update this job status.', 403);
}

async function matchProvidersForJobPg(pool: Pool, job: JobPost): Promise<void> {
  const res = await pool.query(
    'select user_id, categories, locations_covered from public.provider_profiles where is_active = true and user_id <> $1::text',
    [job.customerId]
  );
  for (const r of res.rows) {
    const cats = Array.isArray(r.categories) ? (r.categories as string[]) : [];
    const locs = Array.isArray(r.locations_covered) ? (r.locations_covered as string[]) : [];
    const catMatch = cats.includes(job.category);
    const locMatch =
      locs.length === 0 ||
      locs.some((l) => l.toLowerCase().includes(job.state.toLowerCase()) || l.toLowerCase().includes(job.city.toLowerCase()));
    if (catMatch && locMatch) {
      await notifyUserPg(
        pool,
        r.user_id,
        'job_match',
        `New matching ${getServiceCategoryLabel(job.category)} job`,
        `"${job.title}" in ${job.city}, ${job.state}. Submit your quote on Marketly.`
      );
    }
  }
}

function matchProvidersForJobLocal(db: LocalDatabase, job: JobPost): void {
  const s = dbSlice(db);
  for (const p of s.providerProfiles) {
    if (!p.isActive || p.userId === job.customerId) continue;
    const catMatch = p.categories.includes(job.category);
    const locMatch =
      p.locationsCovered.length === 0 ||
      p.locationsCovered.some(
        (l) => l.toLowerCase().includes(job.state.toLowerCase()) || l.toLowerCase().includes(job.city.toLowerCase())
      );
    if (catMatch && locMatch) {
      notifyUserLocal(
        db,
        p.userId,
        'job_match',
        `New matching ${getServiceCategoryLabel(job.category)} job`,
        `"${job.title}" in ${job.city}, ${job.state}. Submit your quote on Marketly.`
      );
    }
  }
}
