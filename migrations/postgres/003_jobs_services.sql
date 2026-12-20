-- Phase 2: Marketly Jobs & Services, Powered by Rundjob + Multi-Context Conversations
-- Additive & Idempotent

create table if not exists public.provider_profiles (
  id text primary key,
  user_id text not null unique references public.profiles(id) on delete cascade,
  slug text not null unique,
  headline text not null,
  description text not null,
  skills jsonb not null default '[]'::jsonb,
  categories jsonb not null default '[]'::jsonb,
  years_experience integer not null default 1 check (years_experience >= 0),
  locations_covered jsonb not null default '[]'::jsonb,
  work_mode text not null default 'both' check (work_mode in ('on_site', 'remote', 'both')),
  availability text not null default 'available',
  starting_price_ngn bigint check (starting_price_ngn is null or starting_price_ngn >= 0),
  emergency_available boolean not null default false,
  portfolio jsonb not null default '[]'::jsonb,
  qualifications jsonb not null default '[]'::jsonb,
  completed_jobs_count integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.service_offerings (
  id text primary key,
  provider_id text not null references public.provider_profiles(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  category text not null,
  pricing_type text not null check (pricing_type in ('fixed', 'starting_from', 'hourly', 'daily', 'request_quote')),
  price_ngn bigint check (price_ngn is null or price_ngn >= 0),
  work_mode text not null default 'on_site' check (work_mode in ('on_site', 'remote', 'both')),
  state text not null,
  city text not null,
  locations_covered jsonb not null default '[]'::jsonb,
  is_emergency boolean not null default false,
  photos jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('draft', 'active', 'paused', 'removed')),
  moderation_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_service_offerings_search
  on public.service_offerings (status, category, state, created_at desc);

create table if not exists public.job_posts (
  id text primary key,
  customer_id text not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  category text not null,
  required_skills jsonb not null default '[]'::jsonb,
  budget_type text not null default 'range' check (budget_type in ('fixed', 'range', 'quote')),
  budget_min_ngn bigint check (budget_min_ngn is null or budget_min_ngn >= 0),
  budget_max_ngn bigint check (budget_max_ngn is null or budget_max_ngn >= 0),
  state text not null,
  city text not null,
  area text not null default '',
  work_mode text not null default 'on_site' check (work_mode in ('on_site', 'remote', 'both')),
  desired_start_date text,
  quote_deadline text,
  urgency text not null default 'medium' check (urgency in ('low', 'medium', 'high', 'urgent')),
  attachments jsonb not null default '[]'::jsonb,
  status text not null default 'DRAFT' check (
    status in (
      'DRAFT', 'PENDING_REVIEW', 'OPEN', 'QUOTING', 'ASSIGNED',
      'IN_PROGRESS', 'COMPLETION_REQUESTED', 'COMPLETED', 'CANCELLED', 'DISPUTED', 'REMOVED'
    )
  ),
  assigned_provider_id text references public.provider_profiles(id) on delete set null,
  accepted_quote_id text,
  moderation_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_job_posts_customer on public.job_posts (customer_id, created_at desc);
create index if not exists idx_job_posts_open on public.job_posts (status, category, state, created_at desc);

create table if not exists public.job_quotes (
  id text primary key,
  job_id text not null references public.job_posts(id) on delete cascade,
  provider_id text not null references public.provider_profiles(id) on delete cascade,
  provider_user_id text not null references public.profiles(id) on delete cascade,
  price_ngn bigint not null check (price_ngn > 0),
  message text not null,
  estimated_duration text not null,
  proposed_start_date text,
  milestones jsonb not null default '[]'::jsonb,
  expires_at text,
  status text not null default 'PENDING' check (
    status in ('PENDING', 'SHORTLISTED', 'REVISION_REQUESTED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')
  ),
  revision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uniq_active_quote_per_provider_job
  on public.job_quotes (job_id, provider_user_id)
  where status in ('PENDING', 'SHORTLISTED', 'REVISION_REQUESTED', 'ACCEPTED');

create table if not exists public.job_status_history (
  id text primary key,
  job_id text not null references public.job_posts(id) on delete cascade,
  actor_id text references public.profiles(id) on delete set null,
  from_status text,
  to_status text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_job_history on public.job_status_history (job_id, created_at desc);

create table if not exists public.service_reviews (
  id text primary key,
  context_type text not null check (context_type in ('SERVICE', 'JOB')),
  target_user_id text not null references public.profiles(id) on delete cascade,
  reviewer_id text not null references public.profiles(id) on delete cascade,
  reviewer_role text not null check (reviewer_role in ('customer', 'provider')),
  job_id text references public.job_posts(id) on delete cascade,
  service_id text references public.service_offerings(id) on delete cascade,
  rating integer not null check (rating >= 1 and rating <= 5),
  comment text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists uniq_service_review_per_job_party
  on public.service_reviews (job_id, reviewer_id)
  where job_id is not null;

-- Extend shared conversations for non-product marketplace threads
alter table public.conversations alter column listing_id drop not null;
alter table public.conversations add column if not exists context_type text not null default 'PRODUCT_LISTING';
alter table public.conversations add column if not exists context_id text;
alter table public.conversations add column if not exists context_title text;

update public.conversations
set context_id = listing_id
where context_id is null and listing_id is not null;

alter table public.conversations drop constraint if exists conversations_context_type_check;
alter table public.conversations add constraint conversations_context_type_check
  check (context_type in ('PRODUCT_LISTING', 'SERVICE_OFFERING', 'JOB_POST', 'SHIPMENT', 'ABROAD_REQUEST'));

create unique index if not exists uniq_conversation_context_parties
  on public.conversations (context_type, context_id, buyer_id, seller_id)
  where context_id is not null;

-- Extend alert types for expansion notifications
alter table public.alerts drop constraint if exists alerts_type_check;
alter table public.alerts add constraint alerts_type_check check (type in (
  'saved_search_match', 'price_drop', 'buyer_request_match', 'callback_request', 'moderation',
  'job_match', 'job_quote', 'job_status', 'logistics_update', 'payment_update', 'abroad_update', 'review_posted'
));
