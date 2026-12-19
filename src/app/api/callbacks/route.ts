import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const updateCallbackSchema = z.object({
  callbackId: z.string().min(1),
  status: z.enum(['called', 'dismissed']),
});

export async function GET() {
  try {
    const userId = await getCurrentUserId();
    const callbacks = await getStore().listSellerCallbackRequests(userId);
    return NextResponse.json({ callbacks });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = updateCallbackSchema.parse(body);
    const callback = await getStore().updateCallbackRequestStatus(
      userId,
      parsed.callbackId,
      parsed.status
    );
    return NextResponse.json({ callback });
  } catch (err) {
    return handleApiError(err);
  }
}
