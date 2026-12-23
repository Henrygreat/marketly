import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('send_message'),
    body: z.string().min(1).max(2000),
    kind: z.enum(['text', 'collection_details']).default('text'),
  }),
  z.object({
    action: z.literal('toggle_phone'),
    share: z.boolean(),
  }),
  z.object({
    action: z.literal('toggle_block'),
    targetUserId: z.string().min(1),
    block: z.boolean(),
  }),
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const detail = await getStore().getConversationDetail(userId, params.id);
    return NextResponse.json({ detail });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = actionSchema.parse(body);
    const store = getStore();

    if (parsed.action === 'send_message') {
      const detail = await store.sendMessage(userId, params.id, parsed.body, parsed.kind);
      return NextResponse.json({ detail });
    }
    if (parsed.action === 'toggle_phone') {
      const detail = await store.toggleShareSellerPhone(userId, params.id, parsed.share);
      return NextResponse.json({ detail });
    }
    await store.toggleBlockUser(userId, parsed.targetUserId, parsed.block);
    const detail = await store.getConversationDetail(userId, params.id);
    return NextResponse.json({ detail });
  } catch (err) {
    return handleApiError(err);
  }
}
