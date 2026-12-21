import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('initiate'),
  }),
  z.object({
    action: z.literal('verify_stripe_session'),
    sessionId: z.string().min(5).max(200),
  }),
  z.object({
    action: z.literal('verify'),
    orderRef: z.string().min(1),
    amountNgn: z.number().nonnegative(),
    currency: z.string().min(3).max(6).default('NGN'),
    idempotencyKey: z.string().min(6).max(160),
    provider: z.string().optional(),
    signature: z.string().optional(),
    rawSignedBody: z.string().optional(),
  }),
]);

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = actionSchema.parse(body);

    if (parsed.action === 'initiate') {
      const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
      const appUrl =
        configuredUrl && /^https?:\/\//i.test(configuredUrl)
          ? configuredUrl.replace(/\/+$/, '')
          : req.nextUrl.origin;
      const session = await advertisingStore.initiateBoostPayment(userId, params.id, appUrl);
      return NextResponse.json(session);
    }

    if (parsed.action === 'verify_stripe_session') {
      const result = await advertisingStore.verifyStripeBoostSession(userId, params.id, parsed.sessionId);
      return NextResponse.json(result);
    }

    const result = await advertisingStore.verifyBoostPayment({
      boostId: params.id,
      orderRef: parsed.orderRef,
      amountNgn: parsed.amountNgn,
      currency: parsed.currency,
      idempotencyKey: parsed.idempotencyKey,
      provider: parsed.provider,
      rawSignedBody:
        parsed.rawSignedBody ??
        (parsed.signature
          ? JSON.stringify({
              boostId: params.id,
              orderRef: parsed.orderRef,
              amountNgn: parsed.amountNgn,
              currency: parsed.currency,
            })
          : undefined),
      signatureHeader: parsed.signature ?? null,
      actorUserId: userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
