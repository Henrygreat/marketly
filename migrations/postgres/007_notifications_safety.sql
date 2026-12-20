-- Phases 6 & 7: Notification Ledger, Matching Logs & Platform Safety Fraud Flags
-- Additive & Idempotent

create table if not exists public.notifications (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  event_type text not null,
  channel text not null check (channel in ('IN_APP', 'EMAIL', 'SMS')),
  title text not null,
  body text not null,
  link_url text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications (user_id, created_at desc);

create table if not exists public.fraud_flags (
  id text primary key,
  target_type text not null check (
    target_type in ('LISTING', 'JOB_POST', 'SERVICE_OFFERING', 'CONVERSATION', 'PROFILE', 'UPLOAD', 'PAYMENT_ORDER')
  ),
  target_id text not null,
  user_id text references public.profiles(id) on delete set null,
  flag_code text not null,
  severity text not null default 'MEDIUM' check (severity in ('LOW', 'MEDIUM', 'HIGH')),
  details text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'DISMISSED', 'CONFIRMED')),
  created_at timestamptz not null default now()
);

create index if not exists idx_fraud_flags_open on public.fraud_flags (status, created_at desc);
