import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';
import type { CategorySlug, ListingCondition, ListingStatus } from '@/lib/types';

const createListingSchema = z.object({
  title: z.string().min(4, 'Title must be at least 4 characters').max(120),
  description: z.string().min(10, 'Description must be at least 10 characters').max(3000),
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
  condition: z.enum([
    'brand_new',
    'foreign_used',
    'nigerian_used',
    'refurbished',
    'not_applicable',
  ]),
  priceNgn: z.number().min(0, 'Price cannot be negative'),
  isNegotiable: z.boolean().default(true),
  state: z.string().min(2),
  city: z.string().min(2),
  area: z.string().min(2, 'Approximate area is required'),
  attributes: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
  photos: z
    .array(
      z.object({
        id: z.string(),
        url: z.string().min(1),
        caption: z.string().optional(),
        order: z.number().int().nonnegative(),
      })
    )
    .default([]),
  status: z.enum(['draft', 'active']).default('active'),
  isPromoted: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const viewerId = await getCurrentUserId();
    const { searchParams } = new URL(req.url);

    const query = searchParams.get('q') ?? '';
    const category = (searchParams.get('category') ?? '') as CategorySlug | '';
    const state = searchParams.get('state') ?? '';
    const city = searchParams.get('city') ?? '';
    const condition = (searchParams.get('condition') ?? '') as ListingCondition | '';
    const postedWithin = (searchParams.get('postedWithin') ?? 'any') as '24h' | '7d' | '30d' | 'any';
    const minPriceRaw = searchParams.get('minPrice');
    const maxPriceRaw = searchParams.get('maxPrice');
    const sort = (searchParams.get('sort') ?? 'newest') as 'newest' | 'price_asc' | 'price_desc';
    const sellerId = searchParams.get('sellerId') ?? undefined;
    const mine = searchParams.get('mine') === '1';

    const attributes: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      if (key.startsWith('attr_') && value.trim()) {
        attributes[key.slice(5)] = value.trim();
      }
    });

    let includeStatuses: ListingStatus[] = ['active'];
    if (mine && viewerId) {
      includeStatuses = ['draft', 'active', 'reserved', 'sold', 'removed'];
    }

    const listings = await getStore().searchListings({
      query,
      category,
      state,
      city,
      condition,
      postedWithin,
      minPrice: minPriceRaw ? Number(minPriceRaw) : null,
      maxPrice: maxPriceRaw ? Number(maxPriceRaw) : null,
      attributes,
      sort,
      sellerId: mine && viewerId ? viewerId : sellerId,
      includeStatuses,
      viewerId,
    });

    return NextResponse.json({ listings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = createListingSchema.parse(body);
    const listing = await getStore().createListing(userId, parsed);
    return NextResponse.json({ listing }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
