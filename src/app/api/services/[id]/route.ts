import { NextRequest, NextResponse } from 'next/server';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const data = await jobsServicesStore.getServiceById(params.id);
    if (!data) return NextResponse.json({ error: 'Service offering not found.' }, { status: 404 });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
