import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { paymentsStore } from '@/lib/server/domains/payments';
import { handleApiError } from '@/lib/server/http';

const webhookEventSchema = z.object({
  eventId: z.string().min(3),
  orderId: z.string().min(1),
  eventType: z.enum(['PAYMENT_FUNDED', 'PAYMENT_FAILED', 'CHARGEBACK_OPENED']),
  amountNgn: z.number().nonnegative(),
  reason: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signatureHeader = req.headers.get('x-marketly-payment-signature');
    const event = webhookEventSchema.parse(JSON.parse(rawBody));
    const result = await paymentsStore.processWebhook({
      rawBody,
      signatureHeader,
      event,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
