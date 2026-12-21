import crypto from 'node:crypto';
import { AppError } from '@/lib/server/errors';
import { verifyStripeWebhookSignature } from './stripe';

export type PaymentOrderStatus =
  | 'CREATED'
  | 'AWAITING_PAYMENT'
  | 'FUNDED'
  | 'PARTIALLY_RELEASED'
  | 'RELEASE_PENDING'
  | 'RELEASED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'DISPUTED'
  | 'CHARGEBACK'
  | 'FAILED'
  | 'CANCELLED';

export type AllocationBucket =
  | 'ITEM_OR_JOB_AMOUNT'
  | 'AGENT_OR_PROVIDER_FEE'
  | 'LOGISTICS_FEE'
  | 'INSURANCE'
  | 'CUSTOMS'
  | 'MARKETLY_COMMISSION';

export interface ProviderInitResult {
  providerName: string;
  providerOrderRef: string;
  checkoutHintUrl: string;
  status: 'AWAITING_PAYMENT';
}

export interface ProviderPayoutResult {
  providerPayoutRef: string;
  status: 'QUEUED_WITH_PROVIDER' | 'PAID';
}

export interface ProtectedPaymentProvider {
  readonly name: string;
  initializeOrder(input: {
    orderId: string;
    totalAmountNgn: number;
    buyerEmail: string;
    idempotencyKey: string;
  }): ProviderInitResult;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;
  signSandboxPayload(rawBody: string): string;
  triggerPayout(input: {
    orderId: string;
    beneficiaryId: string;
    amountNgn: number;
  }): ProviderPayoutResult;
}

function getWebhookSecret(): string {
  const configured = process.env.MARKETLY_PAYMENT_WEBHOOK_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new AppError(
      'MARKETLY_PAYMENT_WEBHOOK_SECRET is required in production before Protected Payments can accept webhooks.',
      500
    );
  }
  const fallback = process.env.MARKETLY_SESSION_SECRET?.trim() || crypto.randomBytes(24).toString('hex');
  return `dev-${fallback}`;
}

let cachedDevKey: string | null = null;
function resolveSigningKey(): string {
  const envKey = process.env.MARKETLY_PAYMENT_WEBHOOK_SECRET?.trim();
  if (envKey) return envKey;
  if (process.env.NODE_ENV === 'production') return getWebhookSecret();
  if (!cachedDevKey) {
    cachedDevKey = process.env.MARKETLY_SESSION_SECRET?.trim() || crypto.randomBytes(24).toString('hex');
  }
  return cachedDevKey;
}

export const SandboxMockPaymentProvider: ProtectedPaymentProvider = {
  name: 'sandbox_mock',

  initializeOrder(input) {
    return {
      providerName: 'sandbox_mock',
      providerOrderRef: `sbx_ord_${input.orderId}`,
      checkoutHintUrl: `/api/payments/sandbox-checkout/${input.orderId}`,
      status: 'AWAITING_PAYMENT',
    };
  },

  signSandboxPayload(rawBody) {
    return crypto.createHmac('sha256', resolveSigningKey()).update(rawBody).digest('hex');
  },

  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!signatureHeader) return false;
    const expected = crypto.createHmac('sha256', resolveSigningKey()).update(rawBody).digest('hex');
    const a = Buffer.from(signatureHeader.trim());
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  },

  triggerPayout(input) {
    return {
      providerPayoutRef: `sbx_pay_${input.orderId}_${crypto.randomBytes(3).toString('hex')}`,
      status: 'QUEUED_WITH_PROVIDER',
    };
  },
};

export const StripePaymentProvider: ProtectedPaymentProvider = {
  name: 'stripe',

  initializeOrder(input) {
    return {
      providerName: 'stripe',
      providerOrderRef: `stripe_ord_${input.orderId}`,
      checkoutHintUrl: '/account',
      status: 'AWAITING_PAYMENT',
    };
  },

  signSandboxPayload() {
    throw new AppError('Stripe payloads must be signed by Stripe webhook secrets.', 400);
  },

  verifyWebhookSignature(rawBody, signatureHeader) {
    return verifyStripeWebhookSignature(rawBody, signatureHeader);
  },

  triggerPayout(input) {
    return {
      providerPayoutRef: `stripe_po_${input.orderId}_${crypto.randomBytes(3).toString('hex')}`,
      status: 'QUEUED_WITH_PROVIDER',
    };
  },
};

const FORBIDDEN_CARD_FIELDS = [
  'cardnumber',
  'pan',
  'cvv',
  'cvc',
  'securitycode',
  'expiry',
  'expirymonth',
  'expiryyear',
  'pin',
];

export function assertNoCardDetailsStored(payload: unknown): void {
  if (!payload || typeof payload !== 'object') return;
  const stack: unknown[] = [payload];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    for (const [k, v] of Object.entries(current as Record<string, unknown>)) {
      if (FORBIDDEN_CARD_FIELDS.includes(k.toLowerCase())) {
        throw new AppError(
          'Security policy: Marketly never accepts or stores card numbers, CVVs, PINs, or expiry details.',
          400
        );
      }
      if (v && typeof v === 'object') stack.push(v);
    }
  }
}
