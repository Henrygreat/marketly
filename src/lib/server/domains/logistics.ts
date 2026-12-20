import crypto from 'node:crypto';
import type {
  DeliveryOriginCountry,
  DeliveryScope,
  LogisticsCapability,
  ShipmentStatus,
} from '@/lib/logistics';
import { hasPermission, normalizeRole } from '@/lib/rbac';
import { AppError } from '@/lib/server/errors';
import { hashCode } from '@/lib/server/password';
import { ensurePostgresReady, requireActivePostgresUser } from '@/lib/server/postgres-store';
import { isPostgresEnabled } from '@/lib/server/repository';
import type { LocalDatabase } from '@/lib/server/seed-data';
import {
  readLocalDb,
  requireActiveLocalProfile,
  writeLocalDb,
} from '@/lib/server/store';
import type {
  DeliveryRequest,
  DeliveryRoutePartnerMatch,
  LogisticsCoverage,
  LogisticsPartner,
  LogisticsPartnerMember,
  LogisticsQuote,
  LogisticsReview,
  Shipment,
  ShipmentDispute,
  ShipmentEvent,
} from '@/lib/types';

export interface LocalLogisticsSlice {
  logisticsPartners?: LogisticsPartner[];
  logisticsPartnerMembers?: LogisticsPartnerMember[];
  logisticsCoverage?: LogisticsCoverage[];
  deliveryRequests?: DeliveryRequest[];
  logisticsQuotes?: LogisticsQuote[];
  shipments?: Array<Shipment & { collectionOtpHash: string; deliveryOtpHash: string }>;
  shipmentEvents?: ShipmentEvent[];
  shipmentDisputes?: ShipmentDispute[];
  logisticsReviews?: LogisticsReview[];
}

function slice(db: LocalDatabase): Required<LocalLogisticsSlice> {
  const ext = db as LocalDatabase & LocalLogisticsSlice;
  ext.logisticsPartners ??= [];
  ext.logisticsPartnerMembers ??= [];
  ext.logisticsCoverage ??= [];
  ext.deliveryRequests ??= [];
  ext.logisticsQuotes ??= [];
  ext.shipments ??= [];
  ext.shipmentEvents ??= [];
  ext.shipmentDisputes ??= [];
  ext.logisticsReviews ??= [];
  return ext as Required<LocalLogisticsSlice>;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
}

function generate6DigitOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

function maskBankAccount(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 4) return '****';
  return `******${trimmed.slice(-4)}`;
}

type DbRow = Record<string, any>;

function mapPartner(r: DbRow): LogisticsPartner {
  return {
    id: r.id,
    ownerUserId: r.owner_user_id,
    companyName: r.company_name,
    slug: r.slug,
    cacNumber: r.cac_number,
    taxId: r.tax_id ?? '',
    registeredAddress: r.registered_address,
    representativeName: r.representative_name,
    licences: Array.isArray(r.licences) ? r.licences : [],
    insurancePolicy: r.insurance_policy ?? '',
    bankName: r.bank_name ?? '',
    bankAccountMasked: r.bank_account_masked ?? '',
    vehicleTypes: Array.isArray(r.vehicle_types) ? r.vehicle_types : [],
    serviceCapabilities: Array.isArray(r.service_capabilities) ? r.service_capabilities : [],
    customsCapable: Boolean(r.customs_capable),
    workingHours: r.working_hours ?? '',
    maxWeightKg: Number(r.max_weight_kg ?? 500),
    parcelLimits: r.parcel_limits ?? '',
    pricingModel: r.pricing_model ?? '',
    lossDamagePolicy: r.loss_damage_policy ?? '',
    status: r.status,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
    rejectionReason: r.rejection_reason ?? null,
    completedDeliveriesCount: Number(r.completed_deliveries_count ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function normalizeOriginCountry(
  raw: string | null | undefined,
  scope: DeliveryScope
): DeliveryOriginCountry {
  if (
    raw === 'United Kingdom' ||
    raw === 'United States' ||
    raw === 'China' ||
    raw === 'Nigeria'
  ) {
    return raw;
  }
  return scope === 'international' ? 'United Kingdom' : 'Nigeria';
}

function mapCoverage(r: DbRow): LogisticsCoverage {
  return {
    id: r.id,
    partnerId: r.partner_id,
    originCountry:
      r.origin_country === 'United Kingdom' ||
      r.origin_country === 'United States' ||
      r.origin_country === 'China'
        ? r.origin_country
        : 'Nigeria',
    originState: r.origin_state,
    originCity: r.origin_city ?? '',
    destinationState: r.destination_state,
    destinationCity: r.destination_city ?? '',
    routeType: r.route_type,
    estimatedHours: Number(r.estimated_hours ?? 48),
    isActive: Boolean(r.is_active),
  };
}

export function matchApprovedPartnersToRoute(
  route: {
    scope: DeliveryScope;
    originCountry: DeliveryOriginCountry;
    pickupState: string;
    destinationState: string;
    weightKg: number;
  },
  partners: LogisticsPartner[],
  coverageRows: LogisticsCoverage[]
): DeliveryRoutePartnerMatch[] {
  const matches: DeliveryRoutePartnerMatch[] = [];
  const pickupLower = route.pickupState.trim().toLowerCase();
  const destLower = route.destinationState.trim().toLowerCase();
  const originLower = route.originCountry.trim().toLowerCase();

  for (const partner of partners) {
    if (partner.status !== 'APPROVED') continue;
    if (partner.maxWeightKg > 0 && route.weightKg > partner.maxWeightKg) continue;

    const routes = coverageRows.filter((c) => c.partnerId === partner.id && c.isActive);

    if (route.scope === 'international') {
      if (!partner.serviceCapabilities.includes('INTERNATIONAL')) continue;
      const intlMatch = routes.find(
        (c) =>
          c.routeType === 'INTERNATIONAL' &&
          (c.originCountry.toLowerCase() === originLower ||
            c.originState.trim().toLowerCase() === originLower)
      );
      if (intlMatch) {
        matches.push({
          id: partner.id,
          companyName: partner.companyName,
          slug: partner.slug,
          estimatedHours: intlMatch.estimatedHours,
          customsCapable: partner.customsCapable,
        });
      }
      continue;
    }

    const domesticRoutes = routes.filter(
      (c) => c.routeType !== 'INTERNATIONAL' && c.originCountry === 'Nigeria'
    );
    const sameState = pickupLower === destLower;

    if (domesticRoutes.length > 0) {
      const hit = domesticRoutes.find((c) => {
        const o = c.originState.trim().toLowerCase();
        const d = c.destinationState.trim().toLowerCase();
        return (o === pickupLower || o === 'all') && (d === destLower || d === 'all');
      });
      if (hit) {
        matches.push({
          id: partner.id,
          companyName: partner.companyName,
          slug: partner.slug,
          estimatedHours: hit.estimatedHours,
          customsCapable: partner.customsCapable,
        });
      }
    } else if (
      sameState
        ? partner.serviceCapabilities.includes('SAME_CITY') ||
          partner.serviceCapabilities.includes('SCHEDULED') ||
          partner.serviceCapabilities.includes('HEAVY_ITEM')
        : partner.serviceCapabilities.includes('INTERSTATE') ||
          partner.serviceCapabilities.includes('HEAVY_ITEM')
    ) {
      matches.push({
        id: partner.id,
        companyName: partner.companyName,
        slug: partner.slug,
        estimatedHours: null,
        customsCapable: partner.customsCapable,
      });
    }
  }

  return matches;
}

function attachRouteMatches(
  req: DeliveryRequest,
  partners: LogisticsPartner[],
  coverageRows: LogisticsCoverage[]
): DeliveryRequest {
  const matchingPartners = matchApprovedPartnersToRoute(
    {
      scope: req.scope,
      originCountry: req.originCountry,
      pickupState: req.pickupState,
      destinationState: req.destinationState,
      weightKg: req.weightKg,
    },
    partners,
    coverageRows
  );
  return {
    ...req,
    matchingPartners,
    coverageStatus: matchingPartners.length > 0 ? 'MATCHED' : 'AWAITING_PROVIDER',
  };
}

function mapRequest(r: DbRow, canSeeExactAddresses: boolean): DeliveryRequest {
  const scope: DeliveryScope = r.scope === 'international' ? 'international' : 'within_nigeria';
  const originCountry = normalizeOriginCountry(r.origin_country, scope);
  return {
    id: r.id,
    customerId: r.customer_id,
    referenceType: r.reference_type,
    referenceId: r.reference_id ?? null,
    scope,
    originCountry,
    pickupState: r.pickup_state,
    pickupCity: r.pickup_city,
    pickupArea: r.pickup_area,
    exactPickupAddress: canSeeExactAddresses ? r.exact_pickup_address : null,
    destinationState: r.destination_state,
    destinationCity: r.destination_city,
    destinationArea: r.destination_area,
    exactDestinationAddress: canSeeExactAddresses ? r.exact_destination_address : null,
    parcelCategory: r.parcel_category,
    itemDescription: r.item_description ?? '',
    weightKg: Number(r.weight_kg ?? 1),
    dimensionsCm: r.dimensions_cm ?? '',
    declaredValueNgn: Number(r.declared_value_ngn ?? 0),
    isFragileOrHighValue: Boolean(r.is_fragile_or_high_value),
    preferredCollectionDate: r.preferred_collection_date ?? null,
    urgency: r.urgency,
    insuranceRequired: Boolean(r.insurance_required),
    photos: Array.isArray(r.photos) ? r.photos : [],
    specialInstructions: r.special_instructions ?? '',
    status: r.status,
    appointedPartnerId: r.appointed_partner_id ?? null,
    acceptedQuoteId: r.accepted_quote_id ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapQuote(r: DbRow): LogisticsQuote {
  return {
    id: r.id,
    requestId: r.request_id,
    partnerId: r.partner_id,
    partnerName: r.company_name ?? undefined,
    submittedByUserId: r.submitted_by_user_id,
    baseChargeNgn: Number(r.base_charge_ngn),
    distanceChargeNgn: Number(r.distance_charge_ngn),
    weightChargeNgn: Number(r.weight_charge_ngn),
    handlingFeeNgn: Number(r.handling_fee_ngn),
    insuranceFeeNgn: Number(r.insurance_fee_ngn),
    customsEstimateNgn: Number(r.customs_estimate_ngn),
    totalCostNgn: Number(r.total_cost_ngn),
    dutiesMode: r.duties_mode,
    expectedCollection: r.expected_collection,
    estimatedDelivery: r.estimated_delivery,
    note: r.note ?? '',
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapShipment(r: DbRow, isCustomerOwner: boolean): Shipment {
  return {
    id: r.id,
    requestId: r.request_id,
    quoteId: r.quote_id,
    customerId: r.customer_id,
    partnerId: r.partner_id,
    partnerName: r.company_name ?? undefined,
    trackingCode: r.tracking_code,
    status: r.status,
    collectionOtpPreview: isCustomerOwner ? r.collection_otp_preview ?? null : null,
    deliveryOtpPreview: isCustomerOwner ? r.delivery_otp_preview ?? null : null,
    collectionPhotos: Array.isArray(r.collection_photos) ? r.collection_photos : [],
    deliveryPhotos: Array.isArray(r.delivery_photos) ? r.delivery_photos : [],
    packageConditionNotes: r.package_condition_notes ?? '',
    recipientConfirmed: Boolean(r.recipient_confirmed),
    podNote: r.pod_note ?? '',
    deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function sanitizeLocalRequest(
  req: DeliveryRequest,
  viewerId: string | null,
  isStaff: boolean,
  viewerPartnerIds: Set<string>
): DeliveryRequest {
  const canSee =
    isStaff ||
    (Boolean(viewerId) && req.customerId === viewerId) ||
    (Boolean(req.appointedPartnerId) && viewerPartnerIds.has(req.appointedPartnerId!));
  if (canSee) return req;
  return {
    ...req,
    exactPickupAddress: null,
    exactDestinationAddress: null,
  };
}

export interface RegisterPartnerInput {
  companyName: string;
  cacNumber: string;
  taxId?: string;
  registeredAddress: string;
  representativeName: string;
  licences?: string[];
  insurancePolicy: string;
  bankName: string;
  bankAccountNumber: string;
  vehicleTypes: string[];
  serviceCapabilities: LogisticsCapability[];
  customsCapable: boolean;
  workingHours: string;
  maxWeightKg: number;
  parcelLimits?: string;
  pricingModel: string;
  lossDamagePolicy: string;
  routes?: Array<{
    originCountry?: DeliveryOriginCountry;
    originState: string;
    originCity?: string;
    destinationState: string;
    destinationCity?: string;
    routeType: LogisticsCapability;
    estimatedHours: number;
  }>;
}

export const logisticsStore = {
  async registerPartner(userId: string | null, input: RegisterPartnerInput): Promise<LogisticsPartner> {
    const bankMasked = maskBankAccount(input.bankAccountNumber);
    const baseSlug = slugify(input.companyName) || `partner-${crypto.randomUUID().slice(0, 6)}`;

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const owner = await requireActivePostgresUser(pool, userId);
      const slugCheck = await pool.query('select 1 from public.logistics_partners where slug = $1::text', [
        baseSlug,
      ]);
      const finalSlug = slugCheck.rowCount ? `${baseSlug}-${crypto.randomUUID().slice(0, 4)}` : baseSlug;
      const partnerId = `lp-${crypto.randomUUID().slice(0, 8)}`;

      const client = await pool.connect();
      try {
        await client.query('begin');
        const ins = await client.query(
          `insert into public.logistics_partners (
            id, owner_user_id, company_name, slug, cac_number, tax_id, registered_address,
            representative_name, licences, insurance_policy, bank_name, bank_account_masked,
            vehicle_types, service_capabilities, customs_capable, working_hours, max_weight_kg,
            parcel_limits, pricing_model, loss_damage_policy, status
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'PENDING') returning *`,
          [
            partnerId,
            owner.id,
            input.companyName.trim(),
            finalSlug,
            input.cacNumber.trim(),
            input.taxId?.trim() ?? '',
            input.registeredAddress.trim(),
            input.representativeName.trim(),
            JSON.stringify(input.licences ?? []),
            input.insurancePolicy.trim(),
            input.bankName.trim(),
            bankMasked,
            JSON.stringify(input.vehicleTypes),
            JSON.stringify(input.serviceCapabilities),
            input.customsCapable,
            input.workingHours.trim(),
            input.maxWeightKg,
            input.parcelLimits?.trim() ?? '',
            input.pricingModel.trim(),
            input.lossDamagePolicy.trim(),
          ]
        );
        await client.query(
          `insert into public.logistics_partner_members (id, partner_id, user_id, member_role)
           values ($1::text, $2::text, $3::text, 'OWNER')`,
          [`lpm-${crypto.randomUUID().slice(0, 8)}`, partnerId, owner.id]
        );
        for (const rt of input.routes ?? []) {
          const covOriginCountry: DeliveryOriginCountry =
            rt.originCountry ??
            (rt.originState === 'United Kingdom' ||
            rt.originState === 'United States' ||
            rt.originState === 'China'
              ? rt.originState
              : 'Nigeria');
          await client.query(
            `insert into public.logistics_coverage (
              id, partner_id, origin_country, origin_state, origin_city, destination_state, destination_city, route_type, estimated_hours
            ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              `lcov-${crypto.randomUUID().slice(0, 8)}`,
              partnerId,
              covOriginCountry,
              rt.originState,
              rt.originCity ?? '',
              rt.destinationState,
              rt.destinationCity ?? '',
              rt.routeType,
              rt.estimatedHours,
            ]
          );
        }
        await client.query('commit');
        return mapPartner(ins.rows[0]);
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const owner = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const conflict = s.logisticsPartners.some((p) => p.slug === baseSlug);
    const finalSlug = conflict ? `${baseSlug}-${crypto.randomUUID().slice(0, 4)}` : baseSlug;
    const now = new Date().toISOString();
    const partnerId = `lp-${crypto.randomUUID().slice(0, 8)}`;

    const created: LogisticsPartner = {
      id: partnerId,
      ownerUserId: owner.id,
      companyName: input.companyName.trim(),
      slug: finalSlug,
      cacNumber: input.cacNumber.trim(),
      taxId: input.taxId?.trim() ?? '',
      registeredAddress: input.registeredAddress.trim(),
      representativeName: input.representativeName.trim(),
      licences: input.licences ?? [],
      insurancePolicy: input.insurancePolicy.trim(),
      bankName: input.bankName.trim(),
      bankAccountMasked: bankMasked,
      vehicleTypes: input.vehicleTypes,
      serviceCapabilities: input.serviceCapabilities,
      customsCapable: input.customsCapable,
      workingHours: input.workingHours.trim(),
      maxWeightKg: input.maxWeightKg,
      parcelLimits: input.parcelLimits?.trim() ?? '',
      pricingModel: input.pricingModel.trim(),
      lossDamagePolicy: input.lossDamagePolicy.trim(),
      status: 'PENDING',
      approvedBy: null,
      approvedAt: null,
      rejectionReason: null,
      completedDeliveriesCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    s.logisticsPartners.unshift(created);
    s.logisticsPartnerMembers.push({
      id: `lpm-${crypto.randomUUID().slice(0, 8)}`,
      partnerId,
      userId: owner.id,
      memberRole: 'OWNER',
      isActive: true,
      createdAt: now,
    });
    for (const rt of input.routes ?? []) {
      const covOriginCountry: DeliveryOriginCountry =
        rt.originCountry ??
        (rt.originState === 'United Kingdom' ||
        rt.originState === 'United States' ||
        rt.originState === 'China'
          ? rt.originState
          : 'Nigeria');
      s.logisticsCoverage.push({
        id: `lcov-${crypto.randomUUID().slice(0, 8)}`,
        partnerId,
        originCountry: covOriginCountry,
        originState: rt.originState,
        originCity: rt.originCity ?? '',
        destinationState: rt.destinationState,
        destinationCity: rt.destinationCity ?? '',
        routeType: rt.routeType,
        estimatedHours: rt.estimatedHours,
        isActive: true,
      });
    }
    writeLocalDb(db);
    return created;
  },

  async addPartnerMember(
    actorId: string | null,
    partnerId: string,
    emailOrUserId: string,
    memberRole: 'MANAGER' | 'DISPATCHER' | 'RIDER'
  ): Promise<LogisticsPartnerMember> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      const authCheck = await pool.query(
        `select 1 from public.logistics_partner_members
         where partner_id = $1::text and user_id = $2::text and member_role in ('OWNER', 'MANAGER') and is_active = true`,
        [partnerId, actor.id]
      );
      if (!authCheck.rowCount) throw new AppError('Only company owners or managers can add staff.', 403);
      const uRes = await pool.query(
        'select id, full_name, email from public.profiles where id = $1::text or lower(email) = lower($1::text) limit 1',
        [emailOrUserId.trim()]
      );
      const targetUser = uRes.rows[0];
      if (!targetUser) throw new AppError('Staff account not found on Marketly.', 404);
      const id = `lpm-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.logistics_partner_members (id, partner_id, user_id, member_role)
         values ($1::text, $2::text, $3::text, $4::text)
         on conflict (partner_id, user_id) do update set member_role = excluded.member_role, is_active = true
         returning *`,
        [id, partnerId, targetUser.id, memberRole]
      );
      return {
        id: ins.rows[0].id,
        partnerId,
        userId: targetUser.id,
        memberName: targetUser.full_name,
        memberEmail: targetUser.email,
        memberRole,
        isActive: true,
        createdAt: new Date(ins.rows[0].created_at).toISOString(),
      };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    const s = slice(db);
    const canManage = s.logisticsPartnerMembers.some(
      (m) =>
        m.partnerId === partnerId &&
        m.userId === actor.id &&
        m.isActive &&
        (m.memberRole === 'OWNER' || m.memberRole === 'MANAGER')
    );
    if (!canManage) throw new AppError('Only company owners or managers can add staff.', 403);
    const targetUser = db.profiles.find(
      (p) => p.id === emailOrUserId.trim() || p.email.toLowerCase() === emailOrUserId.trim().toLowerCase()
    );
    if (!targetUser) throw new AppError('Staff account not found on Marketly.', 404);

    const existing = s.logisticsPartnerMembers.find(
      (m) => m.partnerId === partnerId && m.userId === targetUser.id
    );
    if (existing) {
      existing.memberRole = memberRole;
      existing.isActive = true;
      writeLocalDb(db);
      return existing;
    }
    const member: LogisticsPartnerMember = {
      id: `lpm-${crypto.randomUUID().slice(0, 8)}`,
      partnerId,
      userId: targetUser.id,
      memberName: targetUser.fullName,
      memberRole,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    s.logisticsPartnerMembers.push(member);
    writeLocalDb(db);
    return member;
  },

  async verifyPartnerDecision(
    actorId: string | null,
    partnerId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED',
    reason: string
  ): Promise<LogisticsPartner> {
    if (!reason || reason.trim().length < 3) {
      throw new AppError('Verification reason is required.', 400);
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'logistics.verify')) {
        throw new AppError('Forbidden: requires logistics.verify permission.', 403);
      }
      const client = await pool.connect();
      try {
        await client.query('begin');
        const upd = await client.query(
          `update public.logistics_partners
           set status = $2::text,
               approved_by = case when $2::text = 'APPROVED' then $3::text else approved_by end,
               approved_at = case when $2::text = 'APPROVED' then now() else approved_at end,
               rejection_reason = case when $2::text <> 'APPROVED' then $4::text else null end,
               updated_at = now()
           where id = $1::text returning *`,
          [partnerId, decision, actor.id, reason.trim()]
        );
        const partner = upd.rows[0];
        if (!partner) throw new AppError('Logistics partner not found.', 404);
        await client.query(
          'update public.profiles set verified_logistics_partner = $2::boolean, updated_at = now() where id = $1::text',
          [partner.owner_user_id, decision === 'APPROVED']
        );
        await client.query(
          `insert into public.moderation_audit_logs (id, actor_id, action, target_user_id, reason, metadata)
           values ($1::text, $2::text, 'logistics_partner_verified', $3::text, $4::text, $5::jsonb)`,
          [
            `aud-${crypto.randomUUID().slice(0, 8)}`,
            actor.id,
            partner.owner_user_id,
            reason.trim(),
            JSON.stringify({ partnerId, decision }),
          ]
        );
        await client.query(
          `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'logistics_update',$3,$4)`,
          [
            `alt-${crypto.randomUUID().slice(0, 8)}`,
            partner.owner_user_id,
            `Logistics partner status: ${decision}`,
            `${partner.company_name} is now ${decision}: ${reason.trim()}`,
          ]
        );
        await client.query('commit');
        return mapPartner(partner);
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'logistics.verify')) {
      throw new AppError('Forbidden: requires logistics.verify permission.', 403);
    }
    const s = slice(db);
    const partner = s.logisticsPartners.find((p) => p.id === partnerId);
    if (!partner) throw new AppError('Logistics partner not found.', 404);
    const now = new Date().toISOString();
    partner.status = decision;
    if (decision === 'APPROVED') {
      partner.approvedBy = actor.id;
      partner.approvedAt = now;
      partner.rejectionReason = null;
    } else {
      partner.rejectionReason = reason.trim();
    }
    partner.updatedAt = now;
    const owner = db.profiles.find((u) => u.id === partner.ownerUserId);
    if (owner) owner.verifiedLogisticsPartner = decision === 'APPROVED';

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'logistics_partner_verified',
      targetListingId: null,
      targetUserId: partner.ownerUserId,
      reportId: null,
      reason: reason.trim(),
      metadata: { partnerId, decision },
      createdAt: now,
    });
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: partner.ownerUserId,
      type: 'logistics_update' as never,
      title: `Logistics partner status: ${decision}`,
      body: `${partner.companyName} is now ${decision}: ${reason.trim()}`,
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    writeLocalDb(db);
    return partner;
  },

  async listPartners(opts: { viewerId?: string | null; scope: 'public' | 'mine' | 'admin' }) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      if (opts.scope === 'admin') {
        const actor = await requireActivePostgresUser(pool, opts.viewerId ?? null);
        if (!hasPermission(normalizeRole(actor.role), 'logistics.verify')) {
          throw new AppError('Forbidden: requires logistics.verify permission.', 403);
        }
        const res = await pool.query('select * from public.logistics_partners order by created_at desc');
        return res.rows.map(mapPartner);
      }
      if (opts.scope === 'mine') {
        const actor = await requireActivePostgresUser(pool, opts.viewerId ?? null);
        const res = await pool.query(
          `select distinct lp.* from public.logistics_partners lp
           join public.logistics_partner_members m on m.partner_id = lp.id
           where m.user_id = $1::text and m.is_active = true
           order by lp.created_at desc`,
          [actor.id]
        );
        return res.rows.map(mapPartner);
      }
      const res = await pool.query(
        "select * from public.logistics_partners where status = 'APPROVED' order by completed_deliveries_count desc, created_at desc"
      );
      return res.rows.map(mapPartner);
    }

    const db = readLocalDb();
    const s = slice(db);
    if (opts.scope === 'admin') {
      const actor = requireActiveLocalProfile(db, opts.viewerId ?? null);
      if (!hasPermission(normalizeRole(actor.role), 'logistics.verify')) {
        throw new AppError('Forbidden: requires logistics.verify permission.', 403);
      }
      return s.logisticsPartners;
    }
    if (opts.scope === 'mine') {
      const actor = requireActiveLocalProfile(db, opts.viewerId ?? null);
      const myPartnerIds = new Set(
        s.logisticsPartnerMembers
          .filter((m) => m.userId === actor.id && m.isActive)
          .map((m) => m.partnerId)
      );
      return s.logisticsPartners.filter((p) => myPartnerIds.has(p.id));
    }
    return s.logisticsPartners.filter((p) => p.status === 'APPROVED');
  },

  async checkRouteCoverage(route: {
    scope: DeliveryScope;
    originCountry: DeliveryOriginCountry;
    pickupState: string;
    destinationState: string;
    weightKg?: number;
  }): Promise<{
    matchingPartners: DeliveryRoutePartnerMatch[];
    coverageStatus: 'MATCHED' | 'AWAITING_PROVIDER';
  }> {
    const weight = route.weightKg ?? 1;
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const [pRes, cRes] = await Promise.all([
        pool.query("select * from public.logistics_partners where status = 'APPROVED'"),
        pool.query('select * from public.logistics_coverage where is_active = true'),
      ]);
      const matchingPartners = matchApprovedPartnersToRoute(
        { ...route, weightKg: weight },
        pRes.rows.map(mapPartner),
        cRes.rows.map(mapCoverage)
      );
      return {
        matchingPartners,
        coverageStatus: matchingPartners.length > 0 ? 'MATCHED' : 'AWAITING_PROVIDER',
      };
    }

    const db = readLocalDb();
    const s = slice(db);
    const matchingPartners = matchApprovedPartnersToRoute(
      { ...route, weightKg: weight },
      s.logisticsPartners,
      s.logisticsCoverage
    );
    return {
      matchingPartners,
      coverageStatus: matchingPartners.length > 0 ? 'MATCHED' : 'AWAITING_PROVIDER',
    };
  },

  async createDeliveryRequest(
    userId: string | null,
    input: {
      referenceType: 'LISTING' | 'JOB_POST' | 'ABROAD_REQUEST' | 'STANDALONE';
      referenceId?: string | null;
      scope?: DeliveryScope;
      originCountry?: DeliveryOriginCountry;
      pickupState: string;
      pickupCity: string;
      pickupArea: string;
      exactPickupAddress: string;
      destinationState: string;
      destinationCity: string;
      destinationArea: string;
      exactDestinationAddress: string;
      parcelCategory: string;
      itemDescription?: string;
      weightKg: number;
      dimensionsCm?: string;
      declaredValueNgn: number;
      isFragileOrHighValue?: boolean;
      preferredCollectionDate?: string | null;
      urgency: 'same_day' | 'scheduled' | 'standard' | 'express';
      insuranceRequired?: boolean;
      photos?: string[];
      specialInstructions?: string;
    }
  ): Promise<DeliveryRequest> {
    const scope: DeliveryScope = input.scope === 'international' ? 'international' : 'within_nigeria';
    const originCountry = normalizeOriginCountry(input.originCountry, scope);
    if (scope === 'international' && originCountry === 'Nigeria') {
      throw new AppError(
        'International shipping requires selecting United Kingdom, United States, or China as the origin country.',
        400
      );
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const customer = await requireActivePostgresUser(pool, userId);
      const id = `deliv-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.delivery_requests (
          id, customer_id, reference_type, reference_id, scope, origin_country,
          pickup_state, pickup_city, pickup_area, exact_pickup_address,
          destination_state, destination_city, destination_area, exact_destination_address,
          parcel_category, item_description, weight_kg, dimensions_cm, declared_value_ngn,
          is_fragile_or_high_value, preferred_collection_date, urgency, insurance_required,
          photos, special_instructions, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,'QUOTE_REQUESTED')
        returning *`,
        [
          id,
          customer.id,
          input.referenceType,
          input.referenceId ?? null,
          scope,
          originCountry,
          input.pickupState.trim(),
          input.pickupCity.trim(),
          input.pickupArea.trim(),
          input.exactPickupAddress.trim(),
          input.destinationState.trim(),
          input.destinationCity.trim(),
          input.destinationArea.trim(),
          input.exactDestinationAddress.trim(),
          input.parcelCategory.trim(),
          input.itemDescription?.trim() ?? '',
          input.weightKg,
          input.dimensionsCm?.trim() ?? '',
          input.declaredValueNgn,
          Boolean(input.isFragileOrHighValue),
          input.preferredCollectionDate ?? null,
          input.urgency,
          Boolean(input.insuranceRequired),
          JSON.stringify(input.photos ?? []),
          input.specialInstructions?.trim() ?? '',
        ]
      );
      const base = mapRequest(ins.rows[0], true);
      const cov = await this.checkRouteCoverage({
        scope: base.scope,
        originCountry: base.originCountry,
        pickupState: base.pickupState,
        destinationState: base.destinationState,
        weightKg: base.weightKg,
      });
      return { ...base, ...cov };
    }

    const db = readLocalDb();
    const customer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const now = new Date().toISOString();
    const req: DeliveryRequest = {
      id: `deliv-${crypto.randomUUID().slice(0, 8)}`,
      customerId: customer.id,
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      scope,
      originCountry,
      pickupState: input.pickupState.trim(),
      pickupCity: input.pickupCity.trim(),
      pickupArea: input.pickupArea.trim(),
      exactPickupAddress: input.exactPickupAddress.trim(),
      destinationState: input.destinationState.trim(),
      destinationCity: input.destinationCity.trim(),
      destinationArea: input.destinationArea.trim(),
      exactDestinationAddress: input.exactDestinationAddress.trim(),
      parcelCategory: input.parcelCategory.trim(),
      itemDescription: input.itemDescription?.trim() ?? '',
      weightKg: input.weightKg,
      dimensionsCm: input.dimensionsCm?.trim() ?? '',
      declaredValueNgn: input.declaredValueNgn,
      isFragileOrHighValue: Boolean(input.isFragileOrHighValue),
      preferredCollectionDate: input.preferredCollectionDate ?? null,
      urgency: input.urgency,
      insuranceRequired: Boolean(input.insuranceRequired),
      photos: input.photos ?? [],
      specialInstructions: input.specialInstructions?.trim() ?? '',
      status: 'QUOTE_REQUESTED',
      appointedPartnerId: null,
      acceptedQuoteId: null,
      createdAt: now,
      updatedAt: now,
    };
    s.deliveryRequests.unshift(req);
    writeLocalDb(db);
    return attachRouteMatches(req, s.logisticsPartners, s.logisticsCoverage);
  },

  async listRequests(userId: string | null, scope: 'mine' | 'open_for_partners') {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const viewer = await requireActivePostgresUser(pool, userId);
      const [pRes, cRes] = await Promise.all([
        pool.query("select * from public.logistics_partners where status = 'APPROVED'"),
        pool.query('select * from public.logistics_coverage where is_active = true'),
      ]);
      const approvedPartners = pRes.rows.map(mapPartner);
      const activeCoverage = cRes.rows.map(mapCoverage);

      if (scope === 'mine') {
        const res = await pool.query(
          'select * from public.delivery_requests where customer_id = $1::text order by created_at desc',
          [viewer.id]
        );
        return res.rows.map((r) => attachRouteMatches(mapRequest(r, true), approvedPartners, activeCoverage));
      }
      // Verify caller belongs to at least one APPROVED partner org
      const memRes = await pool.query(
        `select lp.id from public.logistics_partners lp
         join public.logistics_partner_members m on m.partner_id = lp.id
         where m.user_id = $1::text and m.is_active = true and lp.status = 'APPROVED'`,
        [viewer.id]
      );
      if (!memRes.rowCount) {
        throw new AppError('Only approved Marketly logistics partners can view open delivery quote requests.', 403);
      }
      const partnerIds = new Set(memRes.rows.map((r) => String(r.id)));
      const res = await pool.query(
        `select * from public.delivery_requests
         where status = 'QUOTE_REQUESTED' or appointed_partner_id = any($1::text[])
         order by created_at desc`,
        [Array.from(partnerIds)]
      );
      return res.rows.map((r) =>
        attachRouteMatches(
          mapRequest(
            r,
            r.customer_id === viewer.id || Boolean(r.appointed_partner_id && partnerIds.has(r.appointed_partner_id))
          ),
          approvedPartners,
          activeCoverage
        )
      );
    }

    const db = readLocalDb();
    const viewer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const normalizeLocalReq = (r: DeliveryRequest): DeliveryRequest => ({
      ...r,
      scope: r.scope === 'international' ? 'international' : 'within_nigeria',
      originCountry: normalizeOriginCountry(
        r.originCountry,
        r.scope === 'international' ? 'international' : 'within_nigeria'
      ),
      itemDescription: r.itemDescription ?? '',
    });

    if (scope === 'mine') {
      return s.deliveryRequests
        .filter((r) => r.customerId === viewer.id)
        .map((r) => attachRouteMatches(normalizeLocalReq(r), s.logisticsPartners, s.logisticsCoverage));
    }
    const approvedPartnerIds = new Set(
      s.logisticsPartnerMembers
        .filter((m) => m.userId === viewer.id && m.isActive)
        .map((m) => m.partnerId)
        .filter((pid) => s.logisticsPartners.some((p) => p.id === pid && p.status === 'APPROVED'))
    );
    if (approvedPartnerIds.size === 0) {
      throw new AppError('Only approved Marketly logistics partners can view open delivery quote requests.', 403);
    }
    return s.deliveryRequests
      .filter((r) => r.status === 'QUOTE_REQUESTED' || (r.appointedPartnerId && approvedPartnerIds.has(r.appointedPartnerId)))
      .map((r) =>
        attachRouteMatches(
          sanitizeLocalRequest(normalizeLocalReq(r), viewer.id, false, approvedPartnerIds),
          s.logisticsPartners,
          s.logisticsCoverage
        )
      );
  },

  async getRequestDetail(requestId: string, userId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const viewer = await requireActivePostgresUser(pool, userId);
      const rRes = await pool.query('select * from public.delivery_requests where id = $1::text limit 1', [
        requestId,
      ]);
      const reqRow = rRes.rows[0];
      if (!reqRow) return null;

      const [memRes, pRes, cRes] = await Promise.all([
        pool.query(
          `select lp.id, lp.status from public.logistics_partners lp
           join public.logistics_partner_members m on m.partner_id = lp.id
           where m.user_id = $1::text and m.is_active = true`,
          [viewer.id]
        ),
        pool.query("select * from public.logistics_partners where status = 'APPROVED'"),
        pool.query('select * from public.logistics_coverage where is_active = true'),
      ]);
      const viewerPartnerIds = new Set(memRes.rows.map((m) => String(m.id)));
      const hasApprovedMembership = memRes.rows.some((m) => m.status === 'APPROVED');
      const isStaff =
        hasPermission(normalizeRole(viewer.role), 'logistics.verify') ||
        hasPermission(normalizeRole(viewer.role), 'disputes.manage');
      const isCustomer = reqRow.customer_id === viewer.id;
      if (!isCustomer && !isStaff && !hasApprovedMembership) {
        throw new AppError('Forbidden: only the customer or an approved partner may access this delivery request.', 403);
      }
      const canSeeAddress =
        isCustomer ||
        isStaff ||
        Boolean(reqRow.appointed_partner_id && viewerPartnerIds.has(reqRow.appointed_partner_id));

      const qRes = await pool.query(
        `select lq.*, lp.company_name from public.logistics_quotes lq
         join public.logistics_partners lp on lp.id = lq.partner_id
         where lq.request_id = $1::text order by lq.created_at desc`,
        [requestId]
      );
      const shipRes = await pool.query(
        `select s.*, lp.company_name from public.shipments s
         join public.logistics_partners lp on lp.id = s.partner_id
         where s.request_id = $1::text limit 1`,
        [requestId]
      );
      const quotes = qRes.rows
        .filter((q) => isCustomer || isStaff || viewerPartnerIds.has(q.partner_id))
        .map(mapQuote);

      return {
        request: attachRouteMatches(
          mapRequest(reqRow, canSeeAddress),
          pRes.rows.map(mapPartner),
          cRes.rows.map(mapCoverage)
        ),
        quotes,
        shipment: shipRes.rows[0] ? mapShipment(shipRes.rows[0], isCustomer) : null,
      };
    }

    const db = readLocalDb();
    const viewer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const req = s.deliveryRequests.find((r) => r.id === requestId);
    if (!req) return null;

    const myPartners = s.logisticsPartnerMembers
      .filter((m) => m.userId === viewer.id && m.isActive)
      .map((m) => s.logisticsPartners.find((p) => p.id === m.partnerId))
      .filter((p): p is LogisticsPartner => Boolean(p));
    const viewerPartnerIds = new Set(myPartners.map((p) => p.id));
    const hasApprovedMembership = myPartners.some((p) => p.status === 'APPROVED');
    const isStaff =
      hasPermission(normalizeRole(viewer.role), 'logistics.verify') ||
      hasPermission(normalizeRole(viewer.role), 'disputes.manage');
    const isCustomer = req.customerId === viewer.id;
    if (!isCustomer && !isStaff && !hasApprovedMembership) {
      throw new AppError('Forbidden: only the customer or an approved partner may access this delivery request.', 403);
    }

    const normalizedReq: DeliveryRequest = {
      ...req,
      scope: req.scope === 'international' ? 'international' : 'within_nigeria',
      originCountry: normalizeOriginCountry(
        req.originCountry,
        req.scope === 'international' ? 'international' : 'within_nigeria'
      ),
      itemDescription: req.itemDescription ?? '',
    };
    const safeReq = attachRouteMatches(
      sanitizeLocalRequest(normalizedReq, viewer.id, isStaff, viewerPartnerIds),
      s.logisticsPartners,
      s.logisticsCoverage
    );
    const quotes = s.logisticsQuotes
      .filter((q) => q.requestId === req.id && (isCustomer || isStaff || viewerPartnerIds.has(q.partnerId)))
      .map((q) => ({
        ...q,
        partnerName: s.logisticsPartners.find((p) => p.id === q.partnerId)?.companyName,
      }));
    const rawShip = s.shipments.find((sh) => sh.requestId === req.id);
    const shipment: Shipment | null = rawShip
      ? {
          id: rawShip.id,
          requestId: rawShip.requestId,
          quoteId: rawShip.quoteId,
          customerId: rawShip.customerId,
          partnerId: rawShip.partnerId,
          partnerName: s.logisticsPartners.find((p) => p.id === rawShip.partnerId)?.companyName,
          trackingCode: rawShip.trackingCode,
          status: rawShip.status,
          collectionOtpPreview: isCustomer ? rawShip.collectionOtpPreview ?? null : null,
          deliveryOtpPreview: isCustomer ? rawShip.deliveryOtpPreview ?? null : null,
          collectionPhotos: rawShip.collectionPhotos,
          deliveryPhotos: rawShip.deliveryPhotos,
          packageConditionNotes: rawShip.packageConditionNotes,
          recipientConfirmed: rawShip.recipientConfirmed,
          podNote: rawShip.podNote,
          deliveredAt: rawShip.deliveredAt,
          createdAt: rawShip.createdAt,
          updatedAt: rawShip.updatedAt,
        }
      : null;

    return { request: safeReq, quotes, shipment };
  },

  async submitQuote(
    userId: string | null,
    requestId: string,
    input: {
      partnerId: string;
      baseChargeNgn: number;
      distanceChargeNgn: number;
      weightChargeNgn: number;
      handlingFeeNgn: number;
      insuranceFeeNgn: number;
      customsEstimateNgn: number;
      dutiesMode: 'INCLUDED' | 'PAYABLE_ON_ARRIVAL' | 'NOT_APPLICABLE';
      expectedCollection: string;
      estimatedDelivery: string;
      note?: string;
    }
  ): Promise<LogisticsQuote> {
    const totalCostNgn =
      input.baseChargeNgn +
      input.distanceChargeNgn +
      input.weightChargeNgn +
      input.handlingFeeNgn +
      input.insuranceFeeNgn +
      input.customsEstimateNgn;
    if (totalCostNgn <= 0) throw new AppError('Total logistics quotation must be greater than ₦0.', 400);

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, userId);
      const pRes = await pool.query(
        `select lp.* from public.logistics_partners lp
         join public.logistics_partner_members m on m.partner_id = lp.id
         where lp.id = $1::text and m.user_id = $2::text and m.is_active = true`,
        [input.partnerId, actor.id]
      );
      const partner = pRes.rows[0];
      if (!partner) throw new AppError('You are not an authorised staff member of this logistics company.', 403);
      if (partner.status !== 'APPROVED') {
        throw new AppError('Partner approval is PENDING. Approved partners only may submit quotations.', 403);
      }

      const rRes = await pool.query('select * from public.delivery_requests where id = $1::text limit 1', [
        requestId,
      ]);
      const reqRow = rRes.rows[0];
      if (!reqRow || reqRow.status !== 'QUOTE_REQUESTED') {
        throw new AppError('This delivery request is no longer accepting quotes.', 400);
      }

      const id = `lqt-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.logistics_quotes (
          id, request_id, partner_id, submitted_by_user_id, base_charge_ngn, distance_charge_ngn,
          weight_charge_ngn, handling_fee_ngn, insurance_fee_ngn, customs_estimate_ngn, total_cost_ngn,
          duties_mode, expected_collection, estimated_delivery, note, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'PENDING')
        on conflict (request_id, partner_id) do update set
          base_charge_ngn = excluded.base_charge_ngn,
          distance_charge_ngn = excluded.distance_charge_ngn,
          weight_charge_ngn = excluded.weight_charge_ngn,
          handling_fee_ngn = excluded.handling_fee_ngn,
          insurance_fee_ngn = excluded.insurance_fee_ngn,
          customs_estimate_ngn = excluded.customs_estimate_ngn,
          total_cost_ngn = excluded.total_cost_ngn,
          duties_mode = excluded.duties_mode,
          expected_collection = excluded.expected_collection,
          estimated_delivery = excluded.estimated_delivery,
          note = excluded.note,
          updated_at = now()
        returning *`,
        [
          id,
          requestId,
          input.partnerId,
          actor.id,
          input.baseChargeNgn,
          input.distanceChargeNgn,
          input.weightChargeNgn,
          input.handlingFeeNgn,
          input.insuranceFeeNgn,
          input.customsEstimateNgn,
          totalCostNgn,
          input.dutiesMode,
          input.expectedCollection.trim(),
          input.estimatedDelivery.trim(),
          input.note?.trim() ?? '',
        ]
      );
      await pool.query(
        `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'logistics_update',$3,$4)`,
        [
          `alt-${crypto.randomUUID().slice(0, 8)}`,
          reqRow.customer_id,
          'New logistics quotation received',
          `${partner.company_name} quoted ₦${totalCostNgn.toLocaleString('en-NG')} for ${reqRow.pickup_city} → ${reqRow.destination_city}.`,
        ]
      );
      return { ...mapQuote(ins.rows[0]), partnerName: partner.company_name };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const isMember = s.logisticsPartnerMembers.some(
      (m) => m.partnerId === input.partnerId && m.userId === actor.id && m.isActive
    );
    const partner = s.logisticsPartners.find((p) => p.id === input.partnerId);
    if (!isMember || !partner) {
      throw new AppError('You are not an authorised staff member of this logistics company.', 403);
    }
    if (partner.status !== 'APPROVED') {
      throw new AppError('Partner approval is PENDING. Approved partners only may submit quotations.', 403);
    }
    const req = s.deliveryRequests.find((r) => r.id === requestId);
    if (!req || req.status !== 'QUOTE_REQUESTED') {
      throw new AppError('This delivery request is no longer accepting quotes.', 400);
    }
    const now = new Date().toISOString();
    const existing = s.logisticsQuotes.find(
      (q) => q.requestId === requestId && q.partnerId === input.partnerId
    );
    if (existing) {
      Object.assign(existing, {
        baseChargeNgn: input.baseChargeNgn,
        distanceChargeNgn: input.distanceChargeNgn,
        weightChargeNgn: input.weightChargeNgn,
        handlingFeeNgn: input.handlingFeeNgn,
        insuranceFeeNgn: input.insuranceFeeNgn,
        customsEstimateNgn: input.customsEstimateNgn,
        totalCostNgn,
        dutiesMode: input.dutiesMode,
        expectedCollection: input.expectedCollection.trim(),
        estimatedDelivery: input.estimatedDelivery.trim(),
        note: input.note?.trim() ?? '',
        updatedAt: now,
      });
      writeLocalDb(db);
      return { ...existing, partnerName: partner.companyName };
    }
    const created: LogisticsQuote = {
      id: `lqt-${crypto.randomUUID().slice(0, 8)}`,
      requestId,
      partnerId: input.partnerId,
      partnerName: partner.companyName,
      submittedByUserId: actor.id,
      baseChargeNgn: input.baseChargeNgn,
      distanceChargeNgn: input.distanceChargeNgn,
      weightChargeNgn: input.weightChargeNgn,
      handlingFeeNgn: input.handlingFeeNgn,
      insuranceFeeNgn: input.insuranceFeeNgn,
      customsEstimateNgn: input.customsEstimateNgn,
      totalCostNgn,
      dutiesMode: input.dutiesMode,
      expectedCollection: input.expectedCollection.trim(),
      estimatedDelivery: input.estimatedDelivery.trim(),
      note: input.note?.trim() ?? '',
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    s.logisticsQuotes.unshift(created);
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: req.customerId,
      type: 'logistics_update' as never,
      title: 'New logistics quotation received',
      body: `${partner.companyName} quoted ₦${totalCostNgn.toLocaleString('en-NG')}.`,
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    writeLocalDb(db);
    return created;
  },

  async acceptQuoteAndCreateShipment(userId: string | null, quoteId: string): Promise<Shipment> {
    const collectionOtp = generate6DigitOtp();
    const deliveryOtp = generate6DigitOtp();
    const trackingCode = `MKL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const customer = await requireActivePostgresUser(pool, userId);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const qRes = await client.query('select * from public.logistics_quotes where id = $1::text for update', [
          quoteId,
        ]);
        const quote = qRes.rows[0];
        if (!quote) throw new AppError('Logistics quotation not found.', 404);
        const rRes = await client.query('select * from public.delivery_requests where id = $1::text for update', [
          quote.request_id,
        ]);
        const reqRow = rRes.rows[0];
        if (!reqRow) throw new AppError('Delivery request not found.', 404);
        if (reqRow.customer_id !== customer.id) {
          throw new AppError('Only the delivery request owner can accept a logistics quote.', 403);
        }
        if (reqRow.status !== 'QUOTE_REQUESTED') {
          throw new AppError('A partner has already been appointed for this request.', 409);
        }

        await client.query("update public.logistics_quotes set status = 'ACCEPTED', updated_at = now() where id = $1::text", [
          quote.id,
        ]);
        await client.query(
          "update public.logistics_quotes set status = 'DECLINED', updated_at = now() where request_id = $1::text and id <> $2::text",
          [reqRow.id, quote.id]
        );
        await client.query(
          `update public.delivery_requests
           set status = 'QUOTE_ACCEPTED', appointed_partner_id = $2::text, accepted_quote_id = $3::text, updated_at = now()
           where id = $1::text`,
          [reqRow.id, quote.partner_id, quote.id]
        );

        const shipId = `ship-${crypto.randomUUID().slice(0, 8)}`;
        const sRes = await client.query(
          `insert into public.shipments (
            id, request_id, quote_id, customer_id, partner_id, tracking_code, status,
            collection_otp_hash, delivery_otp_hash, collection_otp_preview, delivery_otp_preview
          ) values ($1,$2,$3,$4,$5,$6,'QUOTE_ACCEPTED',$7,$8,$9,$10) returning *`,
          [
            shipId,
            reqRow.id,
            quote.id,
            customer.id,
            quote.partner_id,
            trackingCode,
            hashCode(collectionOtp),
            hashCode(deliveryOtp),
            collectionOtp,
            deliveryOtp,
          ]
        );
        await client.query(
          `insert into public.shipment_events (id, shipment_id, actor_id, status, custody_location, note)
           values ($1::text, $2::text, $3::text, 'QUOTE_ACCEPTED', $4::text, 'Logistics partner appointed and tracking activated')`,
          [
            `sev-${crypto.randomUUID().slice(0, 8)}`,
            shipId,
            customer.id,
            `${reqRow.pickup_city}, ${reqRow.pickup_state}`,
          ]
        );
        await client.query(
          `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'logistics_update',$3,$4)`,
          [
            `alt-${crypto.randomUUID().slice(0, 8)}`,
            quote.submitted_by_user_id,
            `Logistics quote accepted (${trackingCode})`,
            `Exact pickup/delivery addresses are now unlocked for shipment ${trackingCode}.`,
          ]
        );
        await client.query('commit');
        return mapShipment(sRes.rows[0], true);
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const customer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const quote = s.logisticsQuotes.find((q) => q.id === quoteId);
    if (!quote) throw new AppError('Logistics quotation not found.', 404);
    const req = s.deliveryRequests.find((r) => r.id === quote.requestId);
    if (!req) throw new AppError('Delivery request not found.', 404);
    if (req.customerId !== customer.id) {
      throw new AppError('Only the delivery request owner can accept a logistics quote.', 403);
    }
    if (req.status !== 'QUOTE_REQUESTED') {
      throw new AppError('A partner has already been appointed for this request.', 409);
    }

    const now = new Date().toISOString();
    quote.status = 'ACCEPTED';
    quote.updatedAt = now;
    for (const q of s.logisticsQuotes) {
      if (q.requestId === req.id && q.id !== quote.id) {
        q.status = 'DECLINED';
        q.updatedAt = now;
      }
    }
    req.status = 'QUOTE_ACCEPTED';
    req.appointedPartnerId = quote.partnerId;
    req.acceptedQuoteId = quote.id;
    req.updatedAt = now;

    const shipId = `ship-${crypto.randomUUID().slice(0, 8)}`;
    const fullShipment = {
      id: shipId,
      requestId: req.id,
      quoteId: quote.id,
      customerId: customer.id,
      partnerId: quote.partnerId,
      trackingCode,
      status: 'QUOTE_ACCEPTED' as ShipmentStatus,
      collectionOtpHash: hashCode(collectionOtp),
      deliveryOtpHash: hashCode(deliveryOtp),
      collectionOtpPreview: collectionOtp,
      deliveryOtpPreview: deliveryOtp,
      collectionPhotos: [],
      deliveryPhotos: [],
      packageConditionNotes: '',
      recipientConfirmed: false,
      podNote: '',
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
    };
    s.shipments.unshift(fullShipment);
    s.shipmentEvents.unshift({
      id: `sev-${crypto.randomUUID().slice(0, 8)}`,
      shipmentId: shipId,
      actorId: customer.id,
      status: 'QUOTE_ACCEPTED',
      custodyLocation: `${req.pickupCity}, ${req.pickupState}`,
      conditionNote: '',
      note: 'Logistics partner appointed and tracking activated',
      createdAt: now,
    });
    writeLocalDb(db);
    return {
      ...fullShipment,
      partnerName: s.logisticsPartners.find((p) => p.id === quote.partnerId)?.companyName,
    };
  },

  async getShipmentDetail(shipmentIdOrTracking: string, userId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const viewer = await requireActivePostgresUser(pool, userId);
      const sRes = await pool.query(
        `select s.*, lp.company_name from public.shipments s
         join public.logistics_partners lp on lp.id = s.partner_id
         where s.id = $1::text or s.tracking_code = $1::text limit 1`,
        [shipmentIdOrTracking]
      );
      const row = sRes.rows[0];
      if (!row) return null;

      const memRes = await pool.query(
        'select 1 from public.logistics_partner_members where partner_id = $1::text and user_id = $2::text and is_active = true',
        [row.partner_id, viewer.id]
      );
      const isPartnerMember = Boolean(memRes.rowCount);
      const isCustomer = row.customer_id === viewer.id;
      const isStaff = hasPermission(normalizeRole(viewer.role), 'disputes.manage');
      if (!isCustomer && !isPartnerMember && !isStaff) {
        throw new AppError('Forbidden: you are not a party to this shipment.', 403);
      }
      const [evRes, dispRes, reqRes] = await Promise.all([
        pool.query('select * from public.shipment_events where shipment_id = $1::text order by created_at desc', [
          row.id,
        ]),
        pool.query('select * from public.shipment_disputes where shipment_id = $1::text order by created_at desc', [
          row.id,
        ]),
        pool.query('select * from public.delivery_requests where id = $1::text limit 1', [row.request_id]),
      ]);
      return {
        shipment: mapShipment(row, isCustomer),
        request: reqRes.rows[0] ? mapRequest(reqRes.rows[0], true) : null,
        events: evRes.rows.map((e) => ({
          id: e.id,
          shipmentId: e.shipment_id,
          actorId: e.actor_id,
          status: e.status,
          custodyLocation: e.custody_location,
          conditionNote: e.condition_note,
          note: e.note,
          createdAt: new Date(e.created_at).toISOString(),
        })) as ShipmentEvent[],
        disputes: dispRes.rows.map((d) => ({
          id: d.id,
          shipmentId: d.shipment_id,
          raisedBy: d.raised_by,
          reason: d.reason,
          claimAmountNgn: Number(d.claim_amount_ngn),
          details: d.details,
          status: d.status,
          resolutionNote: d.resolution_note,
          resolvedBy: d.resolved_by,
          createdAt: new Date(d.created_at).toISOString(),
          updatedAt: new Date(d.updated_at).toISOString(),
        })) as ShipmentDispute[],
      };
    }

    const db = readLocalDb();
    const viewer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const raw = s.shipments.find(
      (sh) => sh.id === shipmentIdOrTracking || sh.trackingCode === shipmentIdOrTracking
    );
    if (!raw) return null;
    const isPartnerMember = s.logisticsPartnerMembers.some(
      (m) => m.partnerId === raw.partnerId && m.userId === viewer.id && m.isActive
    );
    const isCustomer = raw.customerId === viewer.id;
    const isStaff = hasPermission(normalizeRole(viewer.role), 'disputes.manage');
    if (!isCustomer && !isPartnerMember && !isStaff) {
      throw new AppError('Forbidden: you are not a party to this shipment.', 403);
    }
    const req = s.deliveryRequests.find((r) => r.id === raw.requestId) ?? null;
    return {
      shipment: {
        id: raw.id,
        requestId: raw.requestId,
        quoteId: raw.quoteId,
        customerId: raw.customerId,
        partnerId: raw.partnerId,
        partnerName: s.logisticsPartners.find((p) => p.id === raw.partnerId)?.companyName,
        trackingCode: raw.trackingCode,
        status: raw.status,
        collectionOtpPreview: isCustomer ? raw.collectionOtpPreview ?? null : null,
        deliveryOtpPreview: isCustomer ? raw.deliveryOtpPreview ?? null : null,
        collectionPhotos: raw.collectionPhotos,
        deliveryPhotos: raw.deliveryPhotos,
        packageConditionNotes: raw.packageConditionNotes,
        recipientConfirmed: raw.recipientConfirmed,
        podNote: raw.podNote,
        deliveredAt: raw.deliveredAt,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      },
      request: req,
      events: s.shipmentEvents.filter((e) => e.shipmentId === raw.id),
      disputes: s.shipmentDisputes.filter((d) => d.shipmentId === raw.id),
    };
  },

  async listMyShipments(userId: string | null): Promise<Shipment[]> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const viewer = await requireActivePostgresUser(pool, userId);
      const res = await pool.query(
        `select s.*, lp.company_name from public.shipments s
         join public.logistics_partners lp on lp.id = s.partner_id
         where s.customer_id = $1::text
            or exists (
              select 1 from public.logistics_partner_members m
              where m.partner_id = s.partner_id and m.user_id = $1::text and m.is_active = true
            )
         order by s.updated_at desc`,
        [viewer.id]
      );
      return res.rows.map((r) => mapShipment(r, r.customer_id === viewer.id));
    }

    const db = readLocalDb();
    const viewer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const myPartners = new Set(
      s.logisticsPartnerMembers.filter((m) => m.userId === viewer.id && m.isActive).map((m) => m.partnerId)
    );
    return s.shipments
      .filter((sh) => sh.customerId === viewer.id || myPartners.has(sh.partnerId))
      .map((sh) => ({
        id: sh.id,
        requestId: sh.requestId,
        quoteId: sh.quoteId,
        customerId: sh.customerId,
        partnerId: sh.partnerId,
        partnerName: s.logisticsPartners.find((p) => p.id === sh.partnerId)?.companyName,
        trackingCode: sh.trackingCode,
        status: sh.status,
        collectionOtpPreview: sh.customerId === viewer.id ? sh.collectionOtpPreview ?? null : null,
        deliveryOtpPreview: sh.customerId === viewer.id ? sh.deliveryOtpPreview ?? null : null,
        collectionPhotos: sh.collectionPhotos,
        deliveryPhotos: sh.deliveryPhotos,
        packageConditionNotes: sh.packageConditionNotes,
        recipientConfirmed: sh.recipientConfirmed,
        podNote: sh.podNote,
        deliveredAt: sh.deliveredAt,
        createdAt: sh.createdAt,
        updatedAt: sh.updatedAt,
      }));
  },

  async advanceShipmentStatus(
    userId: string | null,
    shipmentId: string,
    input: {
      nextStatus: ShipmentStatus;
      otpCode?: string;
      custodyLocation: string;
      conditionNote?: string;
      note?: string;
      photos?: string[];
      podNote?: string;
    }
  ): Promise<Shipment> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, userId);
      const sRes = await pool.query('select * from public.shipments where id = $1::text limit 1', [shipmentId]);
      const sh = sRes.rows[0];
      if (!sh) throw new AppError('Shipment not found.', 404);
      const mem = await pool.query(
        'select 1 from public.logistics_partner_members where partner_id = $1::text and user_id = $2::text and is_active = true',
        [sh.partner_id, actor.id]
      );
      if (!mem.rowCount) {
        throw new AppError('Only members of the appointed logistics company may update custody events.', 403);
      }

      if (input.nextStatus === 'COLLECTED') {
        if (!input.otpCode || hashCode(input.otpCode.trim()) !== sh.collection_otp_hash) {
          throw new AppError('Valid Collection OTP from sender is required before marking COLLECTED.', 400);
        }
      }
      if (input.nextStatus === 'DELIVERED') {
        if (!input.otpCode || hashCode(input.otpCode.trim()) !== sh.delivery_otp_hash) {
          throw new AppError('Valid Delivery OTP from recipient is required before marking DELIVERED.', 400);
        }
      }

      const client = await pool.connect();
      try {
        await client.query('begin');
        const upd = await client.query(
          `update public.shipments
           set status = $2::text,
               package_condition_notes = case when $3::text <> '' then $3::text else package_condition_notes end,
               pod_note = case when $4::text <> '' then $4::text else pod_note end,
               recipient_confirmed = case when $2::text = 'DELIVERED' then true else recipient_confirmed end,
               delivered_at = case when $2::text = 'DELIVERED' then now() else delivered_at end,
               updated_at = now()
           where id = $1::text returning *`,
          [sh.id, input.nextStatus, input.conditionNote?.trim() ?? '', input.podNote?.trim() ?? '']
        );
        if (input.nextStatus === 'DELIVERED' && sh.status !== 'DELIVERED') {
          await client.query(
            'update public.logistics_partners set completed_deliveries_count = completed_deliveries_count + 1 where id = $1::text',
            [sh.partner_id]
          );
        }
        await client.query(
          `insert into public.shipment_events (id, shipment_id, actor_id, status, custody_location, condition_note, note)
           values ($1,$2,$3,$4,$5,$6,$7)`,
          [
            `sev-${crypto.randomUUID().slice(0, 8)}`,
            sh.id,
            actor.id,
            input.nextStatus,
            input.custodyLocation.trim(),
            input.conditionNote?.trim() ?? '',
            input.note?.trim() ?? '',
          ]
        );
        await client.query(
          `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'logistics_update',$3,$4)`,
          [
            `alt-${crypto.randomUUID().slice(0, 8)}`,
            sh.customer_id,
            `Shipment ${sh.tracking_code}: ${input.nextStatus}`,
            `${input.custodyLocation.trim()}${input.note ? ` — ${input.note.trim()}` : ''}`,
          ]
        );
        await client.query('commit');
        return mapShipment(upd.rows[0], false);
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const sh = s.shipments.find((item) => item.id === shipmentId);
    if (!sh) throw new AppError('Shipment not found.', 404);
    const isPartnerMember = s.logisticsPartnerMembers.some(
      (m) => m.partnerId === sh.partnerId && m.userId === actor.id && m.isActive
    );
    if (!isPartnerMember) {
      throw new AppError('Only members of the appointed logistics company may update custody events.', 403);
    }

    if (input.nextStatus === 'COLLECTED') {
      if (!input.otpCode || hashCode(input.otpCode.trim()) !== sh.collectionOtpHash) {
        throw new AppError('Valid Collection OTP from sender is required before marking COLLECTED.', 400);
      }
    }
    if (input.nextStatus === 'DELIVERED') {
      if (!input.otpCode || hashCode(input.otpCode.trim()) !== sh.deliveryOtpHash) {
        throw new AppError('Valid Delivery OTP from recipient is required before marking DELIVERED.', 400);
      }
    }

    const now = new Date().toISOString();
    const prevStatus = sh.status;
    sh.status = input.nextStatus;
    if (input.conditionNote?.trim()) sh.packageConditionNotes = input.conditionNote.trim();
    if (input.podNote?.trim()) sh.podNote = input.podNote.trim();
    if (input.nextStatus === 'COLLECTED' && input.photos?.length) {
      sh.collectionPhotos = [...sh.collectionPhotos, ...input.photos];
    }
    if (input.nextStatus === 'DELIVERED') {
      sh.recipientConfirmed = true;
      sh.deliveredAt = now;
      if (input.photos?.length) sh.deliveryPhotos = [...sh.deliveryPhotos, ...input.photos];
      if (prevStatus !== 'DELIVERED') {
        const partner = s.logisticsPartners.find((p) => p.id === sh.partnerId);
        if (partner) partner.completedDeliveriesCount += 1;
      }
    }
    sh.updatedAt = now;
    s.shipmentEvents.unshift({
      id: `sev-${crypto.randomUUID().slice(0, 8)}`,
      shipmentId: sh.id,
      actorId: actor.id,
      status: input.nextStatus,
      custodyLocation: input.custodyLocation.trim(),
      conditionNote: input.conditionNote?.trim() ?? '',
      note: input.note?.trim() ?? '',
      createdAt: now,
    });
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: sh.customerId,
      type: 'logistics_update' as never,
      title: `Shipment ${sh.trackingCode}: ${input.nextStatus}`,
      body: `${input.custodyLocation.trim()}${input.note ? ` — ${input.note.trim()}` : ''}`,
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    writeLocalDb(db);
    return {
      ...sh,
      collectionOtpPreview: null,
      deliveryOtpPreview: null,
    };
  },

  async raiseDispute(
    userId: string | null,
    shipmentId: string,
    input: { reason: string; claimAmountNgn: number; details: string }
  ): Promise<ShipmentDispute> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, userId);
      const sRes = await pool.query('select * from public.shipments where id = $1::text limit 1', [shipmentId]);
      const sh = sRes.rows[0];
      if (!sh) throw new AppError('Shipment not found.', 404);
      if (sh.customer_id !== actor.id) {
        throw new AppError('Only the shipment customer can file a damage or delivery dispute.', 403);
      }
      const id = `sdisp-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.shipment_disputes (id, shipment_id, raised_by, reason, claim_amount_ngn, details, status)
         values ($1,$2,$3,$4,$5,$6,'OPEN') returning *`,
        [id, sh.id, actor.id, input.reason.trim(), input.claimAmountNgn, input.details.trim()]
      );
      await pool.query("update public.shipments set status = 'DISPUTED', updated_at = now() where id = $1::text", [
        sh.id,
      ]);
      const d = ins.rows[0];
      return {
        id: d.id,
        shipmentId: d.shipment_id,
        raisedBy: d.raised_by,
        reason: d.reason,
        claimAmountNgn: Number(d.claim_amount_ngn),
        details: d.details,
        status: d.status,
        resolutionNote: d.resolution_note,
        resolvedBy: d.resolved_by,
        createdAt: new Date(d.created_at).toISOString(),
        updatedAt: new Date(d.updated_at).toISOString(),
      };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const sh = s.shipments.find((item) => item.id === shipmentId);
    if (!sh) throw new AppError('Shipment not found.', 404);
    if (sh.customerId !== actor.id) {
      throw new AppError('Only the shipment customer can file a damage or delivery dispute.', 403);
    }
    const now = new Date().toISOString();
    sh.status = 'DISPUTED';
    sh.updatedAt = now;
    const dispute: ShipmentDispute = {
      id: `sdisp-${crypto.randomUUID().slice(0, 8)}`,
      shipmentId: sh.id,
      raisedBy: actor.id,
      reason: input.reason.trim(),
      claimAmountNgn: input.claimAmountNgn,
      details: input.details.trim(),
      status: 'OPEN',
      resolutionNote: null,
      resolvedBy: null,
      createdAt: now,
      updatedAt: now,
    };
    s.shipmentDisputes.unshift(dispute);
    writeLocalDb(db);
    return dispute;
  },

  async resolveDispute(
    actorId: string | null,
    disputeId: string,
    decision: 'RESOLVED' | 'REJECTED',
    resolutionNote: string
  ): Promise<ShipmentDispute> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'disputes.manage')) {
        throw new AppError('Forbidden: requires disputes.manage permission.', 403);
      }
      const upd = await pool.query(
        `update public.shipment_disputes
         set status = $2::text, resolution_note = $3::text, resolved_by = $4::text, updated_at = now()
         where id = $1::text returning *`,
        [disputeId, decision, resolutionNote.trim(), actor.id]
      );
      const d = upd.rows[0];
      if (!d) throw new AppError('Shipment dispute not found.', 404);
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason, metadata)
         values ($1::text, $2::text, 'dispute_resolved', $3::text, $4::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          resolutionNote.trim(),
          JSON.stringify({ disputeId, decision }),
        ]
      );
      return {
        id: d.id,
        shipmentId: d.shipment_id,
        raisedBy: d.raised_by,
        reason: d.reason,
        claimAmountNgn: Number(d.claim_amount_ngn),
        details: d.details,
        status: d.status,
        resolutionNote: d.resolution_note,
        resolvedBy: d.resolved_by,
        createdAt: new Date(d.created_at).toISOString(),
        updatedAt: new Date(d.updated_at).toISOString(),
      };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'disputes.manage')) {
      throw new AppError('Forbidden: requires disputes.manage permission.', 403);
    }
    const s = slice(db);
    const dispute = s.shipmentDisputes.find((d) => d.id === disputeId);
    if (!dispute) throw new AppError('Shipment dispute not found.', 404);
    const now = new Date().toISOString();
    dispute.status = decision;
    dispute.resolutionNote = resolutionNote.trim();
    dispute.resolvedBy = actor.id;
    dispute.updatedAt = now;
    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'dispute_resolved',
      targetListingId: null,
      targetUserId: dispute.raisedBy,
      reportId: null,
      reason: resolutionNote.trim(),
      metadata: { disputeId, decision },
      createdAt: now,
    });
    writeLocalDb(db);
    return dispute;
  },
};
