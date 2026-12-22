import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const respondOfferSchema = z.object({
  action: z.enum(['accept', 'decline', 'counter', 'withdraw']),
  counterAmountNgn: z.number().positive().optional(),
  note: z.string().max(400).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = respondOfferSchema.parse(body);
    const detail = await getStore().respondToOffer(
      userId,
      params.id,
      parsed.action,
      parsed.counterAmountNgn,
      parsed.note
    );
    return NextResponse.json({ detail });
  } catch (err) {
    return handleApiError(err);
  }
}
