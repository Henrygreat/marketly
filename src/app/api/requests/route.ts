import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const createRequestSchema = z.object({
  title: z.string().min(5).max(120),
  category: z.enum([
    'phones',
    'electronics',
    'vehicles',
    'property',
    'furniture',
    'fashion',
    'services',
    'other',
  ]),
  maxBudgetNgn: z.number().positive(),
  state: z.string().min(2),
  city: z.string().min(2),
  description: z.string().min(10).max(1500),
});

const patchSchema = z.union([
  z.object({
    action: z.literal('update_status'),
    requestId: z.string().min(1),
    status: z.enum(['open', 'fulfilled', 'closed']),
  }),
  z.object({
    requestId: z.string().min(1),
    listingId: z.string().min(1),
    message: z.string().min(3).max(800),
  }),
]);

export async function GET() {
  try {
    const requests = await getStore().listBuyerRequests();
    return NextResponse.json({ requests });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = createRequestSchema.parse(body);
    const request = await getStore().createBuyerRequest(userId, parsed);
    return NextResponse.json({ request }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = patchSchema.parse(body);
    const store = getStore();

    if ('action' in parsed) {
      const request = await store.updateBuyerRequestStatus(
        userId,
        parsed.requestId,
        parsed.status
      );
      return NextResponse.json({ request });
    }

    const response = await store.respondToBuyerRequest(
      userId,
      parsed.requestId,
      parsed.listingId,
      parsed.message
    );
    return NextResponse.json({ response }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
