import { NextRequest, NextResponse } from 'next/server';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

export async function GET(
  _req: NextRequest,
  { params }: { params: { slug: string } }
) {
  try {
    const data = await jobsServicesStore.getProviderBySlugOrId(params.slug);
    if (!data) return NextResponse.json({ error: 'Provider profile not found.' }, { status: 404 });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
