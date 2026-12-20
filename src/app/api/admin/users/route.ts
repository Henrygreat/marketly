import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const { searchParams } = new URL(req.url);
    const result = await getStore().queryAdminUsers(userId, {
      q: searchParams.get('q') ?? undefined,
      role: searchParams.get('role') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      page: Number(searchParams.get('page') ?? 1) || 1,
      pageSize: Number(searchParams.get('pageSize') ?? 20) || 20,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
