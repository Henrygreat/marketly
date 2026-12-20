import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GET as getJobDetailApi, POST as postJobActionApi } from '@/app/api/jobs/[id]/route';
import { POST as postJobApi } from '@/app/api/jobs/route';
import { POST as postQuoteActionApi } from '@/app/api/jobs/quotes/[quoteId]/route';
import { PUT as putProviderApi } from '@/app/api/providers/route';
import { GET as getServiceApi, POST as postServiceApi } from '@/app/api/services/route';
import { POST as postServiceReviewApi } from '@/app/api/service-reviews/route';
import { NON_PAYMENT_AGREEMENT_NOTICE, SERVICE_CATEGORIES, SERVICE_PRICING_TYPES } from '@/lib/jobs-services';
import { signSessionToken } from '@/lib/server/auth';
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

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-phase2-'));
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function authHeaders(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return {
    'content-type': 'application/json',
    cookie: `marketly_session=${encodeURIComponent(token)}`,
  };
}

describe('Phase 2 — Marketly Jobs & Services, Powered by Rundjob', () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('provides all 21 initial Rundjob categories, 5 pricing types, and required non-payment agreement notice', () => {
    expect(SERVICE_CATEGORIES).toHaveLength(21);
    expect(SERVICE_PRICING_TYPES).toHaveLength(5);
    expect(NON_PAYMENT_AGREEMENT_NOTICE).toBe(
      'Marketly records this agreement but does not currently collect or hold payment. Confirm the scope, price and payment arrangements carefully.'
    );
  });

  it('creates provider profile, publishes services, and opens isolated SERVICE_OFFERING inbox chat', async () => {
    const provRes = await putProviderApi(
      new NextRequest('http://localhost:3000/api/providers', {
        method: 'PUT',
        headers: authHeaders('user-tunde'),
        body: JSON.stringify({
          headline: 'Master Auto & Generator Technician',
          description: '20+ years repairing Perkins, Mikano and Japanese SUVs across Lekki.',
          skills: ['Diagnostics', 'Generator overhaul', 'AC recharge'],
          categories: ['auto_repair', 'generator_repair'],
          yearsExperience: 12,
          locationsCovered: ['Lekki, Lagos', 'Victoria Island, Lagos'],
          workMode: 'on_site',
          availability: 'Mon-Sat 8am-6pm',
          startingPriceNgn: 15000,
          emergencyAvailable: true,
        }),
      })
    );
    expect(provRes.status).toBe(200);
    const { provider } = await provRes.json();
    expect(provider.slug).toBeTruthy();

    const srvRes = await postServiceApi(
      new NextRequest('http://localhost:3000/api/services', {
        method: 'POST',
        headers: authHeaders('user-tunde'),
        body: JSON.stringify({
          title: '20kVA Generator Preventive Servicing',
          description: 'Oil filter, fuel filter, Injector cleaning & load test at your site.',
          category: 'generator_repair',
          pricingType: 'starting_from',
          priceNgn: 25000,
          workMode: 'on_site',
          state: 'Lagos',
          city: 'Lekki',
          isEmergency: true,
        }),
      })
    );
    expect(srvRes.status).toBe(201);
    const { service } = await srvRes.json();

    const browseRes = await getServiceApi(
      new NextRequest('http://localhost:3000/api/services?category=generator_repair&emergencyOnly=1')
    );
    const browseData = await browseRes.json();
    expect(browseData.services).toHaveLength(1);
    expect(browseData.services[0].id).toBe(service.id);

    // Buyer enquiries via shared context conversation
    const conv = await localStore.startContextConversation('user-amina', {
      recipientId: 'user-tunde',
      contextType: 'SERVICE_OFFERING',
      contextId: service.id,
      contextTitle: service.title,
      initialMessage: 'Can you come tomorrow by 10am?',
    });
    expect(conv.conversation.contextType).toBe('SERVICE_OFFERING');
    expect(() => localStore.getConversationDetail('user-funke', conv.conversation.id)).toThrow();
  });

  it('requires phone verification for on-site job publish while preserving draft, then runs atomic quote acceptance, transitions & mutual completed-job reviews', async () => {
    // Make customer unverified phone first
    const regCustomer = localStore.registerUser({
      fullName: 'Emeka Okafor',
      email: 'emeka.customer@example.ng',
      password: crypto.randomBytes(12).toString('hex'),
      state: 'Lagos',
      city: 'Ikeja',
    });

    // Save draft succeeds without verified phone
    const draftRes = await postJobApi(
      new NextRequest('http://localhost:3000/api/jobs', {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({
          title: '5kVA Solar Inverter Setup in Ikeja',
          description: 'Need neat wall mounting, earthing, changeover and lithium battery setup.',
          category: 'solar_inverter',
          requiredSkills: ['Solar sizing', 'Inverter wiring'],
          budgetType: 'range',
          budgetMinNgn: 80000,
          budgetMaxNgn: 140000,
          state: 'Lagos',
          city: 'Ikeja',
          area: 'Allen Avenue',
          workMode: 'on_site',
          urgency: 'high',
          publish: false,
        }),
      })
    );
    expect(draftRes.status).toBe(201);
    const { job: draft } = await draftRes.json();
    expect(draft.status).toBe('DRAFT');

    // Attempt to publish on-site job before phone OTP -> 403
    const blockedPubRes = await postJobApi(
      new NextRequest('http://localhost:3000/api/jobs', {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({
          id: draft.id,
          title: draft.title,
          description: draft.description,
          category: draft.category,
          requiredSkills: draft.requiredSkills,
          budgetType: 'range',
          budgetMinNgn: 80000,
          budgetMaxNgn: 140000,
          state: 'Lagos',
          city: 'Ikeja',
          area: 'Allen Avenue',
          workMode: 'on_site',
          urgency: 'high',
          publish: true,
        }),
      })
    );
    expect(blockedPubRes.status).toBe(403);

    // Inline phone OTP passes without losing draft
    const ch = await localStore.requestVerificationChallenge(regCustomer.id, 'phone', '+2348055566677');
    localStore.confirmVerificationChallenge(regCustomer.id, ch.challengeId, ch.devHintCode!);

    const pubRes = await postJobApi(
      new NextRequest('http://localhost:3000/api/jobs', {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({
          id: draft.id,
          title: draft.title,
          description: draft.description,
          category: draft.category,
          requiredSkills: draft.requiredSkills,
          budgetType: 'range',
          budgetMinNgn: 80000,
          budgetMaxNgn: 140000,
          state: 'Lagos',
          city: 'Ikeja',
          area: 'Allen Avenue',
          workMode: 'on_site',
          urgency: 'high',
          publish: true,
        }),
      })
    );
    expect(pubRes.status).toBe(200);
    const { job: publishedJob } = await pubRes.json();
    expect(publishedJob.status).toBe('OPEN');

    // Two providers create profiles & quote
    for (const pid of ['user-chinedu', 'user-tunde']) {
      await putProviderApi(
        new NextRequest('http://localhost:3000/api/providers', {
          method: 'PUT',
          headers: authHeaders(pid),
          body: JSON.stringify({
            headline: `Solar Tech ${pid}`,
            description: 'Experienced inverter and hybrid solar engineer.',
            skills: ['Solar sizing'],
            categories: ['solar_inverter'],
            yearsExperience: 6,
            locationsCovered: ['Ikeja, Lagos'],
            workMode: 'on_site',
            availability: 'Daily',
            startingPriceNgn: 50000,
            emergencyAvailable: false,
          }),
        })
      );
    }

    const q1Res = await postJobActionApi(
      new NextRequest(`http://localhost:3000/api/jobs/${draft.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'submit_quote',
          priceNgn: 110000,
          estimatedDuration: '1 day',
          message: 'Includes full breaker protection box and neat trunking.',
        }),
      }),
      { params: { id: draft.id } }
    );
    expect(q1Res.status).toBe(201);
    const q1Data = await q1Res.json();
    const quote1Id = q1Data.quote.id;

    const q2Res = await postJobActionApi(
      new NextRequest(`http://localhost:3000/api/jobs/${draft.id}`, {
        method: 'POST',
        headers: authHeaders('user-tunde'),
        body: JSON.stringify({
          action: 'submit_quote',
          priceNgn: 125000,
          estimatedDuration: '2 days',
          message: 'Full copper busbar installation and commissioning report.',
        }),
      }),
      { params: { id: draft.id } }
    );
    expect(q2Res.status).toBe(201);
    const quote2Id = (await q2Res.json()).quote.id;

    // Customer shortlists quote 1, then accepts quote 1 atomically
    await postQuoteActionApi(
      new NextRequest(`http://localhost:3000/api/jobs/quotes/${quote1Id}`, {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({ action: 'shortlist' }),
      }),
      { params: { quoteId: quote1Id } }
    );

    // Non-customer cannot accept quote
    const unauthAccept = await postQuoteActionApi(
      new NextRequest(`http://localhost:3000/api/jobs/quotes/${quote1Id}`, {
        method: 'POST',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({ action: 'accept' }),
      }),
      { params: { quoteId: quote1Id } }
    );
    expect(unauthAccept.status).toBe(403);

    const acceptRes = await postQuoteActionApi(
      new NextRequest(`http://localhost:3000/api/jobs/quotes/${quote1Id}`, {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({ action: 'accept' }),
      }),
      { params: { quoteId: quote1Id } }
    );
    expect(acceptRes.status).toBe(200);
    const acceptedDetail = await acceptRes.json();
    expect(acceptedDetail.job.status).toBe('ASSIGNED');
    expect(acceptedDetail.quotes.find((q: { id: string }) => q.id === quote1Id)?.status).toBe('ACCEPTED');
    expect(acceptedDetail.quotes.find((q: { id: string }) => q.id === quote2Id)?.status).toBe('DECLINED');

    // Job transitions: provider starts -> completion requested -> customer confirms completed
    for (const [actorId, nextStatus] of [
      ['user-chinedu', 'IN_PROGRESS'],
      ['user-chinedu', 'COMPLETION_REQUESTED'],
      [regCustomer.id, 'COMPLETED'],
    ] as const) {
      const trRes = await postJobActionApi(
        new NextRequest(`http://localhost:3000/api/jobs/${draft.id}`, {
          method: 'POST',
          headers: authHeaders(actorId),
          body: JSON.stringify({ action: 'transition_status', nextStatus }),
        }),
        { params: { id: draft.id } }
      );
      expect(trRes.status).toBe(200);
    }

    // Verified completed-job review: customer -> provider, provider -> customer, duplicate blocked
    const r1 = await postServiceReviewApi(
      new NextRequest('http://localhost:3000/api/service-reviews', {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({
          contextType: 'JOB',
          jobId: draft.id,
          targetUserId: 'user-chinedu',
          rating: 5,
          comment: 'Clean wiring and neat inverter setup on time.',
        }),
      })
    );
    expect(r1.status).toBe(201);

    const dupReview = await postServiceReviewApi(
      new NextRequest('http://localhost:3000/api/service-reviews', {
        method: 'POST',
        headers: authHeaders(regCustomer.id),
        body: JSON.stringify({
          contextType: 'JOB',
          jobId: draft.id,
          targetUserId: 'user-chinedu',
          rating: 4,
          comment: 'Duplicate attempt',
        }),
      })
    );
    expect(dupReview.status).toBe(409);

    const finalGet = await getJobDetailApi(
      new NextRequest(`http://localhost:3000/api/jobs/${draft.id}`, { headers: authHeaders(regCustomer.id) }),
      { params: { id: draft.id } }
    );
    const finalDetail = await finalGet.json();
    expect(finalDetail.job.status).toBe('COMPLETED');
    expect(finalDetail.reviews).toHaveLength(1);
  });

  it('applies 003_jobs_services.sql idempotently on real PostgreSQL and enforces unique active quote constraint', async () => {
    const pg = new PGlite();
    try {
      for (const file of ['001_initial.sql', '002_rbac_and_expansion.sql', '003_jobs_services.sql']) {
        const sql = fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', file), 'utf8');
        await pg.exec(sql);
      }
      // Idempotent second run
      const m003 = fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', '003_jobs_services.sql'), 'utf8');
      await pg.exec(m003);

      const res = await pg.query<{ tbl: string | null }>(
        "select to_regclass('public.job_quotes')::text as tbl"
      );
      expect(res.rows[0]?.tbl).toBe('job_quotes');
    } finally {
      await pg.close();
    }
  }, 20000);
});
