import crypto from 'node:crypto';
import { AppError } from '@/lib/server/errors';

export interface StripeCheckoutSessionObject {
  id: string;
  url: string | null;
  status: string | null;
  payment_status: string | null;
  amount_total: number | null;
  currency: string | null;
  client_reference_id: string | null;
  payment_intent: string | null;
  metadata?: Record<string, string>;
}

const STRIPE_API_BASE = 'https://api.stripe.com/v1';

function getStripeSecretKey(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new AppError(
      'STRIPE_SECRET_KEY is not configured. Add your Stripe secret key to enable Stripe checkout.',
      503
    );
  }
  return key;
}

export function resolvePublicAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

/**
 * Generates a Stripe-compatible `Stripe-Signature` header (`t=<sec>,v1=<hmac>`).
 */
export function signStripeWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSec: number = Math.floor(Date.now() / 1000)
): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sig = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

/**
 * Verifies Stripe `Stripe-Signature` HMAC-SHA256 webhook signatures with replay timestamp tolerance.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined = process.env.STRIPE_WEBHOOK_SECRET,
  toleranceSeconds: number = 300
): boolean {
  const trimmedSecret = secret?.trim();
  if (!trimmedSecret || !signatureHeader) return false;

  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestamp: number | null = null;
  const v1Signatures: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k === 't') {
      const parsed = Number(v);
      if (Number.isFinite(parsed) && parsed > 0) timestamp = parsed;
    } else if (k === 'v1' && v) {
      v1Signatures.push(v);
    }
  }

  if (timestamp === null || v1Signatures.length === 0) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (toleranceSeconds > 0 && Math.abs(nowSec - timestamp) > toleranceSeconds) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', trimmedSecret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'utf8');

  return v1Signatures.some((candidate) => {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    return candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf);
  });
}

export async function createStripeCheckoutSession(input: {
  boostId: string;
  orderRef: string;
  productName: string;
  description?: string;
  amountNgn: number;
  currency?: string;
  customerEmail?: string | null;
  targetType: string;
  targetId: string;
  appUrl?: string;
}): Promise<{ sessionId: string; checkoutUrl: string }> {
  const secretKey = getStripeSecretKey();
  const baseUrl = (input.appUrl || resolvePublicAppUrl()).replace(/\/+$/, '');
  const currency = (input.currency || 'NGN').toLowerCase();
  const unitAmountMinorUnits = Math.round(input.amountNgn * 100);
  if (!Number.isFinite(unitAmountMinorUnits) || unitAmountMinorUnits <= 0) {
    throw new AppError('Invalid payment amount for Stripe Checkout.', 400);
  }

  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set(
    'success_url',
    `${baseUrl}/account?boost_paid=${encodeURIComponent(input.boostId)}&session_id={CHECKOUT_SESSION_ID}`
  );
  params.set(
    'cancel_url',
    `${baseUrl}/account?boost_cancelled=${encodeURIComponent(input.boostId)}`
  );
  params.set('client_reference_id', input.orderRef);
  params.set('line_items[0][price_data][currency]', currency);
  params.set('line_items[0][price_data][unit_amount]', String(unitAmountMinorUnits));
  params.set('line_items[0][price_data][product_data][name]', input.productName);
  if (input.description) {
    params.set('line_items[0][price_data][product_data][description]', input.description);
  }
  params.set('line_items[0][quantity]', '1');
  params.set('metadata[boostId]', input.boostId);
  params.set('metadata[orderRef]', input.orderRef);
  params.set('metadata[targetType]', input.targetType);
  params.set('metadata[targetId]', input.targetId);
  if (input.customerEmail?.trim()) {
    params.set('customer_email', input.customerEmail.trim());
  }

  const res = await fetch(`${STRIPE_API_BASE}/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `mk_boost_init_${input.boostId}_${input.orderRef}`,
    },
    body: params.toString(),
  });

  const data = (await res.json()) as StripeCheckoutSessionObject & { error?: { message?: string } };
  if (!res.ok || !data?.id || !data?.url) {
    throw new AppError(
      data?.error?.message || 'Unable to start Stripe Checkout session. Verify Stripe credentials.',
      502
    );
  }
  return { sessionId: data.id, checkoutUrl: data.url };
}

export async function retrieveStripeCheckoutSession(sessionId: string): Promise<StripeCheckoutSessionObject> {
  const secretKey = getStripeSecretKey();
  const cleanId = sessionId.trim();
  if (!cleanId) throw new AppError('Stripe Checkout session ID is required.', 400);

  const res = await fetch(`${STRIPE_API_BASE}/checkout/sessions/${encodeURIComponent(cleanId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secretKey}`,
    },
    cache: 'no-store',
  });

  const data = (await res.json()) as StripeCheckoutSessionObject & { error?: { message?: string } };
  if (!res.ok || !data?.id) {
    throw new AppError(
      data?.error?.message || 'Could not retrieve Stripe Checkout session.',
      res.status === 404 ? 404 : 502
    );
  }
  return data;
}
