import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const submitSchema = z.object({
  targetType: z.enum(['LISTING', 'BUYER_REQUEST', 'ABROAD_REQUEST']),
  targetId: z.string().min(1),
  packageId: z.string().min(1),
  preferredStartAt: z.string().nullable().optional(),
});

const patchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('review'),
    boostId: z.string().min(1),
    decision: z.enum(['APPROVE', 'REQUEST_CHANGES', 'REJECT']),
    reason: z.string().trim().min(3).max(400),
  }),
  z.object({
    action: z.literal('resubmit'),
    boostId: z.string().min(1),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const scope = new URL(req.url).searchParams.get('scope');
    if (scope === 'admin') {
      const data = await advertisingStore.getAdminDashboard(userId);
      return NextResponse.json(data);
    }
    const data = await advertisingStore.listOwnerBoosts(userId);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = submitSchema.parse(body);
    const boost = await advertisingStore.submitBoostRequest(userId, parsed);
    return NextResponse.json({ boost }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = patchSchema.parse(body);
    if (parsed.action === 'resubmit') {
      const boost = await advertisingStore.resubmitAfterChanges(userId, parsed.boostId);
      return NextResponse.json({ boost });
    }
    const boost = await advertisingStore.reviewBoostRequest(userId, parsed.boostId, {
      decision: parsed.decision,
      reason: parsed.reason,
    });
    return NextResponse.json({ boost });
  } catch (err) {
    return handleApiError(err);
  }
}
