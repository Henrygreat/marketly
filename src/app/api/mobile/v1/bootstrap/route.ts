import { NextRequest, NextResponse } from 'next/server';
import { CATEGORIES } from '@/lib/categories';
import { isAbroadEnabled, isProtectedPaymentsEnabled } from '@/lib/feature-flags';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';
import { getStore, isPostgresEnabled } from '@/lib/server/repository';

export const dynamic = 'force-dynamic';

const API_VERSION = '1';
const MIN_SUPPORTED_MOBILE_VERSION = '1.0.0';
const RECOMMENDED_MOBILE_VERSION = '1.0.0';

function parseSemverTuple(raw: string | null): [number, number, number] | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }
  return [parts[0], parts[1], parts[2]];
}

function isVersionBelow(current: string | null, minimum: string): boolean {
  const cur = parseSemverTuple(current);
  const min = parseSemverTuple(minimum);
  if (!cur || !min) return false;
  for (let i = 0; i < 3; i++) {
    if (cur[i] < min[i]) return true;
    if (cur[i] > min[i]) return false;
  }
  return false;
}

/**
 * Mobile v1 bootstrap endpoint providing API compatibility metadata,
 * authenticated session state (via Bearer or cookie), categories, and locations.
 */
export async function GET(req: NextRequest) {
  try {
    assertProductionSecurityConfig();
    const store = getStore();
    const userId = await getCurrentUserId(req);
    const user = userId ? await store.getProfile(userId) : null;
    const appVersion = req.headers.get('x-marketly-app-version');

    const [savedData, conversations] = user
      ? await Promise.all([
          store.getSavedListings(user.id),
          store.listUserConversations(user.id),
        ])
      : [[], []];

    return NextResponse.json(
      {
        apiVersion: API_VERSION,
        minSupportedMobileVersion: MIN_SUPPORTED_MOBILE_VERSION,
        recommendedMobileVersion: RECOMMENDED_MOBILE_VERSION,
        upgradeRequired: isVersionBelow(appVersion, MIN_SUPPORTED_MOBILE_VERSION),
        backend: isPostgresEnabled() ? 'postgres' : 'local-sandbox',
        user,
        counts: {
          savedListings: savedData.length,
          conversations: conversations.length,
        },
        features: {
          abroad: isAbroadEnabled(),
          protectedPayments: isProtectedPaymentsEnabled(),
        },
        categories: CATEGORIES,
        locations: NIGERIA_LOCATIONS,
      },
      {
        headers: {
          'X-Marketly-API-Version': API_VERSION,
          'X-Marketly-Min-Mobile-Version': MIN_SUPPORTED_MOBILE_VERSION,
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
