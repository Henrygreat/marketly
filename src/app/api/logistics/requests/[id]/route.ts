import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { logisticsStore } from '@/lib/server/domains/logistics';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const requestActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('submit_quote'),
    partnerId: z.string().min(1),
    baseChargeNgn: z.number().nonnegative(),
    distanceChargeNgn: z.number().nonnegative().default(0),
    weightChargeNgn: z.number().nonnegative().default(0),
    handlingFeeNgn: z.number().nonnegative().default(0),
    insuranceFeeNgn: z.number().nonnegative().default(0),
    customsEstimateNgn: z.number().nonnegative().default(0),
    dutiesMode: z.enum(['INCLUDED', 'PAYABLE_ON_ARRIVAL', 'NOT_APPLICABLE']).default('NOT_APPLICABLE'),
    expectedCollection: z.string().trim().min(2).max(120),
    estimatedDelivery: z.string().trim().min(2).max(120),
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal('accept_quote'),
    quoteId: z.string().min(1),
  }),
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const data = await logisticsStore.getRequestDetail(params.id, userId);
    if (!data) return NextResponse.json({ error: 'Delivery request not found.' }, { status: 404 });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = requestActionSchema.parse(body);

    if (parsed.action === 'submit_quote') {
      const quote = await logisticsStore.submitQuote(userId, params.id, parsed);
      const detail = await logisticsStore.getRequestDetail(params.id, userId);
      return NextResponse.json({ quote, ...detail }, { status: 201 });
    }

    const shipment = await logisticsStore.acceptQuoteAndCreateShipment(userId, parsed.quoteId);
    const detail = await logisticsStore.getRequestDetail(params.id, userId);
    return NextResponse.json({ shipment, ...detail });
  } catch (err) {
    return handleApiError(err);
  }
}
