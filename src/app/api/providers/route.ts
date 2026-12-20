import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SERVICE_CATEGORIES } from '@/lib/jobs-services';
import { getCurrentUserId } from '@/lib/server/auth';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const categorySlugs = SERVICE_CATEGORIES.map((c) => c.slug) as [
  (typeof SERVICE_CATEGORIES)[number]['slug'],
  ...(typeof SERVICE_CATEGORIES)[number]['slug'][],
];

const upsertProviderSchema = z.object({
  slug: z.string().trim().max(64).optional(),
  headline: z.string().trim().min(5, 'Headline must be at least 5 characters').max(140),
  description: z.string().trim().min(20, 'Description must be at least 20 characters').max(3000),
  skills: z.array(z.string().trim().min(1)).max(20),
  categories: z.array(z.enum(categorySlugs)).min(1, 'Select at least one service category'),
  yearsExperience: z.number().int().min(0).max(60),
  locationsCovered: z.array(z.string().trim().min(1)).max(20),
  workMode: z.enum(['on_site', 'remote', 'both']),
  availability: z.string().trim().min(2).max(120),
  startingPriceNgn: z.number().nonnegative().nullable(),
  emergencyAvailable: z.boolean(),
  portfolio: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().trim().min(2).max(120),
        description: z.string().trim().max(400),
        imageUrl: z.string().nullable().optional(),
      })
    )
    .optional(),
  qualifications: z.array(z.string().trim().min(1)).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const provider = await jobsServicesStore.getMyProviderProfile(userId);
    return NextResponse.json({ provider });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = upsertProviderSchema.parse(body);
    const provider = await jobsServicesStore.upsertProviderProfile(userId, parsed);
    return NextResponse.json({ provider });
  } catch (err) {
    return handleApiError(err);
  }
}
