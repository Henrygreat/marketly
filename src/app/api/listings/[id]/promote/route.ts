import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const promoteSchema = z.object({
  isPromoted: z.boolean(),
  durationDays: z.number().int().min(1).max(90).optional(),
  reason: z.string().max(300).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = promoteSchema.parse(body);
    const listing = await getStore().setListingPromotion(userId, params.id, parsed);
    return NextResponse.json({ listing });
  } catch (err) {
    return handleApiError(err);
  }
}
