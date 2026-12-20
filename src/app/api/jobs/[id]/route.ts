import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { JOB_STATUSES } from '@/lib/jobs-services';
import { getCurrentUserId } from '@/lib/server/auth';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

const quoteOrStatusSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('submit_quote'),
    priceNgn: z.number().positive(),
    message: z.string().trim().min(10).max(2000),
    estimatedDuration: z.string().trim().min(2).max(120),
    proposedStartDate: z.string().nullable().optional(),
    milestones: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(100),
          amountNgn: z.number().positive(),
          dueWhen: z.string().optional(),
        })
      )
      .max(6)
      .optional(),
    expiresAt: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal('transition_status'),
    nextStatus: z.enum(JOB_STATUSES),
    note: z.string().trim().max(500).optional(),
  }),
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const viewerId = await getCurrentUserId(req);
    const data = await jobsServicesStore.getJobDetail(params.id, viewerId);
    if (!data) return NextResponse.json({ error: 'Job post not found.' }, { status: 404 });
    return NextResponse.json(data);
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
    const parsed = quoteOrStatusSchema.parse(body);

    if (parsed.action === 'submit_quote') {
      const quote = await jobsServicesStore.submitOrReviseQuote(userId, params.id, parsed);
      const detail = await jobsServicesStore.getJobDetail(params.id, userId);
      return NextResponse.json({ quote, ...detail }, { status: 201 });
    }

    const job = await jobsServicesStore.transitionJobStatus(
      userId,
      params.id,
      parsed.nextStatus,
      parsed.note
    );
    const detail = await jobsServicesStore.getJobDetail(params.id, userId);
    return NextResponse.json({ job, ...detail });
  } catch (err) {
    return handleApiError(err);
  }
}
