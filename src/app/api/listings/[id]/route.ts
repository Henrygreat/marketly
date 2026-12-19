import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { CATEGORY_SLUGS } from '@/lib/categories';
import { getCurrentUserId } from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const updateListingSchema = z.object({
  title: z.string().min(4).max(120).optional(),
  description: z.string().min(10).max(3000).optional(),
  category: z.enum(CATEGORY_SLUGS).optional(),
  condition: z
    .enum(['brand_new', 'foreign_used', 'nigerian_used', 'refurbished', 'not_applicable'])
    .optional(),
  priceNgn: z.number().min(0).optional(),
  minOfferNgn: z.number().min(1).nullable().optional(),
  isNegotiable: z.boolean().optional(),
  state: z.string().min(2).optional(),
  city: z.string().min(2).optional(),
  area: z.string().min(2).optional(),
  attributes: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  photos: z
    .array(
      z.object({
        id: z.string(),
        url: z.string().min(1),
        caption: z.string().optional(),
        order: z.number().int().nonnegative(),
      })
    )
    .optional(),
  status: z.enum(['draft', 'active', 'reserved', 'sold']).optional(),
  renew: z.boolean().optional(),
  isPromoted: z.boolean().optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const store = getStore();
    const viewerId = await getCurrentUserId();
    const incrementView = new URL(req.url).searchParams.get('view') === '1';
    const listing = await store.getListingById(params.id, viewerId, incrementView);
    if (!listing) throw new AppError('Listing not found.', 404);
    const related = await store.getRelatedListings(listing, viewerId, 4);
    return NextResponse.json({ listing, related });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = updateListingSchema.parse(body);
    const listing = await getStore().updateListing(userId, params.id, parsed);
    return NextResponse.json({ listing });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId();
    await getStore().deleteDraftListing(userId, params.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
