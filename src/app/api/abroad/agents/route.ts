import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ABROAD_ORIGIN_COUNTRIES } from '@/lib/abroad';
import { getCurrentUserId } from '@/lib/server/auth';
import { abroadStore } from '@/lib/server/domains/abroad';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('apply'),
    companyOrAgentName: z.string().trim().min(3).max(120),
    baseCountry: z.enum(ABROAD_ORIGIN_COUNTRIES).default('United Kingdom'),
    baseCity: z.string().trim().min(2).max(80),
    ukCompanyOrIdRef: z.string().trim().min(3).max(80),
    bankAccountNumber: z.string().trim().min(6).max(30),
    specialityCategories: z.array(z.string().min(1)).min(1),
    feeStructure: z.string().trim().min(3).max(200),
  }),
  z.object({
    action: z.literal('verify'),
    agentId: z.string().min(1),
    decision: z.enum(['APPROVED', 'REJECTED']),
    reason: z.string().trim().min(3).max(400),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scopeParam = searchParams.get('scope') || 'public';
    const scope = scopeParam === 'mine' ? 'mine' : scopeParam === 'admin' ? 'admin' : 'public';
    const viewerId = scope === 'public' ? null : await getCurrentUserId(req);
    const agents = await abroadStore.listAgents(scope, viewerId);
    return NextResponse.json({ agents });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = actionSchema.parse(body);
    if (parsed.action === 'apply') {
      const agent = await abroadStore.applyAsAgent(userId, parsed);
      return NextResponse.json({ agent }, { status: 201 });
    }
    const agent = await abroadStore.verifyAgent(userId, parsed.agentId, parsed.decision, parsed.reason);
    return NextResponse.json({ agent });
  } catch (err) {
    return handleApiError(err);
  }
}
