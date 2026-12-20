import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const verificationBadgeSchema = z.object({
  targetUserId: z.string().min(1),
  badgeType: z.enum([
    'id_verified',
    'business_verified',
    'verified_seller',
    'verified_provider',
    'verified_logistics_partner',
    'verified_overseas_agent',
  ]),
  grant: z.boolean(),
  reason: z.string().trim().min(3, 'Reason is required for the verification audit trail.').max(400),
  referenceId: z.string().trim().max(100).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = verificationBadgeSchema.parse(body);
    const updated = await getStore().setUserVerificationBadge(userId, parsed);
    return NextResponse.json({ user: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
