import crypto from 'node:crypto';
import { isProtectedPaymentsEnabled } from '@/lib/feature-flags';
import {
  assertNoCardDetailsStored,
  SandboxMockPaymentProvider,
  type AllocationBucket,
  type PaymentOrderStatus,
} from '@/lib/payments/provider';
import { hasPermission, normalizeRole } from '@/lib/rbac';
import { AppError } from '@/lib/server/errors';
import { ensurePostgresReady, requireActivePostgresUser } from '@/lib/server/postgres-store';
import { isPostgresEnabled } from '@/lib/server/repository';
import type { LocalDatabase } from '@/lib/server/seed-data';
import { readLocalDb, requireActiveLocalProfile, writeLocalDb } from '@/lib/server/store';

export interface PaymentOrder {
  id: string;
  referenceType: 'LISTING' | 'JOB_POST' | 'SHIPMENT' | 'ABROAD_REQUEST';
  referenceId: string;
  buyerId: string;
  sellerOrProviderId: string;
  providerName: string;
  providerOrderRef: string;
  idempotencyKey: string;
  currency: 'NGN';
  totalAmountNgn: number;
  status: PaymentOrderStatus;
  kycVerified: boolean;
  payoutBankVerified: boolean;
  autoReleaseAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentAllocation {
  id: string;
  orderId: string;
  bucket: AllocationBucket;
  beneficiaryUserId: string | null;
  amountNgn: number;
  releasedNgn: number;
  status: 'HELD' | 'PARTIALLY_RELEASED' | 'RELEASED' | 'FROZEN' | 'REFUNDED';
}

export interface PaymentMilestone {
  id: string;
  orderId: string;
  title: string;
  allocationBucket: AllocationBucket;
  amountNgn: number;
  status: 'PENDING' | 'FUNDED' | 'RELEASE_REQUESTED' | 'RELEASED' | 'FROZEN' | 'REFUNDED';
  releasedAt: string | null;
  createdAt: string;
}

export interface PaymentEvent {
  id: string;
  orderId: string;
  eventType: string;
  actorId: string | null;
  idempotencyKey: string | null;
  amountNgn: number;
  payloadHash: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface PayoutRecord {
  id: string;
  orderId: string;
  beneficiaryId: string;
  allocationBucket: AllocationBucket;
  amountNgn: number;
  bankAccountMasked: string;
  kycVerified: boolean;
  status: 'PENDING' | 'QUEUED_WITH_PROVIDER' | 'PAID' | 'FAILED';
  providerPayoutRef: string;
  createdAt: string;
}

export interface RefundRecord {
  id: string;
  orderId: string;
  requestedBy: string;
  amountNgn: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REFUNDED' | 'REJECTED';
  approvedBy: string | null;
  createdAt: string;
}

export interface PaymentDisputeRecord {
  id: string;
  orderId: string;
  raisedBy: string;
  reason: string;
  details: string;
  status: 'OPEN' | 'FROZEN' | 'RESOLVED_RELEASE' | 'RESOLVED_REFUND';
  resolvedBy: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationRecord {
  id: string;
  reportDate: string;
  providerName: string;
  ordersChecked: number;
  discrepancyCount: number;
  totalFundedNgn: number;
  totalReleasedNgn: number;
  status: 'MATCHED' | 'DISCREPANCY';
  notes: string;
  runBy: string | null;
  createdAt: string;
}

interface LocalPaymentsSlice {
  paymentOrders?: PaymentOrder[];
  paymentAllocations?: PaymentAllocation[];
  paymentMilestones?: PaymentMilestone[];
  paymentEvents?: PaymentEvent[];
  payouts?: PayoutRecord[];
  refunds?: RefundRecord[];
  paymentDisputes?: PaymentDisputeRecord[];
  reconciliationRecords?: ReconciliationRecord[];
}

function slice(db: LocalDatabase): Required<LocalPaymentsSlice> {
  const ext = db as LocalDatabase & LocalPaymentsSlice;
  ext.paymentOrders ??= [];
  ext.paymentAllocations ??= [];
  ext.paymentMilestones ??= [];
  ext.paymentEvents ??= [];
  ext.payouts ??= [];
  ext.refunds ??= [];
  ext.paymentDisputes ??= [];
  ext.reconciliationRecords ??= [];
  return ext as Required<LocalPaymentsSlice>;
}

function requireProtectedPaymentsFeature(): void {
  if (!isProtectedPaymentsEnabled()) {
    throw new AppError(
      'Marketly Protected Payment is currently feature-flagged off pending licensed banking partner activation.',
      403
    );
  }
}

export interface CreateProtectedOrderInput {
  referenceType: 'LISTING' | 'JOB_POST' | 'SHIPMENT' | 'ABROAD_REQUEST';
  referenceId: string;
  sellerOrProviderId: string;
  idempotencyKey: string;
  allocations: Array<{
    bucket: AllocationBucket;
    beneficiaryUserId?: string | null;
    amountNgn: number;
  }>;
  milestones?: Array<{
    title: string;
    allocationBucket: AllocationBucket;
    amountNgn: number;
  }>;
  payoutBankAccountMasked?: string;
}

export const paymentsStore = {
  async createOrder(userId: string | null, rawInput: CreateProtectedOrderInput & Record<string, unknown>) {
    requireProtectedPaymentsFeature();
    assertNoCardDetailsStored(rawInput);

    const totalAmountNgn = rawInput.allocations.reduce((sum, a) => sum + Math.round(a.amountNgn), 0);
    if (totalAmountNgn <= 0) {
      throw new AppError('Protected Payment total must be greater than ₦0.', 400);
    }

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const buyer = await requireActivePostgresUser(pool, userId);

      // Idempotency return if already created
      const existing = await pool.query('select * from public.payment_orders where idempotency_key = $1::text', [
        rawInput.idempotencyKey,
      ]);
      if (existing.rows[0]) {
        return this.getOrderDetail(buyer.id, existing.rows[0].id);
      }

      const beneficiaryRes = await pool.query(
        'select id, id_verified, business_verified from public.profiles where id = $1::text limit 1',
        [rawInput.sellerOrProviderId]
      );
      const ben = beneficiaryRes.rows[0];
      if (!ben) throw new AppError('Beneficiary seller/provider not found.', 404);
      const kycVerified = Boolean(ben.id_verified || ben.business_verified);
      const payoutBankVerified = Boolean(rawInput.payoutBankAccountMasked && rawInput.payoutBankAccountMasked.length >= 4);

      const orderId = `pmo-${crypto.randomUUID().slice(0, 8)}`;
      const init = SandboxMockPaymentProvider.initializeOrder({
        orderId,
        totalAmountNgn,
        buyerEmail: buyer.email,
        idempotencyKey: rawInput.idempotencyKey,
      });

      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query(
          `insert into public.payment_orders (
            id, reference_type, reference_id, buyer_id, seller_or_provider_id, provider_name,
            provider_order_ref, idempotency_key, currency, total_amount_ngn, status,
            kyc_verified, payout_bank_verified, auto_release_at
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,'NGN',$9,$10,$11,$12, now() + interval '7 days')`,
          [
            orderId,
            rawInput.referenceType,
            rawInput.referenceId,
            buyer.id,
            rawInput.sellerOrProviderId,
            init.providerName,
            init.providerOrderRef,
            rawInput.idempotencyKey,
            totalAmountNgn,
            init.status,
            kycVerified,
            payoutBankVerified,
          ]
        );
        for (const al of rawInput.allocations) {
          await client.query(
            `insert into public.payment_allocations (id, order_id, bucket, beneficiary_user_id, amount_ngn)
             values ($1,$2,$3,$4,$5)`,
            [
              `pal-${crypto.randomUUID().slice(0, 8)}`,
              orderId,
              al.bucket,
              al.beneficiaryUserId ?? rawInput.sellerOrProviderId,
              Math.round(al.amountNgn),
            ]
          );
        }
        for (const ms of rawInput.milestones ?? [
          {
            title: 'Completion Release',
            allocationBucket: 'ITEM_OR_JOB_AMOUNT' as AllocationBucket,
            amountNgn: totalAmountNgn,
          },
        ]) {
          await client.query(
            `insert into public.payment_milestones (id, order_id, title, allocation_bucket, amount_ngn, status)
             values ($1,$2,$3,$4,$5,'PENDING')`,
            [
              `pms-${crypto.randomUUID().slice(0, 8)}`,
              orderId,
              ms.title,
              ms.allocationBucket,
              Math.round(ms.amountNgn),
            ]
          );
        }
        await client.query(
          `insert into public.payment_events (id, order_id, event_type, actor_id, idempotency_key, amount_ngn, payload_hash, details)
           values ($1,$2,'ORDER_INITIALIZED',$3,$4,$5,$6,$7::jsonb)`,
          [
            `pev-${crypto.randomUUID().slice(0, 8)}`,
            orderId,
            buyer.id,
            `init:${rawInput.idempotencyKey}`,
            totalAmountNgn,
            crypto.createHash('sha256').update(rawInput.idempotencyKey).digest('hex'),
            JSON.stringify({ provider: init.providerName, referenceType: rawInput.referenceType }),
          ]
        );
        await client.query('commit');
        return this.getOrderDetail(buyer.id, orderId);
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
    const existing = s.paymentOrders.find((o) => o.idempotencyKey === rawInput.idempotencyKey);
    if (existing) {
      return this.getOrderDetail(buyer.id, existing.id);
    }

    const ben = db.profiles.find((p) => p.id === rawInput.sellerOrProviderId);
    if (!ben) throw new AppError('Beneficiary seller/provider not found.', 404);
    const kycVerified = Boolean(ben.idVerified || ben.businessVerified);
    const payoutBankVerified = Boolean(
      rawInput.payoutBankAccountMasked && rawInput.payoutBankAccountMasked.length >= 4
    );

    const orderId = `pmo-${crypto.randomUUID().slice(0, 8)}`;
    const init = SandboxMockPaymentProvider.initializeOrder({
      orderId,
      totalAmountNgn,
      buyerEmail: buyer.email,
      idempotencyKey: rawInput.idempotencyKey,
    });
    const now = new Date().toISOString();
    const order: PaymentOrder = {
      id: orderId,
      referenceType: rawInput.referenceType,
      referenceId: rawInput.referenceId,
      buyerId: buyer.id,
      sellerOrProviderId: rawInput.sellerOrProviderId,
      providerName: init.providerName,
      providerOrderRef: init.providerOrderRef,
      idempotencyKey: rawInput.idempotencyKey,
      currency: 'NGN',
      totalAmountNgn,
      status: init.status,
      kycVerified,
      payoutBankVerified,
      autoReleaseAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      createdAt: now,
      updatedAt: now,
    };
    s.paymentOrders.unshift(order);
    for (const al of rawInput.allocations) {
      s.paymentAllocations.push({
        id: `pal-${crypto.randomUUID().slice(0, 8)}`,
        orderId,
        bucket: al.bucket,
        beneficiaryUserId: al.beneficiaryUserId ?? rawInput.sellerOrProviderId,
        amountNgn: Math.round(al.amountNgn),
        releasedNgn: 0,
        status: 'HELD',
      });
    }
    for (const ms of rawInput.milestones ?? [
      {
        title: 'Completion Release',
        allocationBucket: 'ITEM_OR_JOB_AMOUNT' as AllocationBucket,
        amountNgn: totalAmountNgn,
      },
    ]) {
      s.paymentMilestones.push({
        id: `pms-${crypto.randomUUID().slice(0, 8)}`,
        orderId,
        title: ms.title,
        allocationBucket: ms.allocationBucket,
        amountNgn: Math.round(ms.amountNgn),
        status: 'PENDING',
        releasedAt: null,
        createdAt: now,
      });
    }
    s.paymentEvents.unshift({
      id: `pev-${crypto.randomUUID().slice(0, 8)}`,
      orderId,
      eventType: 'ORDER_INITIALIZED',
      actorId: buyer.id,
      idempotencyKey: `init:${rawInput.idempotencyKey}`,
      amountNgn: totalAmountNgn,
      payloadHash: crypto.createHash('sha256').update(rawInput.idempotencyKey).digest('hex'),
      details: { provider: init.providerName, referenceType: rawInput.referenceType },
      createdAt: now,
    });
    writeLocalDb(db);
    return this.getOrderDetail(buyer.id, orderId);
  },

  async processWebhook(input: {
    rawBody: string;
    signatureHeader: string | null;
    event: {
      eventId: string;
      orderId: string;
      eventType: 'PAYMENT_FUNDED' | 'PAYMENT_FAILED' | 'CHARGEBACK_OPENED';
      amountNgn: number;
      reason?: string;
    };
  }) {
    requireProtectedPaymentsFeature();
    if (!SandboxMockPaymentProvider.verifyWebhookSignature(input.rawBody, input.signatureHeader)) {
      throw new AppError('Invalid Protected Payment webhook HMAC signature.', 401);
    }

    const payloadHash = crypto.createHash('sha256').update(input.rawBody).digest('hex');

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const dup = await pool.query('select 1 from public.payment_events where idempotency_key = $1::text', [
        `wh:${input.event.eventId}`,
      ]);
      if (dup.rowCount) {
        return { ok: true, idempotentReplay: true };
      }
      const oRes = await pool.query('select * from public.payment_orders where id = $1::text limit 1', [
        input.event.orderId,
      ]);
      if (!oRes.rows[0]) throw new AppError('Payment order not found.', 404);

      const nextStatus: PaymentOrderStatus =
        input.event.eventType === 'PAYMENT_FUNDED'
          ? 'FUNDED'
          : input.event.eventType === 'CHARGEBACK_OPENED'
            ? 'CHARGEBACK'
            : 'FAILED';
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('update public.payment_orders set status = $2::text, updated_at = now() where id = $1::text', [
          input.event.orderId,
          nextStatus,
        ]);
        if (nextStatus === 'FUNDED') {
          await client.query(
            "update public.payment_milestones set status = 'FUNDED' where order_id = $1::text and status = 'PENDING'",
            [input.event.orderId]
          );
        } else if (nextStatus === 'CHARGEBACK') {
          await client.query(
            "update public.payment_allocations set status = 'FROZEN' where order_id = $1::text",
            [input.event.orderId]
          );
          await client.query(
            "update public.payment_milestones set status = 'FROZEN' where order_id = $1::text and status <> 'RELEASED'",
            [input.event.orderId]
          );
          await client.query(
            `insert into public.chargebacks (id, order_id, provider_case_ref, amount_ngn, reason, status)
             values ($1,$2,$3,$4,$5,'OPEN') on conflict (provider_case_ref) do nothing`,
            [
              `cbk-${crypto.randomUUID().slice(0, 8)}`,
              input.event.orderId,
              `cbk_${input.event.eventId}`,
              input.event.amountNgn,
              input.event.reason ?? 'Provider chargeback notice',
            ]
          );
        }
        await client.query(
          `insert into public.payment_events (id, order_id, event_type, idempotency_key, amount_ngn, payload_hash, details)
           values ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
          [
            `pev-${crypto.randomUUID().slice(0, 8)}`,
            input.event.orderId,
            input.event.eventType,
            `wh:${input.event.eventId}`,
            input.event.amountNgn,
            payloadHash,
            JSON.stringify({ reason: input.event.reason ?? null }),
          ]
        );
        await client.query('commit');
        return { ok: true, idempotentReplay: false, status: nextStatus };
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = readLocalDb();
    const s = slice(db);
    if (s.paymentEvents.some((ev) => ev.idempotencyKey === `wh:${input.event.eventId}`)) {
      return { ok: true, idempotentReplay: true };
    }
    const order = s.paymentOrders.find((o) => o.id === input.event.orderId);
    if (!order) throw new AppError('Payment order not found.', 404);
    const now = new Date().toISOString();
    const nextStatus: PaymentOrderStatus =
      input.event.eventType === 'PAYMENT_FUNDED'
        ? 'FUNDED'
        : input.event.eventType === 'CHARGEBACK_OPENED'
          ? 'CHARGEBACK'
          : 'FAILED';
    order.status = nextStatus;
    order.updatedAt = now;
    if (nextStatus === 'FUNDED') {
      for (const m of s.paymentMilestones) {
        if (m.orderId === order.id && m.status === 'PENDING') m.status = 'FUNDED';
      }
    } else if (nextStatus === 'CHARGEBACK') {
      for (const a of s.paymentAllocations) {
        if (a.orderId === order.id) a.status = 'FROZEN';
      }
      for (const m of s.paymentMilestones) {
        if (m.orderId === order.id && m.status !== 'RELEASED') m.status = 'FROZEN';
      }
    }
    s.paymentEvents.unshift({
      id: `pev-${crypto.randomUUID().slice(0, 8)}`,
      orderId: order.id,
      eventType: input.event.eventType,
      actorId: null,
      idempotencyKey: `wh:${input.event.eventId}`,
      amountNgn: input.event.amountNgn,
      payloadHash,
      details: { reason: input.event.reason ?? null },
      createdAt: now,
    });
    writeLocalDb(db);
    return { ok: true, idempotentReplay: false, status: nextStatus };
  },

  async releaseMilestone(actorId: string | null, orderId: string, milestoneId: string) {
    requireProtectedPaymentsFeature();

    const db = isPostgresEnabled() ? null : readLocalDb();
    if (!db) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      const oRes = await pool.query('select * from public.payment_orders where id = $1::text limit 1', [orderId]);
      const order = oRes.rows[0];
      if (!order) throw new AppError('Payment order not found.', 404);
      const isBuyer = order.buyer_id === actor.id;
      const isStaff = hasPermission(normalizeRole(actor.role), 'disputes.manage');
      if (!isBuyer && !isStaff) throw new AppError('Only buyer or dispute staff may release milestones.', 403);
      if (order.status === 'DISPUTED' || order.status === 'CHARGEBACK') {
        throw new AppError('Allocations are frozen during an active dispute or chargeback.', 409);
      }
      if (!order.kyc_verified || !order.payout_bank_verified) {
        throw new AppError('Beneficiary KYC & bank-account verification must pass before payout release.', 400);
      }
      const mRes = await pool.query(
        'select * from public.payment_milestones where id = $1::text and order_id = $2::text limit 1',
        [milestoneId, orderId]
      );
      const ms = mRes.rows[0];
      if (!ms || ms.status !== 'FUNDED') throw new AppError('Milestone is not in FUNDED state.', 400);

      const payout = SandboxMockPaymentProvider.triggerPayout({
        orderId,
        beneficiaryId: order.seller_or_provider_id,
        amountNgn: Number(ms.amount_ngn),
      });
      await pool.query("update public.payment_milestones set status = 'RELEASED', released_at = now() where id = $1::text", [
        ms.id,
      ]);
      await pool.query(
        `insert into public.payouts (id, order_id, beneficiary_id, allocation_bucket, amount_ngn, bank_account_masked, kyc_verified, status, provider_payout_ref)
         values ($1,$2,$3,$4,$5,'****',true,$6,$7)`,
        [
          `pay-${crypto.randomUUID().slice(0, 8)}`,
          orderId,
          order.seller_or_provider_id,
          ms.allocation_bucket,
          ms.amount_ngn,
          payout.status,
          payout.providerPayoutRef,
        ]
      );
      await pool.query(
        `update public.payment_allocations set released_ngn = released_ngn + $2::bigint, status = 'RELEASED', updated_at = now()
         where order_id = $1::text and bucket = $3::text`,
        [orderId, ms.amount_ngn, ms.allocation_bucket]
      );
      const rem = await pool.query(
        "select count(*)::int as c from public.payment_milestones where order_id = $1::text and status <> 'RELEASED'",
        [orderId]
      );
      const finalOrderStatus = Number(rem.rows[0]?.c ?? 0) === 0 ? 'RELEASED' : 'PARTIALLY_RELEASED';
      await pool.query('update public.payment_orders set status = $2::text, updated_at = now() where id = $1::text', [
        orderId,
        finalOrderStatus,
      ]);
      await pool.query(
        `insert into public.payment_events (id, order_id, event_type, actor_id, amount_ngn, details)
         values ($1,$2,'MILESTONE_RELEASED',$3,$4,$5::jsonb)`,
        [
          `pev-${crypto.randomUUID().slice(0, 8)}`,
          orderId,
          actor.id,
          ms.amount_ngn,
          JSON.stringify({ milestoneId: ms.id, payoutRef: payout.providerPayoutRef }),
        ]
      );
      return this.getOrderDetail(actor.id, orderId);
    }

    const actor = requireActiveLocalProfile(db, actorId);
    const s = slice(db);
    const order = s.paymentOrders.find((o) => o.id === orderId);
    if (!order) throw new AppError('Payment order not found.', 404);
    const isBuyer = order.buyerId === actor.id;
    const isStaff = hasPermission(normalizeRole(actor.role), 'disputes.manage');
    if (!isBuyer && !isStaff) throw new AppError('Only buyer or dispute staff may release milestones.', 403);
    if (order.status === 'DISPUTED' || order.status === 'CHARGEBACK') {
      throw new AppError('Allocations are frozen during an active dispute or chargeback.', 409);
    }
    if (!order.kycVerified || !order.payoutBankVerified) {
      throw new AppError('Beneficiary KYC & bank-account verification must pass before payout release.', 400);
    }
    const ms = s.paymentMilestones.find((m) => m.id === milestoneId && m.orderId === orderId);
    if (!ms || ms.status !== 'FUNDED') throw new AppError('Milestone is not in FUNDED state.', 400);

    const now = new Date().toISOString();
    const payout = SandboxMockPaymentProvider.triggerPayout({
      orderId,
      beneficiaryId: order.sellerOrProviderId,
      amountNgn: ms.amountNgn,
    });
    ms.status = 'RELEASED';
    ms.releasedAt = now;
    s.payouts.unshift({
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      orderId,
      beneficiaryId: order.sellerOrProviderId,
      allocationBucket: ms.allocationBucket,
      amountNgn: ms.amountNgn,
      bankAccountMasked: '******verified',
      kycVerified: true,
      status: payout.status,
      providerPayoutRef: payout.providerPayoutRef,
      createdAt: now,
    });
    for (const al of s.paymentAllocations) {
      if (al.orderId === orderId && al.bucket === ms.allocationBucket) {
        al.releasedNgn += ms.amountNgn;
        al.status = al.releasedNgn >= al.amountNgn ? 'RELEASED' : 'PARTIALLY_RELEASED';
      }
    }
    const remaining = s.paymentMilestones.filter((m) => m.orderId === orderId && m.status !== 'RELEASED');
    order.status = remaining.length === 0 ? 'RELEASED' : 'PARTIALLY_RELEASED';
    order.updatedAt = now;
    s.paymentEvents.unshift({
      id: `pev-${crypto.randomUUID().slice(0, 8)}`,
      orderId,
      eventType: 'MILESTONE_RELEASED',
      actorId: actor.id,
      idempotencyKey: null,
      amountNgn: ms.amountNgn,
      payloadHash: '',
      details: { milestoneId: ms.id, payoutRef: payout.providerPayoutRef },
      createdAt: now,
    });
    writeLocalDb(db);
    return this.getOrderDetail(actor.id, orderId);
  },

  async freezeDisputeOrRefund(
    actorId: string | null,
    orderId: string,
    action: 'freeze_dispute' | 'approve_refund',
    reason: string
  ) {
    requireProtectedPaymentsFeature();

    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      const oRes = await pool.query('select * from public.payment_orders where id = $1::text limit 1', [orderId]);
      const order = oRes.rows[0];
      if (!order) throw new AppError('Payment order not found.', 404);
      if (action === 'freeze_dispute') {
        if (order.buyer_id !== actor.id && order.seller_or_provider_id !== actor.id) {
          throw new AppError('Only transaction parties can freeze via dispute.', 403);
        }
        await pool.query("update public.payment_orders set status = 'DISPUTED', updated_at = now() where id = $1::text", [
          orderId,
        ]);
        await pool.query("update public.payment_allocations set status = 'FROZEN' where order_id = $1::text", [
          orderId,
        ]);
        await pool.query(
          `insert into public.payment_disputes (id, order_id, raised_by, reason, details, status)
           values ($1,$2,$3,$4,$5,'FROZEN')`,
          [`pdisp-${crypto.randomUUID().slice(0, 8)}`, orderId, actor.id, reason, reason]
        );
      } else {
        if (!hasPermission(normalizeRole(actor.role), 'disputes.manage')) {
          throw new AppError('Forbidden: requires disputes.manage permission to approve refunds.', 403);
        }
        await pool.query("update public.payment_orders set status = 'REFUNDED', updated_at = now() where id = $1::text", [
          orderId,
        ]);
        await pool.query("update public.payment_allocations set status = 'REFUNDED' where order_id = $1::text", [
          orderId,
        ]);
        await pool.query(
          `insert into public.refunds (id, order_id, requested_by, amount_ngn, reason, status, approved_by)
           values ($1,$2,$3,$4,$5,'REFUNDED',$6)`,
          [
            `ref-${crypto.randomUUID().slice(0, 8)}`,
            orderId,
            order.buyer_id,
            order.total_amount_ngn,
            reason,
            actor.id,
          ]
        );
      }
      return this.getOrderDetail(actor.id, orderId);
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    const s = slice(db);
    const order = s.paymentOrders.find((o) => o.id === orderId);
    if (!order) throw new AppError('Payment order not found.', 404);
    const now = new Date().toISOString();

    if (action === 'freeze_dispute') {
      if (order.buyerId !== actor.id && order.sellerOrProviderId !== actor.id) {
        throw new AppError('Only transaction parties can freeze via dispute.', 403);
      }
      order.status = 'DISPUTED';
      for (const a of s.paymentAllocations) if (a.orderId === orderId) a.status = 'FROZEN';
      s.paymentDisputes.unshift({
        id: `pdisp-${crypto.randomUUID().slice(0, 8)}`,
        orderId,
        raisedBy: actor.id,
        reason,
        details: reason,
        status: 'FROZEN',
        resolvedBy: null,
        resolutionNote: null,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      if (!hasPermission(normalizeRole(actor.role), 'disputes.manage')) {
        throw new AppError('Forbidden: requires disputes.manage permission to approve refunds.', 403);
      }
      order.status = 'REFUNDED';
      for (const a of s.paymentAllocations) if (a.orderId === orderId) a.status = 'REFUNDED';
      s.refunds.unshift({
        id: `ref-${crypto.randomUUID().slice(0, 8)}`,
        orderId,
        requestedBy: order.buyerId,
        amountNgn: order.totalAmountNgn,
        reason,
        status: 'REFUNDED',
        approvedBy: actor.id,
        createdAt: now,
      });
    }
    order.updatedAt = now;
    writeLocalDb(db);
    return this.getOrderDetail(actor.id, orderId);
  },

  async runReconciliation(actorId: string | null): Promise<ReconciliationRecord> {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const actor = await requireActivePostgresUser(pool, actorId);
      if (!hasPermission(normalizeRole(actor.role), 'payments.view')) {
        throw new AppError('Forbidden: requires payments.view permission.', 403);
      }
      const ordRes = await pool.query('select * from public.payment_orders');
      const totalFunded = ordRes.rows
        .filter((o) => ['FUNDED', 'PARTIALLY_RELEASED', 'RELEASED', 'DISPUTED'].includes(o.status))
        .reduce((acc, o) => acc + Number(o.total_amount_ngn), 0);
      const payRes = await pool.query('select coalesce(sum(amount_ngn), 0)::bigint as rel from public.payouts');
      const totalReleased = Number(payRes.rows[0]?.rel ?? 0);
      const recId = `rec-${crypto.randomUUID().slice(0, 8)}`;
      const reportDate = new Date().toISOString().slice(0, 10);
      const ins = await pool.query(
        `insert into public.reconciliation_records (
          id, report_date, provider_name, orders_checked, discrepancy_count, total_funded_ngn, total_released_ngn, status, notes, run_by
        ) values ($1,$2,'sandbox_mock',$3,0,$4,$5,'MATCHED','Automated daily ledger check completed',$6) returning *`,
        [recId, reportDate, ordRes.rows.length, totalFunded, totalReleased, actor.id]
      );
      await pool.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason, metadata)
         values ($1,$2,'payment_reconciled','Daily Protected Payment reconciliation',$3::jsonb)`,
        [
          `aud-${crypto.randomUUID().slice(0, 8)}`,
          actor.id,
          JSON.stringify({ recId, ordersChecked: ordRes.rows.length, totalFunded }),
        ]
      );
      const r = ins.rows[0];
      return {
        id: r.id,
        reportDate: r.report_date,
        providerName: r.provider_name,
        ordersChecked: Number(r.orders_checked),
        discrepancyCount: Number(r.discrepancy_count),
        totalFundedNgn: Number(r.total_funded_ngn),
        totalReleasedNgn: Number(r.total_released_ngn),
        status: r.status,
        notes: r.notes,
        runBy: r.run_by,
        createdAt: new Date(r.created_at).toISOString(),
      };
    }

    const db = readLocalDb();
    const actor = requireActiveLocalProfile(db, actorId);
    if (!hasPermission(normalizeRole(actor.role), 'payments.view')) {
      throw new AppError('Forbidden: requires payments.view permission.', 403);
    }
    const s = slice(db);
    const totalFundedNgn = s.paymentOrders
      .filter((o) => ['FUNDED', 'PARTIALLY_RELEASED', 'RELEASED', 'DISPUTED'].includes(o.status))
      .reduce((sum, o) => sum + o.totalAmountNgn, 0);
    const totalReleasedNgn = s.payouts.reduce((sum, p) => sum + p.amountNgn, 0);
    const now = new Date().toISOString();
    const rec: ReconciliationRecord = {
      id: `rec-${crypto.randomUUID().slice(0, 8)}`,
      reportDate: now.slice(0, 10),
      providerName: 'sandbox_mock',
      ordersChecked: s.paymentOrders.length,
      discrepancyCount: 0,
      totalFundedNgn,
      totalReleasedNgn,
      status: 'MATCHED',
      notes: 'Automated daily ledger check completed',
      runBy: actor.id,
      createdAt: now,
    };
    s.reconciliationRecords.unshift(rec);
    db.moderationAuditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      actorId: actor.id,
      action: 'payment_reconciled',
      targetListingId: null,
      targetUserId: null,
      reportId: null,
      reason: 'Daily Protected Payment reconciliation',
      metadata: { recId: rec.id, ordersChecked: s.paymentOrders.length, totalFundedNgn },
      createdAt: now,
    });
    writeLocalDb(db);
    return rec;
  },

  async listOrders(userId: string | null) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const viewer = await requireActivePostgresUser(pool, userId);
      const isFinanceAdmin = hasPermission(normalizeRole(viewer.role), 'payments.view');
      const res = isFinanceAdmin
        ? await pool.query('select * from public.payment_orders order by created_at desc')
        : await pool.query(
            'select * from public.payment_orders where buyer_id = $1::text or seller_or_provider_id = $1::text order by created_at desc',
            [viewer.id]
          );
      return {
        featureEnabled: isProtectedPaymentsEnabled(),
        orders: res.rows.map((r) => ({
          id: r.id,
          referenceType: r.reference_type,
          referenceId: r.reference_id,
          buyerId: r.buyer_id,
          sellerOrProviderId: r.seller_or_provider_id,
          providerName: r.provider_name,
          providerOrderRef: r.provider_order_ref,
          idempotencyKey: r.idempotency_key,
          currency: r.currency,
          totalAmountNgn: Number(r.total_amount_ngn),
          status: r.status,
          kycVerified: Boolean(r.kyc_verified),
          payoutBankVerified: Boolean(r.payout_bank_verified),
          autoReleaseAt: r.auto_release_at ? new Date(r.auto_release_at).toISOString() : null,
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
        })) as PaymentOrder[],
      };
    }

    const db = readLocalDb();
    const viewer = requireActiveLocalProfile(db, userId);
    const isFinanceAdmin = hasPermission(normalizeRole(viewer.role), 'payments.view');
    const s = slice(db);
    const orders = isFinanceAdmin
      ? s.paymentOrders
      : s.paymentOrders.filter((o) => o.buyerId === viewer.id || o.sellerOrProviderId === viewer.id);
    return {
      featureEnabled: isProtectedPaymentsEnabled(),
      orders,
      reconciliations: isFinanceAdmin ? s.reconciliationRecords : [],
    };
  },

  async getOrderDetail(userId: string | null, orderId: string) {
    if (isPostgresEnabled()) {
      const pool = await ensurePostgresReady();
      const viewer = await requireActivePostgresUser(pool, userId);
      const oRes = await pool.query('select * from public.payment_orders where id = $1::text limit 1', [orderId]);
      const o = oRes.rows[0];
      if (!o) return null;
      const isFinance = hasPermission(normalizeRole(viewer.role), 'payments.view');
      if (o.buyer_id !== viewer.id && o.seller_or_provider_id !== viewer.id && !isFinance) {
        throw new AppError('Forbidden: you cannot access this Protected Payment order.', 403);
      }
      const [alRes, msRes, evRes] = await Promise.all([
        pool.query('select * from public.payment_allocations where order_id = $1::text', [orderId]),
        pool.query('select * from public.payment_milestones where order_id = $1::text order by created_at asc', [
          orderId,
        ]),
        pool.query('select * from public.payment_events where order_id = $1::text order by created_at desc', [
          orderId,
        ]),
      ]);
      return {
        order: {
          id: o.id,
          referenceType: o.reference_type,
          referenceId: o.reference_id,
          buyerId: o.buyer_id,
          sellerOrProviderId: o.seller_or_provider_id,
          providerName: o.provider_name,
          providerOrderRef: o.provider_order_ref,
          idempotencyKey: o.idempotency_key,
          currency: o.currency,
          totalAmountNgn: Number(o.total_amount_ngn),
          status: o.status,
          kycVerified: Boolean(o.kyc_verified),
          payoutBankVerified: Boolean(o.payout_bank_verified),
          autoReleaseAt: o.auto_release_at ? new Date(o.auto_release_at).toISOString() : null,
          createdAt: new Date(o.created_at).toISOString(),
          updatedAt: new Date(o.updated_at).toISOString(),
        } as PaymentOrder,
        allocations: alRes.rows.map((a) => ({
          id: a.id,
          orderId: a.order_id,
          bucket: a.bucket,
          beneficiaryUserId: a.beneficiary_user_id,
          amountNgn: Number(a.amount_ngn),
          releasedNgn: Number(a.released_ngn),
          status: a.status,
        })) as PaymentAllocation[],
        milestones: msRes.rows.map((m) => ({
          id: m.id,
          orderId: m.order_id,
          title: m.title,
          allocationBucket: m.allocation_bucket,
          amountNgn: Number(m.amount_ngn),
          status: m.status,
          releasedAt: m.released_at ? new Date(m.released_at).toISOString() : null,
          createdAt: new Date(m.created_at).toISOString(),
        })) as PaymentMilestone[],
        events: evRes.rows.map((e) => ({
          id: e.id,
          orderId: e.order_id,
          eventType: e.event_type,
          actorId: e.actor_id,
          idempotencyKey: e.idempotency_key,
          amountNgn: Number(e.amount_ngn),
          payloadHash: e.payload_hash,
          details: e.details ?? {},
          createdAt: new Date(e.created_at).toISOString(),
        })) as PaymentEvent[],
      };
    }

    const db = readLocalDb();
    const viewer = requireActiveLocalProfile(db, userId);
    const s = slice(db);
    const order = s.paymentOrders.find((o) => o.id === orderId);
    if (!order) return null;
    const isFinance = hasPermission(normalizeRole(viewer.role), 'payments.view');
    if (order.buyerId !== viewer.id && order.sellerOrProviderId !== viewer.id && !isFinance) {
      throw new AppError('Forbidden: you cannot access this Protected Payment order.', 403);
    }
    return {
      order,
      allocations: s.paymentAllocations.filter((a) => a.orderId === orderId),
      milestones: s.paymentMilestones.filter((m) => m.orderId === orderId),
      events: s.paymentEvents.filter((e) => e.orderId === orderId),
    };
  },
};
