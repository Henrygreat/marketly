import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { abroadStore } from '@/lib/server/domains/abroad';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  productName: z.string().trim().min(3).max(160),
  productUrl: z.string().trim().max(500).optional(),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  specifications: z.string().trim().max(1000).optional(),
  itemCategory: z.string().trim().min(2).max(80),
  condition: z.enum(['brand_new', 'refurbished', 'used_grade_a']).default('brand_new'),
  maxBudgetNgn: z.number().positive(),
  destinationState: z.string().min(2),
  destinationCity: z.string().min(2),
  destinationArea: z.string().trim().max(120).optional(),
  deadlineDate: z.string().nullable().optional(),
  specialRequirements: z.string().trim().max(600).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const mineOnly = searchParams.get('mine') === '1';
    const viewerId = mineOnly ? await getCurrentUserId(req) : null;
    const data = await abroadStore.listRequests(viewerId, mineOnly);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = createSchema.parse(body);
    const request = await abroadStore.createRequest(userId, parsed);
    return NextResponse.json({ request }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
