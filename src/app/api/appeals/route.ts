import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const submitAppealSchema = z.object({
  emailOrPhone: z.string().optional(),
  password: z.string().optional(),
  listingId: z.string().nullable().optional(),
  reason: z.string().min(3).max(150),
  message: z.string().min(10, 'Explain your appeal clearly (at least 10 characters).').max(1500),
});

export async function GET() {
  try {
    const userId = await getCurrentUserId();
    const appeals = await getStore().listMyAppeals(userId);
    return NextResponse.json({ appeals });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = submitAppealSchema.parse(body);
    const appeal = await getStore().submitAppeal(userId, parsed);
    return NextResponse.json({ appeal }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
