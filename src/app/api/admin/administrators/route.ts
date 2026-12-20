import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { USER_ROLES } from '@/lib/rbac';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const changeRoleSchema = z.object({
  targetUserId: z.string().min(1, 'Target user ID is required'),
  newRole: z.enum(USER_ROLES),
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Explicit confirmation is required before changing an admin role.' }),
  }),
  reason: z.string().min(5, 'Provide a clear audit reason (minimum 5 characters).').max(500),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const data = await getStore().getAdministratorsState(userId);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = changeRoleSchema.parse(body);
    const store = getStore();
    const updatedUser = await store.changeUserRole(userId, parsed);
    const data = await store.getAdministratorsState(userId);
    return NextResponse.json({ updatedUser, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}
