import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const adminActionSchema = z.object({
  action: z.enum([
    'remove_listing',
    'restore_listing',
    'approve_listing',
    'suspend_account',
    'unsuspend_account',
    'resolve_report',
    'dismiss_report',
    'promote_listing',
    'unpromote_listing',
    'external_verify',
    'external_revoke',
    'review_verification',
    'resolve_appeal',
  ]),
  reportId: z.string().nullable().optional(),
  appealId: z.string().nullable().optional(),
  appealDecision: z.enum(['approved', 'rejected']).optional(),
  targetListingId: z.string().nullable().optional(),
  targetUserId: z.string().nullable().optional(),
  reason: z.string().min(3, 'Provide a moderation reason for the audit trail').max(500),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const data = await getStore().getAdminModerationState(userId);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = adminActionSchema.parse(body);
    const store = getStore();
    await store.performAdminAction(userId, parsed);
    const data = await store.getAdminModerationState(userId);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
