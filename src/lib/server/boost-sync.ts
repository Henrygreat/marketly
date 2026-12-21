import type { Pool } from 'pg';
import type { BoostRequest, BoostTargetType } from '@/lib/advertising';
import type { LocalDatabase } from '@/lib/server/seed-data';

type LocalDbWithBoosts = LocalDatabase & { boostRequests?: BoostRequest[] };

/**
 * Synchronizes boost clocks and listing sponsorship flags when a target post
 * pauses for review, resumes active delivery, or reaches a terminal state (sold/fulfilled/removed/suspended).
 */
export function syncLocalBoostsOnTargetChange(
  db: LocalDatabase,
  targetType: BoostTargetType,
  targetId: string,
  mode: 'PAUSE_REVIEW' | 'RESUME_ACTIVE' | 'STOP_TERMINAL',
  reason = ''
): void {
  const ext = db as LocalDbWithBoosts;
  if (!Array.isArray(ext.boostRequests) || ext.boostRequests.length === 0) return;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  for (const boost of ext.boostRequests) {
    if (boost.targetType !== targetType || boost.targetId !== targetId) continue;

    if (mode === 'PAUSE_REVIEW' && (boost.status === 'ACTIVE' || boost.status === 'SCHEDULED')) {
      const endMs = boost.endsAt ? Date.parse(boost.endsAt) : nowMs;
      const cEndMs = boost.carouselEndsAt ? Date.parse(boost.carouselEndsAt) : null;
      boost.remainingSeconds = Math.max(60, Math.ceil((endMs - nowMs) / 1000));
      boost.carouselRemainingSeconds =
        cEndMs && cEndMs > nowMs ? Math.max(60, Math.ceil((cEndMs - nowMs) / 1000)) : 0;
      boost.status = 'PAUSED';
      boost.pausedReason = reason || 'Paused while post edit undergoes review.';
      boost.updatedAt = nowIso;
      if (targetType === 'LISTING') {
        const l = db.listings.find((x) => x.id === targetId);
        if (l) l.isPromoted = false;
      }
    } else if (mode === 'RESUME_ACTIVE' && boost.status === 'PAUSED') {
      const remSec = boost.remainingSeconds ?? boost.agreedDurationDays * 86_400;
      const cRemSec = boost.carouselRemainingSeconds ?? 0;
      boost.endsAt = new Date(nowMs + remSec * 1000).toISOString();
      boost.carouselEndsAt = cRemSec > 0 ? new Date(nowMs + cRemSec * 1000).toISOString() : null;
      boost.remainingSeconds = null;
      boost.carouselRemainingSeconds = null;
      boost.pausedReason = '';
      boost.status = 'ACTIVE';
      boost.updatedAt = nowIso;
      if (targetType === 'LISTING') {
        const l = db.listings.find((x) => x.id === targetId);
        if (l && l.status === 'active') {
          l.isPromoted = true;
          l.promotedUntil = boost.endsAt;
        }
      }
    } else if (
      mode === 'STOP_TERMINAL' &&
      [
        'PENDING_REVIEW',
        'CHANGES_REQUESTED',
        'APPROVED_AWAITING_PAYMENT',
        'PAYMENT_PENDING',
        'SCHEDULED',
        'ACTIVE',
        'PAUSED',
      ].includes(boost.status)
    ) {
      boost.status = 'ENDED';
      boost.pausedReason = reason || 'Stopped because post is no longer open/active.';
      boost.updatedAt = nowIso;
      if (targetType === 'LISTING') {
        const l = db.listings.find((x) => x.id === targetId);
        if (l) {
          l.isPromoted = false;
          l.promotedUntil = null;
        }
      }
    }
  }
}

export async function syncPostgresBoostsOnTargetChange(
  pool: Pool,
  targetType: BoostTargetType,
  targetId: string,
  mode: 'PAUSE_REVIEW' | 'RESUME_ACTIVE' | 'STOP_TERMINAL',
  reason = ''
): Promise<void> {
  const res = await pool.query(
    'select * from public.boost_requests where target_type = $1::text and target_id = $2::text',
    [targetType, targetId]
  );
  if (!res.rowCount) return;

  const nowMs = Date.now();
  for (const r of res.rows) {
    if (mode === 'PAUSE_REVIEW' && (r.status === 'ACTIVE' || r.status === 'SCHEDULED')) {
      const endMs = r.ends_at ? new Date(r.ends_at).getTime() : nowMs;
      const cEndMs = r.carousel_ends_at ? new Date(r.carousel_ends_at).getTime() : null;
      const remSec = Math.max(60, Math.ceil((endMs - nowMs) / 1000));
      const cRemSec = cEndMs && cEndMs > nowMs ? Math.max(60, Math.ceil((cEndMs - nowMs) / 1000)) : 0;
      await pool.query(
        `update public.boost_requests
         set status = 'PAUSED', remaining_seconds = $2, carousel_remaining_seconds = $3,
             paused_reason = $4, updated_at = now()
         where id = $1::text`,
        [r.id, remSec, cRemSec, reason || 'Paused while post edit undergoes review.']
      );
      if (targetType === 'LISTING') {
        await pool.query('update public.listings set is_promoted = false where id = $1::text', [targetId]);
      }
    } else if (mode === 'RESUME_ACTIVE' && r.status === 'PAUSED') {
      const remSec =
        r.remaining_seconds != null
          ? Number(r.remaining_seconds)
          : Number(r.agreed_duration_days) * 86_400;
      const cRemSec = r.carousel_remaining_seconds != null ? Number(r.carousel_remaining_seconds) : 0;
      const endsIso = new Date(nowMs + remSec * 1000).toISOString();
      const cEndsIso = cRemSec > 0 ? new Date(nowMs + cRemSec * 1000).toISOString() : null;
      await pool.query(
        `update public.boost_requests
         set status = 'ACTIVE', ends_at = $2::timestamptz, carousel_ends_at = $3::timestamptz,
             remaining_seconds = null, carousel_remaining_seconds = null, paused_reason = '', updated_at = now()
         where id = $1::text`,
        [r.id, endsIso, cEndsIso]
      );
      if (targetType === 'LISTING') {
        await pool.query(
          "update public.listings set is_promoted = true, promoted_until = $2::timestamptz where id = $1::text and status = 'active'",
          [targetId, endsIso]
        );
      }
    } else if (
      mode === 'STOP_TERMINAL' &&
      [
        'PENDING_REVIEW',
        'CHANGES_REQUESTED',
        'APPROVED_AWAITING_PAYMENT',
        'PAYMENT_PENDING',
        'SCHEDULED',
        'ACTIVE',
        'PAUSED',
      ].includes(r.status)
    ) {
      await pool.query(
        `update public.boost_requests set status = 'ENDED', paused_reason = $2, updated_at = now() where id = $1::text`,
        [r.id, reason || 'Stopped because post is no longer open/active.']
      );
      if (targetType === 'LISTING') {
        await pool.query(
          'update public.listings set is_promoted = false, promoted_until = null where id = $1::text',
          [targetId]
        );
      }
    }
  }
}
