import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const startConversationSchema = z.union([
  z.object({
    listingId: z.string().min(1),
    initialMessage: z.string().max(2000).optional(),
    offerAmountNgn: z.number().positive().optional(),
    offerNote: z.string().max(400).optional(),
  }),
  z.object({
    recipientId: z.string().min(1),
    contextType: z.enum(['SERVICE_OFFERING', 'JOB_POST', 'SHIPMENT', 'ABROAD_REQUEST']),
    contextId: z.string().min(1),
    contextTitle: z.string().min(1).max(160),
    initialMessage: z.string().max(2000).optional(),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const conversations = await getStore().listUserConversations(userId);
    return NextResponse.json({ conversations });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = startConversationSchema.parse(body);
    const store = getStore();
    const detail =
      'listingId' in parsed
        ? await store.startOrGetConversation(userId, parsed)
        : await store.startContextConversation(userId, parsed);
    return NextResponse.json({ conversation: detail }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
