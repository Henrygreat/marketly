import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const callbackSchema = z.object({
  name: z.string().min(2, 'Enter your name'),
  phone: z.string().min(8, 'Enter a valid Nigerian +234 phone number'),
  preferredTime: z.string().max(100).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = callbackSchema.parse(body);
    const callback = await getStore().createCallbackRequest(userId, {
      listingId: params.id,
      ...parsed,
    });
    return NextResponse.json({ callback }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
