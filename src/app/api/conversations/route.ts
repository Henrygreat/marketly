import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const startConversationSchema = z.object({
  listingId: z.string().min(1),
  initialMessage: z.string().max(2000).optional(),
  offerAmountNgn: z.number().positive().optional(),
  offerNote: z.string().max(400).optional(),
});

export async function GET() {
  try {
    const userId = await getCurrentUserId();
    const conversations = await getStore().listUserConversations(userId);
    return NextResponse.json({ conversations });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = startConversationSchema.parse(body);
    const detail = await getStore().startOrGetConversation(userId, parsed);
    return NextResponse.json({ conversation: detail }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
