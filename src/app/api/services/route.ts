import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SERVICE_CATEGORIES } from '@/lib/jobs-services';
import { assertSafeMarketplaceContent } from '@/lib/safety';
import { getCurrentUserId } from '@/lib/server/auth';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const categorySlugs = SERVICE_CATEGORIES.map((c) => c.slug) as [
  (typeof SERVICE_CATEGORIES)[number]['slug'],
  ...(typeof SERVICE_CATEGORIES)[number]['slug'][],
];

const upsertServiceSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(5).max(140),
  description: z.string().trim().min(20).max(3000),
  category: z.enum(categorySlugs),
  pricingType: z.enum(['fixed', 'starting_from', 'hourly', 'daily', 'request_quote']),
  priceNgn: z.number().nonnegative().nullable(),
  workMode: z.enum(['on_site', 'remote', 'both']),
  state: z.string().min(2),
  city: z.string().min(2),
  locationsCovered: z.array(z.string()).optional(),
  isEmergency: z.boolean().optional(),
  photos: z.array(z.string()).optional(),
  status: z.enum(['draft', 'active', 'paused']).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    if (searchParams.get('mine') === '1') {
      const userId = await getCurrentUserId(req);
      const services = await jobsServicesStore.listMyServices(userId);
      return NextResponse.json({ services });
    }
    const services = await jobsServicesStore.searchServices({
      q: searchParams.get('q') ?? undefined,
      category: searchParams.get('category') ?? undefined,
      state: searchParams.get('state') ?? undefined,
      workMode: searchParams.get('workMode') ?? undefined,
      pricingType: searchParams.get('pricingType') ?? undefined,
      emergencyOnly: searchParams.get('emergencyOnly') === '1',
    });
    return NextResponse.json({ services });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = upsertServiceSchema.parse(body);
    assertSafeMarketplaceContent(`${parsed.title} ${parsed.description}`);
    const service = await jobsServicesStore.upsertServiceOffering(userId, parsed);
    return NextResponse.json({ service }, { status: parsed.id ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
