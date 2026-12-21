-- Standalone PostgreSQL Schema for Marketly (Coolify / Docker / Managed Postgres)
-- Idempotent across fresh and existing deployments

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgcrypto') then
    create extension if not exists "pgcrypto";
  end if;
end $$;

create table if not exists public.profiles (
  id text primary key,
  full_name text not null,
  email text not null unique,
  password_hash text not null,
  phone_e164 text,
  phone_public boolean not null default false,
  account_type text not null default 'individual' check (account_type in ('individual', 'business')),
  business_name text,
  business_slug text unique,
  business_bio text,
  opening_hours text,
  website_url text,
  instagram_handle text,
  state text not null default 'Lagos',
  city text not null default 'Ikeja',
  area text,
  avatar_url text,
  phone_verified boolean not null default false,
  email_verified boolean not null default false,
  id_verified boolean not null default false,
  external_verified boolean not null default false,
  external_verified_at timestamptz,
  external_verification_ref text,
  role text not null default 'USER' check (role in ('USER', 'SUPPORT', 'VERIFICATION_OFFICER', 'MODERATOR', 'SUPER_ADMIN')),
  is_suspended boolean not null default false,
  suspension_reason text,
  token_version integer not null default 1,
  last_login_at timestamptz,
  last_reauthenticated_at timestamptz,
  mfa_enabled boolean not null default false,
  last_active_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists website_url text;
alter table public.profiles add column if not exists instagram_handle text;
alter table public.profiles add column if not exists external_verified boolean not null default false;
alter table public.profiles add column if not exists external_verified_at timestamptz;
alter table public.profiles add column if not exists external_verification_ref text;
alter table public.profiles add column if not exists role text not null default 'USER';
alter table public.profiles add column if not exists token_version integer not null default 1;
alter table public.profiles add column if not exists last_login_at timestamptz;
alter table public.profiles add column if not exists last_reauthenticated_at timestamptz;
alter table public.profiles add column if not exists mfa_enabled boolean not null default false;
alter table public.profiles add column if not exists last_active_at timestamptz not null default now();

alter table public.profiles drop constraint if exists profiles_role_check;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_admin'
  ) then
    execute $q$
      update public.profiles
      set role = case
        when role in ('SUPPORT', 'VERIFICATION_OFFICER', 'MODERATOR', 'SUPER_ADMIN') then role
        when is_admin = true or role = 'ADMIN' then 'SUPER_ADMIN'
        else 'USER'
      end
    $q$;
    execute 'alter table public.profiles drop column is_admin';
  else
    update public.profiles
    set role = case
      when role in ('USER', 'SUPPORT', 'VERIFICATION_OFFICER', 'MODERATOR', 'SUPER_ADMIN') then role
      when role = 'ADMIN' then 'SUPER_ADMIN'
      else 'USER'
    end;
  end if;
end $$;

alter table public.profiles add constraint profiles_role_check check (role in (
  'USER', 'SUPPORT', 'VERIFICATION_OFFICER', 'MODERATOR', 'SUPER_ADMIN'
));

create table if not exists public.system_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_phone on public.profiles (phone_e164) where phone_e164 is not null;

create table if not exists public.verification_challenges (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('phone', 'email', 'id')),
  target text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.password_reset_tokens (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_password_reset_user on public.password_reset_tokens (user_id, created_at desc);

create table if not exists public.listings (
  id text primary key,
  seller_id text not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  category text not null,
  condition text not null default 'nigerian_used' check (condition in (
    'brand_new', 'foreign_used', 'nigerian_used', 'refurbished', 'not_applicable'
  )),
  price_ngn bigint not null check (price_ngn >= 0),
  previous_price_ngn bigint,
  min_offer_ngn bigint,
  is_negotiable boolean not null default true,
  state text not null,
  city text not null,
  area text not null,
  attributes jsonb not null default '{}'::jsonb,
  photos jsonb not null default '[]'::jsonb,
  status text not null default 'draft',
  moderation_note text,
  views_count integer not null default 0,
  saves_count integer not null default 0,
  enquiries_count integer not null default 0,
  is_promoted boolean not null default false,
  promoted_until timestamptz,
  renewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.listings add column if not exists min_offer_ngn bigint;
alter table public.listings add column if not exists moderation_note text;
alter table public.listings drop constraint if exists listings_category_check;
alter table public.listings add constraint listings_category_check check (category in (
  'phones', 'electronics', 'vehicles', 'vehicle_parts', 'property', 'furniture', 'fashion',
  'health_beauty', 'babies_kids', 'agriculture', 'commercial_equipment', 'jobs', 'services', 'other'
));
alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings add constraint listings_status_check check (status in (
  'draft', 'pending_review', 'active', 'reserved', 'sold', 'removed'
));

create index if not exists idx_listings_status_category on public.listings (status, category, renewed_at desc);
create index if not exists idx_listings_location on public.listings (state, city) where status = 'active';
create index if not exists idx_listings_seller on public.listings (seller_id, updated_at desc);
create index if not exists idx_listings_attributes_gin on public.listings using gin (attributes);

create table if not exists public.saved_listings (
  user_id text not null references public.profiles(id) on delete cascade,
  listing_id text not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table if not exists public.saved_searches (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  name text not null,
  query text not null default '',
  category text not null default '',
  state text not null default '',
  city text not null default '',
  min_price bigint,
  max_price bigint,
  condition text not null default '',
  attributes jsonb not null default '{}'::jsonb,
  notify_in_app boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.alerts (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  listing_id text references public.listings(id) on delete set null,
  saved_search_id text references public.saved_searches(id) on delete set null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.alerts drop constraint if exists alerts_type_check;
alter table public.alerts add constraint alerts_type_check check (type in (
  'saved_search_match', 'price_drop', 'buyer_request_match', 'callback_request', 'moderation',
  'job_match', 'job_quote', 'job_status', 'logistics_update', 'payment_update', 'abroad_update', 'review_posted'
));

create index if not exists idx_alerts_user on public.alerts (user_id, created_at desc);

create table if not exists public.conversations (
  id text primary key,
  listing_id text not null references public.listings(id) on delete cascade,
  buyer_id text not null references public.profiles(id) on delete cascade,
  seller_id text not null references public.profiles(id) on delete cascade,
  collection_note text,
  share_seller_phone boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (listing_id, buyer_id),
  check (buyer_id <> seller_id)
);

create table if not exists public.offers (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  listing_id text not null references public.listings(id) on delete cascade,
  buyer_id text not null references public.profiles(id) on delete cascade,
  seller_id text not null references public.profiles(id) on delete cascade,
  amount_ngn bigint not null check (amount_ngn > 0),
  proposed_by text not null check (proposed_by in ('buyer', 'seller')),
  note text,
  status text not null default 'pending',
  parent_offer_id text references public.offers(id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.offers add column if not exists expires_at timestamptz;
alter table public.offers drop constraint if exists offers_status_check;
alter table public.offers add constraint offers_status_check check (status in (
  'pending', 'countered', 'accepted', 'declined', 'withdrawn', 'expired'
));

create table if not exists public.messages (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  sender_id text not null references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'offer', 'collection_details', 'system')),
  body text not null,
  offer_id text references public.offers(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation on public.messages (conversation_id, created_at asc);

create table if not exists public.seller_reviews (
  id text primary key,
  seller_id text not null references public.profiles(id) on delete cascade,
  reviewer_id text not null references public.profiles(id) on delete cascade,
  conversation_id text not null references public.conversations(id) on delete cascade,
  listing_id text not null references public.listings(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null,
  seller_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, reviewer_id)
);

create table if not exists public.callback_requests (
  id text primary key,
  listing_id text not null references public.listings(id) on delete cascade,
  seller_id text not null references public.profiles(id) on delete cascade,
  requester_id text references public.profiles(id) on delete set null,
  requester_name text not null,
  phone_e164 text not null,
  preferred_time text,
  status text not null default 'pending' check (status in ('pending', 'called', 'dismissed')),
  created_at timestamptz not null default now()
);

create table if not exists public.blocks (
  blocker_id text not null references public.profiles(id) on delete cascade,
  blocked_id text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id text primary key,
  reporter_id text not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('listing', 'account', 'conversation')),
  target_listing_id text references public.listings(id) on delete set null,
  target_user_id text references public.profiles(id) on delete set null,
  conversation_id text references public.conversations(id) on delete set null,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved', 'dismissed')),
  reviewed_by text references public.profiles(id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.moderation_appeals (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  listing_id text references public.listings(id) on delete set null,
  reason text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'approved', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.moderation_audit_logs (
  id text primary key,
  actor_id text not null references public.profiles(id) on delete restrict,
  action text not null,
  target_listing_id text references public.listings(id) on delete set null,
  target_user_id text references public.profiles(id) on delete set null,
  report_id text references public.reports(id) on delete set null,
  reason text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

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

create table if not exists public.buyer_requests (
  id text primary key,
  buyer_id text not null references public.profiles(id) on delete cascade,
  title text not null,
  category text not null,
  max_budget_ngn bigint not null check (max_budget_ngn > 0),
  state text not null,
  city text not null,
  description text not null,
  status text not null default 'open' check (status in ('open', 'fulfilled', 'closed')),
  created_at timestamptz not null default now()
);

alter table public.buyer_requests drop constraint if exists buyer_requests_category_check;
alter table public.buyer_requests add constraint buyer_requests_category_check check (category in (
  'phones', 'electronics', 'vehicles', 'vehicle_parts', 'property', 'furniture', 'fashion',
  'health_beauty', 'babies_kids', 'agriculture', 'commercial_equipment', 'jobs', 'services', 'other'
));

create table if not exists public.buyer_request_responses (
  id text primary key,
  request_id text not null references public.buyer_requests(id) on delete cascade,
  seller_id text not null references public.profiles(id) on delete cascade,
  listing_id text not null references public.listings(id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.rate_limit_events (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.profiles(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_rate_limit_lookup on public.rate_limit_events (user_id, action, created_at desc);
