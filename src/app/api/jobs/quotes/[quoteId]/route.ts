import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

const quoteActionSchema = z.object({
  action: z.enum(['accept', 'shortlist', 'request_revision', 'decline', 'withdraw']),
  note: z.string().trim().max(400).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { quoteId: string } }
) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = quoteActionSchema.parse(body);
    const result = await jobsServicesStore.actOnQuote(
      userId,
      params.quoteId,
      parsed.action,
      parsed.note
    );
    const detail = await jobsServicesStore.getJobDetail(result.jobId, userId);
    return NextResponse.json({ result, ...detail });
  } catch (err) {
    return handleApiError(err);
  }
}
