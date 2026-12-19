import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const reportSchema = z.object({
  targetType: z.enum(['listing', 'account', 'conversation']),
  targetListingId: z.string().nullable().optional(),
  targetUserId: z.string().nullable().optional(),
  conversationId: z.string().nullable().optional(),
  reason: z.string().min(3).max(150),
  details: z.string().max(1500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = reportSchema.parse(body);
    const report = await getStore().submitReport(userId, parsed);
    return NextResponse.json({ report }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
