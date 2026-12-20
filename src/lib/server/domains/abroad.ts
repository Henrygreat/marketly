import crypto from 'node:crypto';
import {
  ABROAD_CUSTOMS_DISCLAIMER,
  type AbroadOriginCountry,
  type AbroadRequestStatus,
  normalizeAbroadOrigin,
} from '@/lib/abroad';
import { isAbroadEnabled } from '@/lib/feature-flags';
import { hasPermission, normalizeRole } from '@/lib/rbac';
import { AppError } from '@/lib/server/errors';
import { ensurePostgresReady, requireActivePostgresUser } from '@/lib/server/postgres-store';
import { isPostgresEnabled } from '@/lib/server/repository';
import type { LocalDatabase } from '@/lib/server/seed-data';
import { readLocalDb, requireActiveLocalProfile, writeLocalDb } from '@/lib/server/store';

export interface OverseasAgentProfile {
  id: string;
  userId: string;
  slug: string;
  companyOrAgentName: string;
  baseCountry: AbroadOriginCountry;
  baseCity: string;
  ukCompanyOrIdRef: string;
  bankAccountMasked: string;
  specialityCategories: string[];
  feeStructure: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  completedOrdersCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AbroadRequest {
  id: string;
  buyerId: string;
  productName: string;
  productUrl: string;
  brand: string;
  model: string;
  specifications: string;
  itemCategory: string;
  condition: 'brand_new' | 'refurbished' | 'used_grade_a';
  quantity: number;
  photos: string[];
  maxBudgetNgn: number;
  purchaseCountry: AbroadOriginCountry;
  destinationState: string;
  destinationCity: string;
  destinationArea: string;
  deadlineDate: string | null;
  specialRequirements: string;
  status: AbroadRequestStatus;
  selectedAgentId: string | null;
  selectedQuoteId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AbroadQuote {
  id: string;
  requestId: string;
  agentId: string;
  agentUserId: string;
  agentName?: string;
  productPriceNgn: number;
  ukTaxesNgn: number;
  agentFeeNgn: number;
  inspectionFeeNgn: number;
  internationalShippingNgn: number;
  insuranceNgn: number;
  estimatedCustomsNgn: number;
  localDeliveryNgn: number;
  totalLandedCostNgn: number;
  customsPayer: 'BUYER_PAYS_ADJUSTMENT' | 'AGENT_ABSORBS_VARIANCE';
  deliveryEstimate: string;
  customsDisclaimer: string;
  note: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseEvidence {
  id: string;
  orderId: string;
  requestId: string;
  uploadedBy: string;
  merchantReceiptUrl: string;
  receiptNumber: string;
  amountPaidGbp: number;
  purchaseDate: string;
  notes: string;
  createdAt: string;
}

export interface InspectionReport {
  id: string;
  orderId: string;
  requestId: string;
  inspectorUserId: string;
  imeiOrSerial: string;
  networkLockStatus: string;
  batteryHealthPct: number | null;
  activationLockStatus: string;
  packageCondition: string;
  warrantyInfo: string;
  mediaUrls: string[];
  passed: boolean;
  notes: string;
  createdAt: string;
}

export interface AbroadStatusEntry {
  id: string;
  requestId: string;
  actorId: string | null;
  fromStatus: string | null;
  toStatus: string;
  note: string;
  createdAt: string;
}

interface LocalAbroadSlice {
  overseasAgents?: OverseasAgentProfile[];
  abroadRequests?: AbroadRequest[];
  abroadQuotes?: AbroadQuote[];
  purchaseOrders?: Array<{
    id: string;
    requestId: string;
    quoteId: string;
    buyerId: string;
    agentId: string;
    merchantName: string;
    merchantOrderRef: string;
    status: string;
    createdAt: string;
  }>;
  purchaseEvidence?: PurchaseEvidence[];
  inspectionReports?: InspectionReport[];
  abroadHistory?: AbroadStatusEntry[];
}

function slice(db: LocalDatabase): Required<LocalAbroadSlice> {
  const ext = db as LocalDatabase & LocalAbroadSlice;
  ext.overseasAgents ??= [];
  ext.abroadRequests ??= [];
  ext.abroadQuotes ??= [];
  ext.purchaseOrders ??= [];
  ext.purchaseEvidence ??= [];
  ext.inspectionReports ??= [];
  ext.abroadHistory ??= [];
  return ext as Required<LocalAbroadSlice>;
}

function requireAbroadFeature(): void {
  if (!isAbroadEnabled()) {
    throw new AppError(
      'Marketly Abroad sourcing is currently disabled by platform configuration.',
      403
    );
  }
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
}

type DbRow = Record<string, any>;

function mapAgent(r: DbRow): OverseasAgentProfile {
  return {
    id: r.id,
    userId: r.user_id,
    slug: r.slug,
    companyOrAgentName: r.company_or_agent_name,
    baseCountry: normalizeAbroadOrigin(r.base_country),
    baseCity: r.base_city,
    ukCompanyOrIdRef: r.uk_company_or_id_ref,
    bankAccountMasked: r.bank_account_masked ?? '',
    specialityCategories: Array.isArray(r.speciality_categories) ? r.speciality_categories : [],
    feeStructure: r.fee_structure,
    status: r.status,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
    rejectionReason: r.rejection_reason ?? null,
    completedOrdersCount: Number(r.completed_orders_count ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapAbroadRequest(r: DbRow): AbroadRequest {
  return {
    id: r.id,
    buyerId: r.buyer_id,
    productName: r.product_name,
    productUrl: r.product_url ?? '',
    brand: r.brand ?? '',
    model: r.model ?? '',
    specifications: r.specifications ?? '',
    itemCategory: r.item_category,
    condition: r.condition,
    quantity: Number(r.quantity ?? 1),
    photos: Array.isArray(r.photos) ? r.photos : [],
    maxBudgetNgn: Number(r.max_budget_ngn),
    purchaseCountry: normalizeAbroadOrigin(r.purchase_country),
    destinationState: r.destination_state,
    destinationCity: r.destination_city,
    destinationArea: r.destination_area ?? '',
    deadlineDate: r.deadline_date ?? null,
    specialRequirements: r.special_requirements ?? '',
    status: r.status,
    selectedAgentId: r.selected_agent_id ?? null,
    selectedQuoteId: r.selected_quote_id ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export const abroadStore = {
  async applyAsAgent(
    userId: string | null,
    input: {
      companyOrAgentName: string;
      baseCountry?: AbroadOriginCountry;
      baseCity: string;
      ukCompanyOrIdRef: string;
      bankAccountNumber: string;
      specialityCategories: string[];
      feeStructure: string;
    }
  ): Promise<OverseasAgentProfile> {
    const baseCountry = normalizeAbroadOrigin(input.baseCountry);
    const maskedBank = `****${input.bankAccountNumber.trim().slice(-4)}`;
    const baseSlug = slugify(input.companyOrAgentName) || `agent-${crypto.randomUUID().slice(0, 6)}`;

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const id = `oap-${crypto.randomUUID().slice(0, 8)}`;
      const res = await pool.query(
        `insert into public.overseas_agent_profiles (
          id, user_id, slug, company_or_agent_name, base_country, base_city, uk_company_or_id_ref,
          bank_account_masked, speciality_categories, fee_structure, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,'PENDING')
        on conflict (user_id) do update set
          company_or_agent_name = excluded.company_or_agent_name,
          base_country = excluded.base_country,
          base_city = excluded.base_city,
          uk_company_or_id_ref = excluded.uk_company_or_id_ref,
          speciality_categories = excluded.speciality_categories,
          fee_structure = excluded.fee_structure,
          status = 'PENDING',
          updated_at = now()
        returning *`,
        [
          id,
          user.id,
          `${baseSlug}-${user.id.slice(-4)}`,
          input.companyOrAgentName.trim(),
          baseCountry,
          input.baseCity.trim(),
          input.ukCompanyOrIdRef.trim(),
          maskedBank,
          JSON.stringify(input.specialityCategories),
          input.feeStructure.trim(),
        ]
      );
      return mapAgent(res.rows[0]);
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const now = new Date().toISOString();
    const existing = s.overseasAgents.find((a) => a.userId === user.id);
    if (existing) {
      Object.assign(existing, {
        companyOrAgentName: input.companyOrAgentName.trim(),
        baseCountry,
        baseCity: input.baseCity.trim(),
        ukCompanyOrIdRef: input.ukCompanyOrIdRef.trim(),
        bankAccountMasked: maskedBank,
        specialityCategories: input.specialityCategories,
        feeStructure: input.feeStructure.trim(),
        status: 'PENDING',
        updatedAt: now,
      });
      writeLocalDb(db);
      return existing;
    }
    const created: OverseasAgentProfile = {
      id: `oap-${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      slug: `${baseSlug}-${user.id.slice(-4)}`,
      companyOrAgentName: input.companyOrAgentName.trim(),
      baseCountry,
      baseCity: input.baseCity.trim(),
      ukCompanyOrIdRef: input.ukCompanyOrIdRef.trim(),
      bankAccountMasked: maskedBank,
      specialityCategories: input.specialityCategories,
      feeStructure: input.feeStructure.trim(),
      status: 'PENDING',
      approvedBy: null,
      approvedAt: null,
      rejectionReason: null,
      completedOrdersCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    s.overseasAgents.unshift(created);
    writeLocalDb(db);
    return created;
  },

  async verifyAgent(
    actorId: string | null,
    agentId: string,
    decision: 'APPROVED' | 'REJECTED',
    reason: string
  ): Promise<OverseasAgentProfile> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      const reqPerm = decision === 'APPROVED' ? 'verification.grant' : 'verification.revoke';
      if (!hasPermission(normalizeRole(actor.role), reqPerm)) {
        throw new AppError(`Forbidden: requires ${reqPerm} permission.`, 403);
      }
      const upd = await pool.query(
        `update public.overseas_agent_profiles
         set status = $2::text,
             approved_by = case when $2::text = 'APPROVED' then $3::text else approved_by end,
             approved_at = case when $2::text = 'APPROVED' then now() else approved_at end,
             rejection_reason = case when $2::text <> 'APPROVED' then $4::text else null end,
             updated_at = now()
         where id = $1::text returning *`,
        [agentId, decision, actor.id, reason.trim()]
      );
      if (!upd.rows[0]) throw new AppError('Overseas agent application not found.', 404);
      const agent = mapAgent(upd.rows[0]);
      await pool.query('update public.profiles set verified_overseas_agent = $2::boolean where id = $1::text', [
        agent.userId,
        decision === 'APPROVED',
      ]);
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, target_user_id, reason, metadata)
         values ($1,$2,'abroad_moderated',$3,$4,$5::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          agent.userId,
          reason.trim(),
          JSON.stringify({ agentId, decision }),
        ]
      );
      await pool.query(
        `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'abroad_update',$3,$4)`,
        [
          `alt-${crypto.randomUUID().slice(0, 8)}`,
          agent.userId,
          `Purchasing Agent Application: ${decision}`,
          reason.trim(),
        ]
      );
      return agent;
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    const reqPerm = decision === 'APPROVED' ? 'verification.grant' : 'verification.revoke';
    if (!hasPermission(normalizeRole(actor.role), reqPerm)) {
      throw new AppError(`Forbidden: requires ${reqPerm} permission.`, 403);
    }
    const s = slice(db);
    const agent = s.overseasAgents.find((a) => a.id === agentId);
    if (!agent) throw new AppError('Overseas agent application not found.', 404);
    const now = new Date().toISOString();
    agent.status = decision;
    if (decision === 'APPROVED') {
      agent.approvedBy = actor.id;
      agent.approvedAt = now;
      agent.rejectionReason = null;
    } else {
      agent.rejectionReason = reason.trim();
    }
    agent.updatedAt = now;
    const u = db.profiles.find((p) => p.id === agent.userId);
    if (u) u.verifiedOverseasAgent = decision === 'APPROVED';

    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'abroad_moderated',
      targetListingId: null,
      targetUserId: agent.userId,
      reportId: null,
      reason: reason.trim(),
      metadata: { agentId, decision },
      createdAt: now,
    });
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: agent.userId,
      type: 'abroad_update' as never,
      title: `Purchasing Agent Application: ${decision}`,
      body: reason.trim(),
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    writeLocalDb(db);
    return agent;
  },

  async listAgents(scope: 'public' | 'mine' | 'admin', viewerId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      if (scope === 'admin') {
        const actor = await requireActivePostgresUser(pool, viewerId);
        if (!hasPermission(normalizeRole(actor.role), 'verification.review')) {
          throw new AppError('Forbidden: requires verification.review permission.', 403);
        }
        const res = await pool.query('select * from public.overseas_agent_profiles order by created_at desc');
        return res.rows.map(mapAgent);
      }
      if (scope === 'mine') {
        const actor = await requireActivePostgresUser(pool, viewerId);
        const res = await pool.query('select * from public.overseas_agent_profiles where user_id = $1::text', [
          actor.id,
        ]);
        return res.rows.map(mapAgent);
      }
      const res = await pool.query(
        "select * from public.overseas_agent_profiles where status = 'APPROVED' order by completed_orders_count desc"
      );
      return res.rows.map(mapAgent);
    }

    const db = readLocalDb();
    const s = slice(db);
    if (scope === 'admin') {
      const actor = requireActiveLocalProfile(db, viewerId);
      if (!hasPermission(normalizeRole(actor.role), 'verification.review')) {
        throw new AppError('Forbidden: requires verification.review permission.', 403);
      }
      return s.overseasAgents;
    }
    if (scope === 'mine') {
      const actor = requireActiveLocalProfile(db, viewerId);
      return s.overseasAgents.filter((a) => a.userId === actor.id);
    }
    return s.overseasAgents.filter((a) => a.status === 'APPROVED');
  },

  async createRequest(
    userId: string | null,
    input: {
      productName: string;
      productUrl?: string;
      brand?: string;
      model?: string;
      specifications?: string;
      itemCategory: string;
      condition: 'brand_new' | 'refurbished' | 'used_grade_a';
      quantity?: number;
      photos?: string[];
      purchaseCountry?: AbroadOriginCountry;
      maxBudgetNgn: number;
      destinationState: string;
      destinationCity: string;
      destinationArea?: string;
      deadlineDate?: string | null;
      specialRequirements?: string;
    }
  ): Promise<AbroadRequest> {
    requireAbroadFeature();
    const purchaseCountry = normalizeAbroadOrigin(input.purchaseCountry);
    const quantity = Math.max(1, Math.min(1000, Math.round(input.quantity ?? 1)));
    const photos = Array.isArray(input.photos) ? input.photos.slice(0, 6) : [];

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const buyer = await requireActivePostgresUser(pool, userId);
      const id = `abr-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.abroad_requests (
          id, buyer_id, product_name, product_url, brand, model, specifications, item_category,
          condition, quantity, photos, max_budget_ngn, purchase_country, destination_state, destination_city,
          destination_area, deadline_date, special_requirements, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,'OPEN') returning *`,
        [
          id,
          buyer.id,
          input.productName.trim(),
          input.productUrl?.trim() ?? '',
          input.brand?.trim() ?? '',
          input.model?.trim() ?? '',
          input.specifications?.trim() ?? '',
          input.itemCategory,
          input.condition,
          quantity,
          JSON.stringify(photos),
          input.maxBudgetNgn,
          purchaseCountry,
          input.destinationState,
          input.destinationCity,
          input.destinationArea?.trim() ?? '',
          input.deadlineDate ?? null,
          input.specialRequirements?.trim() ?? '',
        ]
      );
      await pool.query(
        `insert into public.abroad_status_history (id, request_id, actor_id, from_status, to_status, note)
         values ($1,$2,$3,null,'OPEN',$4)`,
        [`abhist-${crypto.randomUUID().slice(0, 8)}`, id, buyer.id, `${purchaseCountry}-to-Nigeria request opened`]
      );
      return mapAbroadRequest(ins.rows[0]);
    }

    const db = readLocalDb();
    const buyer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const now = new Date().toISOString();
    const req: AbroadRequest = {
      id: `abr-${crypto.randomUUID().slice(0, 8)}`,
      buyerId: buyer.id,
      productName: input.productName.trim(),
      productUrl: input.productUrl?.trim() ?? '',
      brand: input.brand?.trim() ?? '',
      model: input.model?.trim() ?? '',
      specifications: input.specifications?.trim() ?? '',
      itemCategory: input.itemCategory,
      condition: input.condition,
      quantity,
      photos,
      maxBudgetNgn: input.maxBudgetNgn,
      purchaseCountry,
      destinationState: input.destinationState,
      destinationCity: input.destinationCity,
      destinationArea: input.destinationArea?.trim() ?? '',
      deadlineDate: input.deadlineDate ?? null,
      specialRequirements: input.specialRequirements?.trim() ?? '',
      status: 'OPEN',
      selectedAgentId: null,
      selectedQuoteId: null,
      createdAt: now,
      updatedAt: now,
    };
    s.abroadRequests.unshift(req);
    s.abroadHistory.unshift({
      id: `abhist-${crypto.randomUUID().slice(0, 8)}`,
      requestId: req.id,
      actorId: buyer.id,
      fromStatus: null,
      toStatus: 'OPEN',
      note: `${purchaseCountry}-to-Nigeria request opened`,
      createdAt: now,
    });
    writeLocalDb(db);
    return req;
  },

  async listRequests(viewerId: string | null, mineOnly = false, originFilter?: string | null) {
    const normalizedOrigin =
      originFilter && originFilter !== 'all' ? normalizeAbroadOrigin(originFilter) : null;
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const params: unknown[] = [];
      const clauses: string[] = [];
      if (mineOnly && viewerId) {
        params.push(viewerId);
        clauses.push(`buyer_id = $${params.length}::text`);
      } else {
        clauses.push(`status <> 'DRAFT'`);
      }
      if (normalizedOrigin) {
        params.push(normalizedOrigin);
        clauses.push(`coalesce(nullif(btrim(purchase_country), ''), 'United Kingdom') = $${params.length}::text`);
      }
      const res = await pool.query(
        `select * from public.abroad_requests where ${clauses.join(' and ')} order by created_at desc`,
        params
      );
      return { featureEnabled: isAbroadEnabled(), requests: res.rows.map(mapAbroadRequest) };
    }
    const db = readLocalDb();
    const s = slice(db);
    const normalizedList = s.abroadRequests.map((r) => ({
      ...r,
      quantity: r.quantity ?? 1,
      photos: Array.isArray(r.photos) ? r.photos : [],
      purchaseCountry: normalizeAbroadOrigin(r.purchaseCountry),
    }));
    const requests = normalizedList.filter((r) => {
      if (mineOnly && viewerId) {
        if (r.buyerId !== viewerId) return false;
      } else if (r.status === 'DRAFT') {
        return false;
      }
      if (normalizedOrigin && r.purchaseCountry !== normalizedOrigin) return false;
      return true;
    });
    return { featureEnabled: isAbroadEnabled(), requests };
  },

  async getRequestDetail(requestId: string) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const rRes = await pool.query('select * from public.abroad_requests where id = $1::text limit 1', [requestId]);
      if (!rRes.rows[0]) return null;
      const [qRes, evRes, insRes, hRes] = await Promise.all([
        pool.query(
          `select aq.*, oap.company_or_agent_name as agent_name from public.abroad_quotes aq
           join public.overseas_agent_profiles oap on oap.id = aq.agent_id
           where aq.request_id = $1::text order by aq.created_at desc`,
          [requestId]
        ),
        pool.query('select * from public.purchase_evidence where request_id = $1::text order by created_at desc', [
          requestId,
        ]),
        pool.query('select * from public.inspection_reports where request_id = $1::text order by created_at desc', [
          requestId,
        ]),
        pool.query('select * from public.abroad_status_history where request_id = $1::text order by created_at desc', [
          requestId,
        ]),
      ]);
      return {
        featureEnabled: isAbroadEnabled(),
        request: mapAbroadRequest(rRes.rows[0]),
        quotes: qRes.rows.map((q) => ({
          id: q.id,
          requestId: q.request_id,
          agentId: q.agent_id,
          agentUserId: q.agent_user_id,
          agentName: q.agent_name,
          productPriceNgn: Number(q.product_price_ngn),
          ukTaxesNgn: Number(q.uk_taxes_ngn),
          agentFeeNgn: Number(q.agent_fee_ngn),
          inspectionFeeNgn: Number(q.inspection_fee_ngn),
          internationalShippingNgn: Number(q.international_shipping_ngn),
          insuranceNgn: Number(q.insurance_ngn),
          estimatedCustomsNgn: Number(q.estimated_customs_ngn),
          localDeliveryNgn: Number(q.local_delivery_ngn),
          totalLandedCostNgn: Number(q.total_landed_cost_ngn),
          customsPayer: q.customs_payer,
          deliveryEstimate: q.delivery_estimate,
          customsDisclaimer: q.customs_disclaimer,
          note: q.note,
          status: q.status,
          createdAt: new Date(q.created_at).toISOString(),
          updatedAt: new Date(q.updated_at).toISOString(),
        })) as AbroadQuote[],
        evidence: evRes.rows.map((e) => ({
          id: e.id,
          orderId: e.order_id,
          requestId: e.request_id,
          uploadedBy: e.uploaded_by,
          merchantReceiptUrl: e.merchant_receipt_url,
          receiptNumber: e.receipt_number,
          amountPaidGbp: Number(e.amount_paid_gbp),
          purchaseDate: e.purchase_date,
          notes: e.notes,
          createdAt: new Date(e.created_at).toISOString(),
        })) as PurchaseEvidence[],
        inspections: insRes.rows.map((i) => ({
          id: i.id,
          orderId: i.order_id,
          requestId: i.request_id,
          inspectorUserId: i.inspector_user_id,
          imeiOrSerial: i.imei_or_serial,
          networkLockStatus: i.network_lock_status,
          batteryHealthPct: i.battery_health_pct != null ? Number(i.battery_health_pct) : null,
          activationLockStatus: i.activation_lock_status,
          packageCondition: i.package_condition,
          warrantyInfo: i.warranty_info,
          mediaUrls: Array.isArray(i.media_urls) ? i.media_urls : [],
          passed: Boolean(i.passed),
          notes: i.notes,
          createdAt: new Date(i.created_at).toISOString(),
        })) as InspectionReport[],
        history: hRes.rows.map((h) => ({
          id: h.id,
          requestId: h.request_id,
          actorId: h.actor_id,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          note: h.note,
          createdAt: new Date(h.created_at).toISOString(),
        })) as AbroadStatusEntry[],
      };
    }

    const db = readLocalDb();
    const s = slice(db);
    const request = s.abroadRequests.find((r) => r.id === requestId);
    if (!request) return null;
    return {
      featureEnabled: isAbroadEnabled(),
      request: {
        ...request,
        quantity: request.quantity ?? 1,
        photos: Array.isArray(request.photos) ? request.photos : [],
        purchaseCountry: normalizeAbroadOrigin(request.purchaseCountry),
      },
      quotes: s.abroadQuotes.filter((q) => q.requestId === requestId),
      evidence: s.purchaseEvidence.filter((e) => e.requestId === requestId),
      inspections: s.inspectionReports.filter((i) => i.requestId === requestId),
      history: s.abroadHistory.filter((h) => h.requestId === requestId),
    };
  },

  async submitQuote(
    userId: string | null,
    requestId: string,
    input: {
      productPriceNgn: number;
      ukTaxesNgn: number;
      agentFeeNgn: number;
      inspectionFeeNgn: number;
      internationalShippingNgn: number;
      insuranceNgn: number;
      estimatedCustomsNgn: number;
      localDeliveryNgn: number;
      customsPayer: 'BUYER_PAYS_ADJUSTMENT' | 'AGENT_ABSORBS_VARIANCE';
      deliveryEstimate: string;
      note?: string;
    }
  ): Promise<AbroadQuote> {
    requireAbroadFeature();
    const totalLanded =
      input.productPriceNgn +
      input.ukTaxesNgn +
      input.agentFeeNgn +
      input.inspectionFeeNgn +
      input.internationalShippingNgn +
      input.insuranceNgn +
      input.estimatedCustomsNgn +
      input.localDeliveryNgn;

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const user = await requireActivePostgresUser(pool, userId);
      const agRes = await pool.query(
        'select * from public.overseas_agent_profiles where user_id = $1::text limit 1',
        [user.id]
      );
      const agent = agRes.rows[0];
      if (!agent || agent.status !== 'APPROVED') {
        throw new AppError('Only approved purchasing agents may submit abroad quotes.', 403);
      }
      const rRes = await pool.query('select * from public.abroad_requests where id = $1::text limit 1', [requestId]);
      const reqRow = rRes.rows[0];
      if (!reqRow || !['OPEN', 'QUOTING'].includes(reqRow.status)) {
        throw new AppError('Request is not open for quotations.', 400);
      }
      const qId = `abq-${crypto.randomUUID().slice(0, 8)}`;
      const ins = await pool.query(
        `insert into public.abroad_quotes (
          id, request_id, agent_id, agent_user_id, product_price_ngn, uk_taxes_ngn, agent_fee_ngn,
          inspection_fee_ngn, international_shipping_ngn, insurance_ngn, estimated_customs_ngn,
          local_delivery_ngn, total_landed_cost_ngn, customs_payer, delivery_estimate, customs_disclaimer, note, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'PENDING')
        on conflict (request_id, agent_id) do update set
          total_landed_cost_ngn = excluded.total_landed_cost_ngn,
          delivery_estimate = excluded.delivery_estimate,
          updated_at = now()
        returning *`,
        [
          qId,
          requestId,
          agent.id,
          user.id,
          input.productPriceNgn,
          input.ukTaxesNgn,
          input.agentFeeNgn,
          input.inspectionFeeNgn,
          input.internationalShippingNgn,
          input.insuranceNgn,
          input.estimatedCustomsNgn,
          input.localDeliveryNgn,
          totalLanded,
          input.customsPayer,
          input.deliveryEstimate.trim(),
          ABROAD_CUSTOMS_DISCLAIMER,
          input.note?.trim() ?? '',
        ]
      );
      if (reqRow.status === 'OPEN') {
        await pool.query("update public.abroad_requests set status = 'QUOTING', updated_at = now() where id = $1::text", [
          requestId,
        ]);
      }
      await pool.query(
        `insert into public.alerts (id, user_id, type, title, body) values ($1,$2,'abroad_update',$3,$4)`,
        [
          `alt-${crypto.randomUUID().slice(0, 8)}`,
          reqRow.buyer_id,
          'New purchasing agent quotation',
          `${agent.company_or_agent_name} quoted ₦${totalLanded.toLocaleString('en-NG')} landed estimate for "${reqRow.product_name}".`,
        ]
      );
      const q = ins.rows[0];
      return {
        id: q.id,
        requestId: q.request_id,
        agentId: q.agent_id,
        agentUserId: q.agent_user_id,
        agentName: agent.company_or_agent_name,
        productPriceNgn: Number(q.product_price_ngn),
        ukTaxesNgn: Number(q.uk_taxes_ngn),
        agentFeeNgn: Number(q.agent_fee_ngn),
        inspectionFeeNgn: Number(q.inspection_fee_ngn),
        internationalShippingNgn: Number(q.international_shipping_ngn),
        insuranceNgn: Number(q.insurance_ngn),
        estimatedCustomsNgn: Number(q.estimated_customs_ngn),
        localDeliveryNgn: Number(q.local_delivery_ngn),
        totalLandedCostNgn: Number(q.total_landed_cost_ngn),
        customsPayer: q.customs_payer,
        deliveryEstimate: q.delivery_estimate,
        customsDisclaimer: q.customs_disclaimer,
        note: q.note,
        status: q.status,
        createdAt: new Date(q.created_at).toISOString(),
        updatedAt: new Date(q.updated_at).toISOString(),
      };
    }

    const db = readLocalDb();
    const user = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const agent = s.overseasAgents.find((a) => a.userId === user.id);
    if (!agent || agent.status !== 'APPROVED') {
      throw new AppError('Only approved purchasing agents may submit abroad quotes.', 403);
    }
    const req = s.abroadRequests.find((r) => r.id === requestId);
    if (!req || !['OPEN', 'QUOTING'].includes(req.status)) {
      throw new AppError('Request is not open for quotations.', 400);
    }
    const now = new Date().toISOString();
    const quote: AbroadQuote = {
      id: `abq-${crypto.randomUUID().slice(0, 8)}`,
      requestId,
      agentId: agent.id,
      agentUserId: user.id,
      agentName: agent.companyOrAgentName,
      ...input,
      note: input.note?.trim() ?? '',
      totalLandedCostNgn: totalLanded,
      customsDisclaimer: ABROAD_CUSTOMS_DISCLAIMER,
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    s.abroadQuotes.unshift(quote);
    if (req.status === 'OPEN') req.status = 'QUOTING';
    req.updatedAt = now;
    db.alerts.unshift({
      id: `alt-${crypto.randomUUID().slice(0, 8)}`,
      userId: req.buyerId,
      type: 'abroad_update' as never,
      title: 'New purchasing agent quotation',
      body: `${agent.companyOrAgentName} quoted ₦${totalLanded.toLocaleString('en-NG')} landed estimate.`,
      listingId: null,
      savedSearchId: null,
      isRead: false,
      createdAt: now,
    });
    writeLocalDb(db);
    return quote;
  },

  async acceptQuote(userId: string | null, requestId: string, quoteId: string) {
    requireAbroadFeature();

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const buyer = await requireActivePostgresUser(pool, userId);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const rRes = await client.query('select * from public.abroad_requests where id = $1::text for update', [
          requestId,
        ]);
        const req = rRes.rows[0];
        if (!req || req.buyer_id !== buyer.id) throw new AppError('Only the buyer can select a purchasing agent.', 403);
        const qRes = await client.query(
          'select * from public.abroad_quotes where id = $1::text and request_id = $2::text limit 1',
          [quoteId, requestId]
        );
        const quote = qRes.rows[0];
        if (!quote) throw new AppError('Quotation not found.', 404);
        await client.query("update public.abroad_quotes set status = 'ACCEPTED', updated_at = now() where id = $1::text", [
          quote.id,
        ]);
        await client.query(
          "update public.abroad_quotes set status = 'DECLINED', updated_at = now() where request_id = $1::text and id <> $2::text",
          [requestId, quote.id]
        );
        await client.query(
          "update public.abroad_requests set status = 'AGENT_SELECTED', selected_agent_id = $2::text, selected_quote_id = $3::text, updated_at = now() where id = $1::text",
          [requestId, quote.agent_id, quote.id]
        );
        await client.query(
          `insert into public.purchase_orders (id, request_id, quote_id, buyer_id, agent_id, status)
           values ($1,$2,$3,$4,$5,'CREATED') on conflict (request_id) do nothing`,
          [`po-${crypto.randomUUID().slice(0, 8)}`, requestId, quote.id, buyer.id, quote.agent_id]
        );
        await client.query(
          `insert into public.customs_estimates (id, request_id, quote_id, estimated_duty_ngn, who_pays_adjustment, disclaimer)
           values ($1,$2,$3,$4,$5,$6)`,
          [
            `cest-${crypto.randomUUID().slice(0, 8)}`,
            requestId,
            quote.id,
            quote.estimated_customs_ngn,
            quote.customs_payer === 'AGENT_ABSORBS_VARIANCE' ? 'AGENT' : 'BUYER',
            ABROAD_CUSTOMS_DISCLAIMER,
          ]
        );
        await client.query(
          `insert into public.abroad_status_history (id, request_id, actor_id, from_status, to_status, note)
           values ($1,$2,$3,$4,'AGENT_SELECTED','Buyer selected purchasing agent')`,
          [`abhist-${crypto.randomUUID().slice(0, 8)}`, requestId, buyer.id, req.status]
        );
        await client.query('commit');
        return this.getRequestDetail(requestId);
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const buyer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const req = s.abroadRequests.find((r) => r.id === requestId);
    if (!req || req.buyerId !== buyer.id) throw new AppError('Only the buyer can select a purchasing agent.', 403);
    const quote = s.abroadQuotes.find((q) => q.id === quoteId && q.requestId === requestId);
    if (!quote) throw new AppError('Quotation not found.', 404);
    const now = new Date().toISOString();
    const prev = req.status;
    quote.status = 'ACCEPTED';
    for (const q of s.abroadQuotes) {
      if (q.requestId === requestId && q.id !== quoteId) q.status = 'DECLINED';
    }
    req.status = 'AGENT_SELECTED';
    req.selectedAgentId = quote.agentId;
    req.selectedQuoteId = quote.id;
    req.updatedAt = now;
    s.purchaseOrders.unshift({
      id: `po-${crypto.randomUUID().slice(0, 8)}`,
      requestId,
      quoteId: quote.id,
      buyerId: buyer.id,
      agentId: quote.agentId,
      merchantName: '',
      merchantOrderRef: '',
      status: 'CREATED',
      createdAt: now,
    });
    s.abroadHistory.unshift({
      id: `abhist-${crypto.randomUUID().slice(0, 8)}`,
      requestId,
      actorId: buyer.id,
      fromStatus: prev,
      toStatus: 'AGENT_SELECTED',
      note: 'Buyer selected purchasing agent',
      createdAt: now,
    });
    writeLocalDb(db);
    return this.getRequestDetail(requestId);
  },

  async recordEvidenceOrInspection(
    userId: string | null,
    requestId: string,
    payload:
      | {
          kind: 'purchase_evidence';
          receiptNumber: string;
          amountPaidGbp: number;
          purchaseDate: string;
          merchantReceiptUrl?: string;
          notes?: string;
        }
      | {
          kind: 'inspection_report';
          imeiOrSerial: string;
          networkLockStatus: string;
          batteryHealthPct?: number | null;
          activationLockStatus: string;
          packageCondition: string;
          warrantyInfo?: string;
          passed: boolean;
          notes?: string;
        }
  ) {
    requireAbroadFeature();

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, userId);
      const poRes = await pool.query('select * from public.purchase_orders where request_id = $1::text limit 1', [
        requestId,
      ]);
      const po = poRes.rows[0];
      if (!po) throw new AppError('Select a purchasing agent before logging purchase or inspection records.', 400);
      const agRes = await pool.query(
        'select 1 from public.overseas_agent_profiles where id = $1::text and user_id = $2::text',
        [po.agent_id, actor.id]
      );
      if (!agRes.rowCount) throw new AppError('Only the appointed purchasing agent may upload evidence.', 403);

      if (payload.kind === 'purchase_evidence') {
        await pool.query(
          `insert into public.purchase_evidence (
            id, order_id, request_id, uploaded_by, merchant_receipt_url, receipt_number, amount_paid_gbp, purchase_date, notes
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            `pevid-${crypto.randomUUID().slice(0, 8)}`,
            po.id,
            requestId,
            actor.id,
            payload.merchantReceiptUrl ?? '',
            payload.receiptNumber.trim(),
            payload.amountPaidGbp,
            payload.purchaseDate,
            payload.notes?.trim() ?? '',
          ]
        );
        await pool.query("update public.abroad_requests set status = 'PURCHASED', updated_at = now() where id = $1::text", [
          requestId,
        ]);
      } else {
        await pool.query(
          `insert into public.inspection_reports (
            id, order_id, request_id, inspector_user_id, imei_or_serial, network_lock_status,
            battery_health_pct, activation_lock_status, package_condition, warranty_info, passed, notes
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            `insp-${crypto.randomUUID().slice(0, 8)}`,
            po.id,
            requestId,
            actor.id,
            payload.imeiOrSerial.trim(),
            payload.networkLockStatus.trim(),
            payload.batteryHealthPct ?? null,
            payload.activationLockStatus.trim(),
            payload.packageCondition.trim(),
            payload.warrantyInfo?.trim() ?? '',
            payload.passed,
            payload.notes?.trim() ?? '',
          ]
        );
        await pool.query("update public.abroad_requests set status = 'INSPECTED', updated_at = now() where id = $1::text", [
          requestId,
        ]);
      }
      return this.getRequestDetail(requestId);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const req = s.abroadRequests.find((r) => r.id === requestId);
    const po = s.purchaseOrders.find((o) => o.requestId === requestId);
    if (!req || !po) {
      throw new AppError('Select a purchasing agent before logging purchase or inspection records.', 400);
    }
    const agent = s.overseasAgents.find((a) => a.id === po.agentId);
    if (!agent || agent.userId !== actor.id) {
      throw new AppError('Only the appointed purchasing agent may upload evidence.', 403);
    }

    const now = new Date().toISOString();
    const prev = req.status;
    if (payload.kind === 'purchase_evidence') {
      s.purchaseEvidence.unshift({
        id: `pevid-${crypto.randomUUID().slice(0, 8)}`,
        orderId: po.id,
        requestId,
        uploadedBy: actor.id,
        merchantReceiptUrl: payload.merchantReceiptUrl ?? '',
        receiptNumber: payload.receiptNumber.trim(),
        amountPaidGbp: payload.amountPaidGbp,
        purchaseDate: payload.purchaseDate,
        notes: payload.notes?.trim() ?? '',
        createdAt: now,
      });
      req.status = 'PURCHASED';
    } else {
      s.inspectionReports.unshift({
        id: `insp-${crypto.randomUUID().slice(0, 8)}`,
        orderId: po.id,
        requestId,
        inspectorUserId: actor.id,
        imeiOrSerial: payload.imeiOrSerial.trim(),
        networkLockStatus: payload.networkLockStatus.trim(),
        batteryHealthPct: payload.batteryHealthPct ?? null,
        activationLockStatus: payload.activationLockStatus.trim(),
        packageCondition: payload.packageCondition.trim(),
        warrantyInfo: payload.warrantyInfo?.trim() ?? '',
        mediaUrls: [],
        passed: payload.passed,
        notes: payload.notes?.trim() ?? '',
        createdAt: now,
      });
      req.status = 'INSPECTED';
    }
    req.updatedAt = now;
    s.abroadHistory.unshift({
      id: `abhist-${crypto.randomUUID().slice(0, 8)}`,
      requestId,
      actorId: actor.id,
      fromStatus: prev,
      toStatus: req.status,
      note: payload.kind === 'purchase_evidence' ? 'Receipt uploaded' : 'Electronics / item inspection logged',
      createdAt: now,
    });
    writeLocalDb(db);
    return this.getRequestDetail(requestId);
  },
};
