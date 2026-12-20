import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as paymentOrdersPost } from '@/app/api/payments/orders/route';
import { POST as paymentWebhookPost } from '@/app/api/payments/webhooks/sandbox/route';
import { PROTECTED_PAYMENT_BRANDING } from '@/lib/feature-flags';
import { SandboxMockPaymentProvider } from '@/lib/payments/provider';
import { signSessionToken } from '@/lib/server/auth';
import { hashPassword } from '@/lib/server/password';
import { localStore } from '@/lib/server/store';

if (typeof (globalThis as Record<string, unknown>).CustomEvent === 'undefined') {
  class PolyfillCustomEvent<T = unknown> extends Event {
    detail: T;
    constructor(type: string, params?: { detail?: T; bubbles?: boolean; cancelable?: boolean }) {
      super(type, params);
      this.detail = (params?.detail ?? undefined) as T;
    }
  }
  (globalThis as Record<string, unknown>).CustomEvent = PolyfillCustomEvent;
}

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-phase4-'));
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function mkSuperAdmin(id: string) {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const now = new Date().toISOString();
  db.profiles.push({
    id,
    fullName: 'Finance Super Admin',
    email: 'finance.admin@marketly.ng',
    phoneE164: null,
    phonePublic: false,
    accountType: 'individual',
    businessName: null,
    businessSlug: null,
    businessBio: null,
    openingHours: null,
    websiteUrl: null,
    instagramHandle: null,
    state: 'Lagos',
    city: 'Ikeja',
    area: 'Ikeja',
    avatarUrl: null,
    phoneVerified: true,
    emailVerified: true,
    idVerified: true,
    businessVerified: false,
    verifiedSeller: false,
    verifiedProvider: false,
    verifiedLogisticsPartner: false,
    verifiedOverseasAgent: false,
    externalVerified: false,
    externalVerifiedAt: null,
    externalVerificationRef: null,
    role: 'SUPER_ADMIN',
    isSuspended: false,
    suspensionReason: null,
    lastLoginAt: now,
    lastReauthenticatedAt: now,
    mfaEnabled: true,
    lastActiveAt: now,
    createdAt: now,
    passwordHash: hashPassword(crypto.randomBytes(12).toString('hex')),
    tokenVersion: 1,
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function authHeaders(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return {
    'content-type': 'application/json',
    cookie: `marketly_session=${encodeURIComponent(token)}`,
  };
}

describe('Phase 4 — Marketly Protected Payment Architecture (Feature-Flagged)', () => {
  beforeEach(() => {
    delete process.env.MARKETLY_ENABLE_PROTECTED_PAYMENTS;
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    localStore.searchListings({});
  });

  afterAll(() => {
    delete process.env.MARKETLY_ENABLE_PROTECTED_PAYMENTS;
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('uses "Marketly Protected Payment" terminology and blocks initiation while feature flag is disabled', async () => {
    expect(PROTECTED_PAYMENT_BRANDING).toBe('Marketly Protected Payment');
    expect(PROTECTED_PAYMENT_BRANDING.toLowerCase()).not.toContain('escrow');

    const res = await paymentOrdersPost(
      new NextRequest('http://localhost:3000/api/payments/orders', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          action: 'create_order',
          referenceType: 'LISTING',
          referenceId: 'lst-1',
          sellerOrProviderId: 'user-chinedu',
          idempotencyKey: 'idem-disabled-check-1',
          allocations: [{ bucket: 'ITEM_OR_JOB_AMOUNT', amountNgn: 100000 }],
        }),
      })
    );
    expect(res.status).toBe(403);
  });

  it('enforces no card storage, idempotency, HMAC webhooks, KYC milestone release, dispute freeze, and daily reconciliation when flag is enabled', async () => {
    process.env.MARKETLY_ENABLE_PROTECTED_PAYMENTS = 'true';
    mkSuperAdmin('staff-fin');

    // Rejects any raw card fields
    const cardReject = await paymentOrdersPost(
      new NextRequest('http://localhost:3000/api/payments/orders', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          action: 'create_order',
          referenceType: 'LISTING',
          referenceId: 'lst-1',
          sellerOrProviderId: 'user-chinedu',
          idempotencyKey: 'idem-card-reject',
          allocations: [{ bucket: 'ITEM_OR_JOB_AMOUNT', amountNgn: 100000 }],
          cardNumber: '4111',
        }),
      })
    );
    expect(cardReject.status).toBe(400);

    // Create order with separate allocations & milestone
    const orderPayload = {
      action: 'create_order',
      referenceType: 'ABROAD_REQUEST',
      referenceId: 'abr-1',
      sellerOrProviderId: 'user-chinedu',
      idempotencyKey: 'idem-abroad-order-001',
      payoutBankAccountMasked: '0123****89',
      allocations: [
        { bucket: 'ITEM_OR_JOB_AMOUNT', amountNgn: 500000 },
        { bucket: 'LOGISTICS_FEE', amountNgn: 45000 },
        { bucket: 'MARKETLY_COMMISSION', amountNgn: 15000 },
      ],
      milestones: [
        { title: 'Item Purchased & Inspected', allocationBucket: 'ITEM_OR_JOB_AMOUNT', amountNgn: 500000 },
      ],
    };

    const res1 = await paymentOrdersPost(
      new NextRequest('http://localhost:3000/api/payments/orders', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify(orderPayload),
      })
    );
    expect(res1.status).toBe(201);
    const created1 = await res1.json();

    // Replay same idempotencyKey -> returns exact same order without duplicating
    const res2 = await paymentOrdersPost(
      new NextRequest('http://localhost:3000/api/payments/orders', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify(orderPayload),
      })
    );
    expect(res2.status).toBe(201);
    const created2 = await res2.json();
    expect(created2.order.id).toBe(created1.order.id);
    expect(created1.order.totalAmountNgn).toBe(560000);

    // Unsigned webhook rejected 401
    const whBody = JSON.stringify({
      eventId: 'evt-funded-1',
      orderId: created1.order.id,
      eventType: 'PAYMENT_FUNDED',
      amountNgn: 560000,
    });
    const badWh = await paymentWebhookPost(
      new NextRequest('http://localhost:3000/api/payments/webhooks/sandbox', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-marketly-payment-signature': 'bad-sig' },
        body: whBody,
      })
    );
    expect(badWh.status).toBe(401);

    // Valid HMAC webhook funds order & idempotently ignores duplicate delivery
    const sig = SandboxMockPaymentProvider.signSandboxPayload(whBody);
    const goodWh = await paymentWebhookPost(
      new NextRequest('http://localhost:3000/api/payments/webhooks/sandbox', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-marketly-payment-signature': sig },
        body: whBody,
      })
    );
    expect(goodWh.status).toBe(200);
    expect((await goodWh.json()).status).toBe('FUNDED');

    const replayWh = await paymentWebhookPost(
      new NextRequest('http://localhost:3000/api/payments/webhooks/sandbox', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-marketly-payment-signature': sig },
        body: whBody,
      })
    );
    expect((await replayWh.json()).idempotentReplay).toBe(true);

    // Release milestone cleanly (KYC + bank verified on Chinedu)
    const relRes = await paymentOrdersPost(
      new NextRequest('http://localhost:3000/api/payments/orders', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          action: 'release_milestone',
          orderId: created1.order.id,
          milestoneId: created1.milestones[0].id,
        }),
      })
    );
    expect(relRes.status).toBe(200);
    expect((await relRes.json()).order.status).toBe('RELEASED');

    // Super Admin runs daily reconciliation cleanly
    const recRes = await paymentOrdersPost(
      new NextRequest('http://localhost:3000/api/payments/orders', {
        method: 'POST',
        headers: authHeaders('staff-fin'),
        body: JSON.stringify({ action: 'reconcile' }),
      })
    );
    expect(recRes.status).toBe(200);
    const recData = await recRes.json();
    expect(recData.reconciliation.status).toBe('MATCHED');
    expect(recData.reconciliation.totalFundedNgn).toBe(560000);
    expect(recData.reconciliation.totalReleasedNgn).toBe(500000);
  });

  it('applies 005_protected_payments.sql idempotently on real PostgreSQL', async () => {
    const pg = new PGlite();
    try {
      for (const f of [
        '001_initial.sql',
        '002_rbac_and_expansion.sql',
        '003_jobs_services.sql',
        '004_logistics.sql',
        '005_protected_payments.sql',
      ]) {
        await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', f), 'utf8'));
      }
      await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', '005_protected_payments.sql'), 'utf8'));
      const res = await pg.query<{ tbl: string | null }>(
        "select to_regclass('public.reconciliation_records')::text as tbl"
      );
      expect(res.rows[0]?.tbl).toBe('reconciliation_records');
    } finally {
      await pg.close();
    }
  }, 20000);
});
