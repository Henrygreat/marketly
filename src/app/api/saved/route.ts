import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const createSavedSearchSchema = z.object({
  name: z.string().min(2).max(80),
  query: z.string().default(''),
  category: z
    .enum(['phones', 'electronics', 'vehicles', 'property', 'furniture', 'fashion', 'services', 'other', ''])
    .default(''),
  state: z.string().default(''),
  city: z.string().default(''),
  minPrice: z.number().nullable().default(null),
  maxPrice: z.number().nullable().default(null),
  condition: z
    .enum(['brand_new', 'foreign_used', 'nigerian_used', 'refurbished', 'not_applicable', ''])
    .default(''),
  attributes: z.record(z.string()).default({}),
  notifyInApp: z.boolean().default(true),
});

export async function GET() {
  try {
    const store = getStore();
    const userId = await getCurrentUserId();
    const savedListings = await store.getSavedListings(userId);
    const { savedSearches, alerts } = await store.getSavedSearchesAndAlerts(userId);
    return NextResponse.json({ savedListings, savedSearches, alerts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = createSavedSearchSchema.parse(body);
    const savedSearch = await getStore().createSavedSearch(userId, parsed);
    return NextResponse.json({ savedSearch }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = (await req.json()) as { alertId?: string };
    await getStore().markAlertRead(userId, body.alertId || 'all');
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const id = new URL(req.url).searchParams.get('id') || '';
    await getStore().deleteSavedSearch(userId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
