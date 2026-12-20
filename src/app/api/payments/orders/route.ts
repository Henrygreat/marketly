import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertNoCardDetailsStored } from '@/lib/payments/provider';
import { getCurrentUserId } from '@/lib/server/auth';
import { paymentsStore } from '@/lib/server/domains/payments';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const bucketEnum = z.enum([
  'ITEM_OR_JOB_AMOUNT',
  'AGENT_OR_PROVIDER_FEE',
  'LOGISTICS_FEE',
  'INSURANCE',
  'CUSTOMS',
  'MARKETLY_COMMISSION',
]);

const actionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create_order'),
      referenceType: z.enum(['LISTING', 'JOB_POST', 'SHIPMENT', 'ABROAD_REQUEST']),
      referenceId: z.string().min(1),
      sellerOrProviderId: z.string().min(1),
      idempotencyKey: z.string().min(6).max(120),
      allocations: z
        .array(
          z.object({
            bucket: bucketEnum,
            beneficiaryUserId: z.string().nullable().optional(),
            amountNgn: z.number().nonnegative(),
          })
        )
        .min(1),
      milestones: z
        .array(
          z.object({
            title: z.string().min(2),
            allocationBucket: bucketEnum,
            amountNgn: z.number().positive(),
          })
        )
        .optional(),
      payoutBankAccountMasked: z.string().optional(),
    })
    .passthrough(),
  z.object({
    action: z.literal('release_milestone'),
    orderId: z.string().min(1),
    milestoneId: z.string().min(1),
  }),
  z.object({
    action: z.literal('freeze_dispute'),
    orderId: z.string().min(1),
    reason: z.string().trim().min(5).max(400),
  }),
  z.object({
    action: z.literal('approve_refund'),
    orderId: z.string().min(1),
    reason: z.string().trim().min(5).max(400),
  }),
  z.object({
    action: z.literal('reconcile'),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const data = await paymentsStore.listOrders(userId);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    assertNoCardDetailsStored(body);
    const parsed = actionSchema.parse(body);

    if (parsed.action === 'create_order') {
      const detail = await paymentsStore.createOrder(userId, parsed);
      return NextResponse.json(detail, { status: 201 });
    }
    if (parsed.action === 'release_milestone') {
      const detail = await paymentsStore.releaseMilestone(userId, parsed.orderId, parsed.milestoneId);
      return NextResponse.json(detail);
    }
    if (parsed.action === 'freeze_dispute' || parsed.action === 'approve_refund') {
      const detail = await paymentsStore.freezeDisputeOrRefund(
        userId,
        parsed.orderId,
        parsed.action,
        parsed.reason
      );
      return NextResponse.json(detail);
    }
    const reconciliation = await paymentsStore.runReconciliation(userId);
    return NextResponse.json({ reconciliation });
  } catch (err) {
    return handleApiError(err);
  }
}
