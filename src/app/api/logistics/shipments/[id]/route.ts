import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SHIPMENT_STATUSES } from '@/lib/logistics';
import { getCurrentUserId } from '@/lib/server/auth';
import { logisticsStore } from '@/lib/server/domains/logistics';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const shipmentActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('advance_status'),
    nextStatus: z.enum(SHIPMENT_STATUSES),
    otpCode: z.string().optional(),
    custodyLocation: z.string().trim().min(2).max(160),
    conditionNote: z.string().trim().max(300).optional(),
    note: z.string().trim().max(400).optional(),
    photos: z.array(z.string()).max(6).optional(),
    podNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal('raise_dispute'),
    reason: z.string().trim().min(4).max(200),
    claimAmountNgn: z.number().nonnegative().default(0),
    details: z.string().trim().min(10).max(1000),
  }),
  z.object({
    action: z.literal('resolve_dispute'),
    disputeId: z.string().min(1),
    decision: z.enum(['RESOLVED', 'REJECTED']),
    resolutionNote: z.string().trim().min(3).max(500),
  }),
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    if (params.id === 'mine') {
      const shipments = await logisticsStore.listMyShipments(userId);
      return NextResponse.json({ shipments });
    }
    const detail = await logisticsStore.getShipmentDetail(params.id, userId);
    if (!detail) return NextResponse.json({ error: 'Shipment not found.' }, { status: 404 });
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
    const parsed = shipmentActionSchema.parse(body);

    if (parsed.action === 'advance_status') {
      const shipment = await logisticsStore.advanceShipmentStatus(userId, params.id, parsed);
      const detail = await logisticsStore.getShipmentDetail(params.id, userId);
      return NextResponse.json({ shipment, ...detail });
    }
    if (parsed.action === 'raise_dispute') {
      const dispute = await logisticsStore.raiseDispute(userId, params.id, parsed);
      const detail = await logisticsStore.getShipmentDetail(params.id, userId);
      return NextResponse.json({ dispute, ...detail }, { status: 201 });
    }
    const dispute = await logisticsStore.resolveDispute(
      userId,
      parsed.disputeId,
      parsed.decision,
      parsed.resolutionNote
    );
    const detail = await logisticsStore.getShipmentDetail(params.id, userId);
    return NextResponse.json({ dispute, ...detail });
  } catch (err) {
    return handleApiError(err);
  }
}
