import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as abroadAgentsPost } from '@/app/api/abroad/agents/route';
import { POST as abroadRequestActionPost } from '@/app/api/abroad/requests/[id]/route';
import { POST as abroadRequestsPost } from '@/app/api/abroad/requests/route';
import { ABROAD_CUSTOMS_DISCLAIMER } from '@/lib/abroad';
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

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-phase5-'));
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function mkStaff(id: string, email: string, role: 'VERIFICATION_OFFICER') {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const now = new Date().toISOString();
  db.profiles.push({
    id,
    fullName: 'Verification Officer',
    email,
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
    role,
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

describe('Phase 5 — Marketly Abroad UK-to-Nigeria (Feature-Flagged)', () => {
  beforeEach(() => {
    process.env.MARKETLY_ENABLE_ABROAD = 'false';
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    localStore.searchListings({});
  });

  afterAll(() => {
    delete process.env.MARKETLY_ENABLE_ABROAD;
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('blocks abroad request creation while feature flag is off, and supports full UK-to-NG sourcing, agent approval, customs disclaimer, and electronics inspection when enabled', async () => {
    expect(ABROAD_CUSTOMS_DISCLAIMER).toContain('non-guaranteed estimates');

    const disabledRes = await abroadRequestsPost(
      new NextRequest('http://localhost:3000/api/abroad/requests', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          productName: 'iPhone 15 Pro 256GB',
          itemCategory: 'Phones',
          maxBudgetNgn: 1650000,
          destinationState: 'Abuja (FCT)',
          destinationCity: 'Wuse',
        }),
      })
    );
    expect(disabledRes.status).toBe(403);

    process.env.MARKETLY_ENABLE_ABROAD = 'true';
    mkStaff('staff-ver', 'abroad.ver@marketly.ng', 'VERIFICATION_OFFICER');

    // UK Purchasing agent applies -> PENDING until verification.grant
    const applyRes = await abroadAgentsPost(
      new NextRequest('http://localhost:3000/api/abroad/agents', {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'apply',
          companyOrAgentName: 'LondonSource UK Ltd',
          baseCity: 'London',
          ukCompanyOrIdRef: 'UK-CH-12345678',
          bankAccountNumber: '88776655',
          specialityCategories: ['Phones', 'Laptops'],
          feeStructure: '5% sourcing + £15 inspection',
        }),
      })
    );
    expect(applyRes.status).toBe(201);
    const { agent } = await applyRes.json();
    expect(agent.status).toBe('PENDING');

    const reqRes = await abroadRequestsPost(
      new NextRequest('http://localhost:3000/api/abroad/requests', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          productName: 'iPhone 15 Pro 256GB Natural Titanium (Unlocked UK)',
          productUrl: 'https://www.apple.com/uk/shop/buy-iphone/iphone-15-pro',
          brand: 'Apple',
          model: 'iPhone 15 Pro 256GB',
          itemCategory: 'Phones',
          condition: 'brand_new',
          maxBudgetNgn: 1900000,
          destinationState: 'Abuja (FCT)',
          destinationCity: 'Wuse',
        }),
      })
    );
    expect(reqRes.status).toBe(201);
    const { request } = await reqRes.json();

    // Pending agent cannot quote yet (403)
    const pendingQuote = await abroadRequestActionPost(
      new NextRequest(`http://localhost:3000/api/abroad/requests/${request.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'submit_quote',
          productPriceNgn: 1450000,
          agentFeeNgn: 70000,
          internationalShippingNgn: 65000,
          estimatedCustomsNgn: 85000,
          deliveryEstimate: '10 days',
        }),
      }),
      { params: { id: request.id } }
    );
    expect(pendingQuote.status).toBe(403);

    // Verification Officer approves UK agent
    const approveRes = await abroadAgentsPost(
      new NextRequest('http://localhost:3000/api/abroad/agents', {
        method: 'POST',
        headers: authHeaders('staff-ver'),
        body: JSON.stringify({
          action: 'verify',
          agentId: agent.id,
          decision: 'APPROVED',
          reason: 'UK Companies House incorporation verified.',
        }),
      })
    );
    expect(approveRes.status).toBe(200);

    // Approved agent submits itemised UK-to-Nigeria landed quote
    const quoteRes = await abroadRequestActionPost(
      new NextRequest(`http://localhost:3000/api/abroad/requests/${request.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'submit_quote',
          productPriceNgn: 1450000,
          ukTaxesNgn: 0,
          agentFeeNgn: 70000,
          inspectionFeeNgn: 20000,
          internationalShippingNgn: 65000,
          insuranceNgn: 25000,
          estimatedCustomsNgn: 85000,
          localDeliveryNgn: 15000,
          customsPayer: 'BUYER_PAYS_ADJUSTMENT',
          deliveryEstimate: '7-10 business days via Heathrow air cargo',
        }),
      }),
      { params: { id: request.id } }
    );
    expect(quoteRes.status).toBe(201);
    const qData = await quoteRes.json();
    expect(qData.quote.totalLandedCostNgn).toBe(1730000);
    expect(qData.quote.customsDisclaimer).toContain('non-guaranteed estimates');

    // Buyer selects agent
    const selRes = await abroadRequestActionPost(
      new NextRequest(`http://localhost:3000/api/abroad/requests/${request.id}`, {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({ action: 'accept_quote', quoteId: qData.quote.id }),
      }),
      { params: { id: request.id } }
    );
    expect((await selRes.json()).request.status).toBe('AGENT_SELECTED');

    // Agent uploads UK receipt & electronics inspection report (IMEI/lock/battery/activation lock)
    await abroadRequestActionPost(
      new NextRequest(`http://localhost:3000/api/abroad/requests/${request.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'purchase_evidence',
          receiptNumber: 'APL-UK-900112',
          amountPaidGbp: 999,
          purchaseDate: '2026-12-20',
        }),
      }),
      { params: { id: request.id } }
    );

    const inspRes = await abroadRequestActionPost(
      new NextRequest(`http://localhost:3000/api/abroad/requests/${request.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'inspection_report',
          imeiOrSerial: '358911092837111',
          networkLockStatus: 'Factory Unlocked (SIM-Free)',
          batteryHealthPct: 100,
          activationLockStatus: 'Find My iPhone OFF / Clean',
          packageCondition: 'Factory sealed Apple UK box',
          warrantyInfo: '1 Year Apple UK Limited Warranty',
          passed: true,
        }),
      }),
      { params: { id: request.id } }
    );
    expect(inspRes.status).toBe(201);
    const inspData = await inspRes.json();
    expect(inspData.request.status).toBe('INSPECTED');
    expect(inspData.inspections[0].imeiOrSerial).toBe('358911092837111');
    expect(inspData.inspections[0].batteryHealthPct).toBe(100);
  });

  it('applies 006_abroad.sql idempotently on real PostgreSQL', async () => {
    const pg = new PGlite();
    try {
      for (const f of [
        '001_initial.sql',
        '002_rbac_and_expansion.sql',
        '003_jobs_services.sql',
        '004_logistics.sql',
        '005_protected_payments.sql',
        '006_abroad.sql',
      ]) {
        await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', f), 'utf8'));
      }
      await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', '006_abroad.sql'), 'utf8'));
      const res = await pg.query<{ tbl: string | null }>(
        "select to_regclass('public.inspection_reports')::text as tbl"
      );
      expect(res.rows[0]?.tbl).toBe('inspection_reports');
    } finally {
      await pg.close();
    }
  }, 20000);
});
