import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { abroadStore } from '@/lib/server/domains/abroad';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('submit_quote'),
    productPriceNgn: z.number().positive(),
    ukTaxesNgn: z.number().nonnegative().default(0),
    agentFeeNgn: z.number().nonnegative().default(0),
    inspectionFeeNgn: z.number().nonnegative().default(0),
    internationalShippingNgn: z.number().nonnegative().default(0),
    insuranceNgn: z.number().nonnegative().default(0),
    estimatedCustomsNgn: z.number().nonnegative().default(0),
    localDeliveryNgn: z.number().nonnegative().default(0),
    customsPayer: z.enum(['BUYER_PAYS_ADJUSTMENT', 'AGENT_ABSORBS_VARIANCE']).default('BUYER_PAYS_ADJUSTMENT'),
    deliveryEstimate: z.string().trim().min(2).max(120),
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal('accept_quote'),
    quoteId: z.string().min(1),
  }),
  z.object({
    action: z.literal('purchase_evidence'),
    receiptNumber: z.string().trim().min(2).max(100),
    amountPaidGbp: z.number().positive(),
    purchaseDate: z.string().min(4),
    merchantReceiptUrl: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(400).optional(),
  }),
  z.object({
    action: z.literal('inspection_report'),
    imeiOrSerial: z.string().trim().min(2).max(100),
    networkLockStatus: z.string().trim().min(2).max(80),
    batteryHealthPct: z.number().int().min(0).max(100).nullable().optional(),
    activationLockStatus: z.string().trim().min(2).max(80),
    packageCondition: z.string().trim().min(2).max(120),
    warrantyInfo: z.string().trim().max(200).optional(),
    passed: z.boolean().default(true),
    notes: z.string().trim().max(400).optional(),
  }),
]);

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const detail = await abroadStore.getRequestDetail(params.id);
    if (!detail) return NextResponse.json({ error: 'Abroad request not found.' }, { status: 404 });
    return NextResponse.json(detail);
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
    const parsed = actionSchema.parse(body);

    if (parsed.action === 'submit_quote') {
      const quote = await abroadStore.submitQuote(userId, params.id, parsed);
      const detail = await abroadStore.getRequestDetail(params.id);
      return NextResponse.json({ quote, ...detail }, { status: 201 });
    }
    if (parsed.action === 'accept_quote') {
      const detail = await abroadStore.acceptQuote(userId, params.id, parsed.quoteId);
      return NextResponse.json(detail);
    }
    if (parsed.action === 'purchase_evidence') {
      const detail = await abroadStore.recordEvidenceOrInspection(userId, params.id, {
        kind: 'purchase_evidence',
        ...parsed,
      });
      return NextResponse.json(detail, { status: 201 });
    }
    const detail = await abroadStore.recordEvidenceOrInspection(userId, params.id, {
      kind: 'inspection_report',
      ...parsed,
    });
    return NextResponse.json(detail, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
