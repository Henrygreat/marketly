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

const saveJobSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(3, 'Enter a job title').max(160),
  description: z.string().trim().max(4000).default(''),
  category: z.enum(categorySlugs),
  requiredSkills: z.array(z.string().trim()).max(20).default([]),
  budgetType: z.enum(['fixed', 'range', 'quote']).default('range'),
  budgetMinNgn: z.number().nonnegative().nullable().default(null),
  budgetMaxNgn: z.number().nonnegative().nullable().default(null),
  state: z.string().min(2),
  city: z.string().min(2),
  area: z.string().trim().max(120).default(''),
  workMode: z.enum(['on_site', 'remote', 'both']).default('on_site'),
  desiredStartDate: z.string().nullable().optional(),
  quoteDeadline: z.string().nullable().optional(),
  urgency: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  attachments: z.array(z.string()).max(8).optional(),
  publish: z.boolean().default(false),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    if (searchParams.get('mine') === '1') {
      const userId = await getCurrentUserId(req);
      const data = await jobsServicesStore.listMyJobsAndQuotes(userId);
      return NextResponse.json(data);
    }
    const jobs = await jobsServicesStore.listOpenJobs({
      q: searchParams.get('q') ?? undefined,
      category: searchParams.get('category') ?? undefined,
      state: searchParams.get('state') ?? undefined,
      workMode: searchParams.get('workMode') ?? undefined,
      urgency: searchParams.get('urgency') ?? undefined,
    });
    return NextResponse.json({ jobs });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = saveJobSchema.parse(body);
    assertSafeMarketplaceContent(`${parsed.title} ${parsed.description}`);
    if (parsed.publish && parsed.description.trim().length < 20) {
      return NextResponse.json(
        { error: 'Please describe the job scope (at least 20 characters) before publishing.' },
        { status: 400 }
      );
    }
    const job = await jobsServicesStore.saveOrPublishJob(userId, parsed);
    return NextResponse.json({ job }, { status: parsed.id ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
