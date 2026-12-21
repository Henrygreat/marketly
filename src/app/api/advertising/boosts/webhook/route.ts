import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyStripeWebhookSignature } from '@/lib/payments/stripe';
import { AppError } from '@/lib/server/errors';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const webhookSchema = z.object({
  idempotencyKey: z.string().min(6).max(160),
  boostId: z.string().min(1),
  orderRef: z.string().min(1),
  amountNgn: z.number().nonnegative(),
  currency: z.string().min(3).max(6).default('NGN'),
  provider: z.enum(['stripe', 'sandbox_mock', 'paystack']).default('sandbox_mock'),
});

const stripeEventSchema = z.object({
  id: z.string().min(3),
  type: z.string().min(3),
  data: z.object({
    object: z.object({
      id: z.string().min(3),
      payment_status: z.string().nullable().optional(),
      amount_total: z.number().nullable().optional(),
      currency: z.string().nullable().optional(),
      client_reference_id: z.string().nullable().optional(),
      metadata: z.record(z.string()).optional(),
    }),
  }),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const stripeSig = req.headers.get('stripe-signature');

    if (stripeSig !== null) {
      if (!verifyStripeWebhookSignature(rawBody, stripeSig)) {
        throw new AppError('Invalid Stripe webhook signature.', 401);
      }

      const event = stripeEventSchema.parse(JSON.parse(rawBody));
      if (event.type !== 'checkout.session.completed') {
        return NextResponse.json({ received: true, ignored: true, eventType: event.type });
      }

      const session = event.data.object;
      if (session.payment_status !== 'paid') {
        return NextResponse.json({ received: true, ignored: true, paymentStatus: session.payment_status ?? null });
      }

      const boostId = session.metadata?.boostId?.trim();
      const orderRef = session.metadata?.orderRef?.trim() || session.client_reference_id?.trim() || '';
      if (!boostId || !orderRef) {
        throw new AppError('Stripe session missing Marketly boostId or orderRef metadata.', 400);
      }

      const result = await advertisingStore.verifyBoostPayment({
        boostId,
        orderRef,
        amountNgn: Math.round((session.amount_total ?? 0) / 100),
        currency: (session.currency || 'NGN').toUpperCase(),
        idempotencyKey: `stripe_evt_${event.id}`,
        provider: 'stripe',
        rawSignedBody: rawBody,
        signatureHeader: stripeSig,
      });

      return NextResponse.json(result);
    }

    const signatureHeader =
      req.headers.get('x-marketly-payment-signature') ||
      req.headers.get('x-paystack-signature');
    const parsed = webhookSchema.parse(JSON.parse(rawBody));

    const result = await advertisingStore.verifyBoostPayment({
      boostId: parsed.boostId,
      orderRef: parsed.orderRef,
      amountNgn: parsed.amountNgn,
      currency: parsed.currency,
      idempotencyKey: parsed.idempotencyKey,
      provider: parsed.provider,
      rawSignedBody: rawBody,
      signatureHeader,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
