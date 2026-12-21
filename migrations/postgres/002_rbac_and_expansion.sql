-- Phase 1: Expanded RBAC, Separate OTP vs Badge Verification & User Directory Indexes
-- Additive & Idempotent

alter table public.profiles add column if not exists business_verified boolean not null default false;
alter table public.profiles add column if not exists verified_seller boolean not null default false;
alter table public.profiles add column if not exists verified_provider boolean not null default false;
alter table public.profiles add column if not exists verified_logistics_partner boolean not null default false;
alter table public.profiles add column if not exists verified_overseas_agent boolean not null default false;

-- Backfill existing externally verified partners to verified_seller without modifying OTP flags
update public.profiles
set verified_seller = true
where external_verified = true
  and verified_seller = false;

create table if not exists public.verification_decisions (
  id text primary key,
  target_user_id text not null references public.profiles(id) on delete cascade,
  actor_id text references public.profiles(id) on delete set null,
  verification_type text not null check (
    verification_type in (
      'id_verified',
      'business_verified',
      'verified_seller',
      'verified_provider',
      'verified_logistics_partner',
      'verified_overseas_agent'
    )
  ),
  action text not null check (action in ('grant', 'revoke', 'review')),
  reason text not null,
  reference_id text,
  created_at timestamptz not null default now()
);

create index if not exists verification_decisions_target_idx
  on public.verification_decisions (target_user_id, created_at desc);

create index if not exists profiles_created_at_desc_idx
  on public.profiles (created_at desc);

alter table public.moderation_audit_logs drop constraint if exists moderation_audit_logs_action_check;
alter table public.moderation_audit_logs add constraint moderation_audit_logs_action_check check (action in (
  'remove_listing', 'restore_listing', 'approve_listing', 'suspend_account', 'unsuspend_account',
  'resolve_report', 'dismiss_report', 'promote_listing', 'unpromote_listing',
  'external_verify', 'external_revoke', 'verification_reviewed',
  'verification_badge_granted', 'verification_badge_revoked',
  'job_moderated', 'logistics_partner_verified', 'dispute_resolved', 'payment_reconciled', 'abroad_moderated',
  'campaign_managed', 'placement_updated', 'boost_reviewed', 'boost_package_updated',
  'resolve_appeal', 'role_changed', 'settings_updated', 'security_admin_recovery'
));
