-- Phase 4: Marketly Protected Payment Architecture (Feature-Flagged Provider Abstraction)
-- No card numbers stored; immutable ledger & separate allocation buckets
-- Additive & Idempotent

create table if not exists public.payment_orders (
  id text primary key,
  reference_type text not null check (reference_type in ('LISTING', 'JOB_POST', 'SHIPMENT', 'ABROAD_REQUEST')),
  reference_id text not null,
  buyer_id text not null references public.profiles(id) on delete cascade,
  seller_or_provider_id text not null references public.profiles(id) on delete cascade,
  provider_name text not null default 'sandbox_mock',
  provider_order_ref text not null unique,
  idempotency_key text not null unique,
  currency text not null default 'NGN' check (currency = 'NGN'),
  total_amount_ngn bigint not null check (total_amount_ngn > 0),
  status text not null default 'CREATED' check (
    status in (
      'CREATED', 'AWAITING_PAYMENT', 'FUNDED', 'PARTIALLY_RELEASED',
      'RELEASE_PENDING', 'RELEASED', 'REFUND_PENDING', 'REFUNDED',
      'DISPUTED', 'CHARGEBACK', 'FAILED', 'CANCELLED'
    )
  ),
  kyc_verified boolean not null default false,
  payout_bank_verified boolean not null default false,
  auto_release_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_orders_parties
  on public.payment_orders (buyer_id, seller_or_provider_id, created_at desc);

create table if not exists public.payment_allocations (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  bucket text not null check (
    bucket in (
      'ITEM_OR_JOB_AMOUNT', 'AGENT_OR_PROVIDER_FEE', 'LOGISTICS_FEE',
      'INSURANCE', 'CUSTOMS', 'MARKETLY_COMMISSION'
    )
  ),
  beneficiary_user_id text references public.profiles(id) on delete set null,
  amount_ngn bigint not null check (amount_ngn >= 0),
  released_ngn bigint not null default 0 check (released_ngn >= 0),
  status text not null default 'HELD' check (
    status in ('HELD', 'PARTIALLY_RELEASED', 'RELEASED', 'FROZEN', 'REFUNDED')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_milestones (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  title text not null,
  allocation_bucket text not null,
  amount_ngn bigint not null check (amount_ngn > 0),
  status text not null default 'PENDING' check (
    status in ('PENDING', 'FUNDED', 'RELEASE_REQUESTED', 'RELEASED', 'FROZEN', 'REFUNDED')
  ),
  released_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  event_type text not null,
  actor_id text references public.profiles(id) on delete set null,
  idempotency_key text unique,
  amount_ngn bigint not null default 0,
  payload_hash text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_events_order on public.payment_events (order_id, created_at desc);

create table if not exists public.payouts (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  beneficiary_id text not null references public.profiles(id) on delete restrict,
  allocation_bucket text not null,
  amount_ngn bigint not null check (amount_ngn > 0),
  bank_account_masked text not null,
  kyc_verified boolean not null default false,
  status text not null default 'QUEUED_WITH_PROVIDER' check (
    status in ('PENDING', 'QUEUED_WITH_PROVIDER', 'PAID', 'FAILED')
  ),
  provider_payout_ref text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.refunds (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  requested_by text not null references public.profiles(id) on delete restrict,
  amount_ngn bigint not null check (amount_ngn > 0),
  reason text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REFUNDED', 'REJECTED')),
  approved_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.chargebacks (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  provider_case_ref text not null unique,
  amount_ngn bigint not null check (amount_ngn > 0),
  reason text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'REPRESENTED', 'LOST', 'WON')),
  created_at timestamptz not null default now()
);

create table if not exists public.payment_disputes (
  id text primary key,
  order_id text not null references public.payment_orders(id) on delete cascade,
  raised_by text not null references public.profiles(id) on delete restrict,
  reason text not null,
  details text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'FROZEN', 'RESOLVED_RELEASE', 'RESOLVED_REFUND')),
  resolved_by text references public.profiles(id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reconciliation_records (
  id text primary key,
  report_date text not null,
  provider_name text not null,
  orders_checked integer not null default 0,
  discrepancy_count integer not null default 0,
  total_funded_ngn bigint not null default 0,
  total_released_ngn bigint not null default 0,
  status text not null check (status in ('MATCHED', 'DISCREPANCY')),
  notes text not null default '',
  run_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
