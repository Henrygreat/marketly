import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ALL_DELIVERY_ORIGIN_COUNTRIES, LOGISTICS_CAPABILITIES } from '@/lib/logistics';
import { getCurrentUserId } from '@/lib/server/auth';
import { logisticsStore } from '@/lib/server/domains/logistics';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const capValues = LOGISTICS_CAPABILITIES.map((c) => c.value) as [
  (typeof LOGISTICS_CAPABILITIES)[number]['value'],
  ...(typeof LOGISTICS_CAPABILITIES)[number]['value'][],
];

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('register'),
    companyName: z.string().trim().min(3).max(120),
    cacNumber: z.string().trim().min(3).max(40),
    taxId: z.string().trim().max(40).optional(),
    registeredAddress: z.string().trim().min(5).max(300),
    representativeName: z.string().trim().min(3).max(100),
    licences: z.array(z.string()).optional(),
    insurancePolicy: z.string().trim().min(3).max(160),
    bankName: z.string().trim().min(2).max(100),
    bankAccountNumber: z.string().trim().min(6).max(20),
    vehicleTypes: z.array(z.string().min(1)).min(1),
    serviceCapabilities: z.array(z.enum(capValues)).min(1),
    customsCapable: z.boolean().default(false),
    workingHours: z.string().trim().min(3).max(120),
    maxWeightKg: z.number().positive(),
    parcelLimits: z.string().trim().max(240).optional(),
    pricingModel: z.string().trim().min(3).max(200),
    lossDamagePolicy: z.string().trim().min(5).max(500),
    routes: z
      .array(
        z.object({
          originCountry: z.enum(ALL_DELIVERY_ORIGIN_COUNTRIES).optional(),
          originState: z.string().min(2),
          originCity: z.string().optional(),
          destinationState: z.string().min(2),
          destinationCity: z.string().optional(),
          routeType: z.enum(capValues),
          estimatedHours: z.number().int().positive(),
        })
      )
      .optional(),
  }),
  z.object({
    action: z.literal('add_member'),
    partnerId: z.string().min(1),
    emailOrUserId: z.string().min(2),
    memberRole: z.enum(['MANAGER', 'DISPATCHER', 'RIDER']),
  }),
  z.object({
    action: z.literal('verify_decision'),
    partnerId: z.string().min(1),
    decision: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
    reason: z.string().trim().min(3).max(400),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scopeParam = searchParams.get('scope') || 'public';
    const scope = scopeParam === 'mine' ? 'mine' : scopeParam === 'admin' ? 'admin' : 'public';
    const viewerId = scope === 'public' ? null : await getCurrentUserId(req);
    const partners = await logisticsStore.listPartners({ viewerId, scope });
    return NextResponse.json({ partners });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = actionSchema.parse(body);
    if (parsed.action === 'register') {
      const partner = await logisticsStore.registerPartner(userId, parsed);
      return NextResponse.json({ partner }, { status: 201 });
    }
    if (parsed.action === 'add_member') {
      const member = await logisticsStore.addPartnerMember(
        userId,
        parsed.partnerId,
        parsed.emailOrUserId,
        parsed.memberRole
      );
      return NextResponse.json({ member }, { status: 201 });
    }
    const partner = await logisticsStore.verifyPartnerDecision(
      userId,
      parsed.partnerId,
      parsed.decision,
      parsed.reason
    );
    return NextResponse.json({ partner });
  } catch (err) {
    return handleApiError(err);
  }
}
