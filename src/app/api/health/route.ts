import { NextResponse } from 'next/server';
import { isPostgresEnabled } from '@/lib/server/repository';
import { postgresStore } from '@/lib/server/postgres-store';
import { isServerSupabaseEnabled } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (isPostgresEnabled()) {
    try {
      await postgresStore.ping();
      return NextResponse.json({
        ok: true,
        backend: isServerSupabaseEnabled() ? 'supabase+postgres' : 'postgres',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[Healthcheck] PostgreSQL ping failed:', err);
      return NextResponse.json(
        { ok: false, backend: 'postgres', error: 'Database unavailable' },
        { status: 503 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    backend: isServerSupabaseEnabled() ? 'supabase' : 'local-sandbox',
    timestamp: new Date().toISOString(),
  });
}
