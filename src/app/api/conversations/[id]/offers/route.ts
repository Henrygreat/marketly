import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const createOfferSchema = z.object({
  amountNgn: z.number().positive('Offer amount must be positive'),
  note: z.string().max(400).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = createOfferSchema.parse(body);
    const detail = await getStore().createOffer(userId, params.id, parsed.amountNgn, parsed.note);
    return NextResponse.json({ detail }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
