-- Marketly Initial Schema (PostgreSQL / Supabase)
-- Nigeria-first classifieds marketplace with RLS, real-time chat, offers, reviews, appeals, and external verification

create extension if not exists "pgcrypto";

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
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

create unique index if not exists idx_profiles_phone_unique
  on public.profiles (phone_e164)
  where phone_e164 is not null;

-- 2. VERIFICATION CHALLENGES
create table if not exists public.verification_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('phone', 'email', 'id')),
  target text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. LISTINGS
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  category text not null check (category in (
    'phones', 'electronics', 'vehicles', 'vehicle_parts', 'property', 'furniture', 'fashion',
    'health_beauty', 'babies_kids', 'agriculture', 'commercial_equipment', 'jobs', 'services', 'other'
  )),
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
  status text not null default 'draft' check (status in (
    'draft', 'pending_review', 'active', 'reserved', 'sold', 'removed'
  )),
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

create index if not exists idx_listings_status_category on public.listings (status, category, renewed_at desc);
create index if not exists idx_listings_location on public.listings (state, city) where status = 'active';
create index if not exists idx_listings_seller on public.listings (seller_id, updated_at desc);
create index if not exists idx_listings_attributes_gin on public.listings using gin (attributes);

-- 4. SAVED LISTINGS & SAVED SEARCHES & ALERTS
create table if not exists public.saved_listings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table if not exists public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  query text,
  category text,
  state text,
  city text,
  min_price bigint,
  max_price bigint,
  condition text,
  attributes jsonb not null default '{}'::jsonb,
  notify_in_app boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in (
    'saved_search_match', 'price_drop', 'buyer_request_match', 'callback_request', 'moderation'
  )),
  title text not null,
  body text not null,
  listing_id uuid references public.listings(id) on delete set null,
  saved_search_id uuid references public.saved_searches(id) on delete set null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 5. CONVERSATIONS, MESSAGES, OFFERS, REVIEWS & CALLBACKS
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  collection_note text,
  share_seller_phone boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (listing_id, buyer_id),
  check (buyer_id <> seller_id)
);

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  amount_ngn bigint not null check (amount_ngn > 0),
  proposed_by text not null check (proposed_by in ('buyer', 'seller')),
  note text,
  status text not null default 'pending' check (status in (
    'pending', 'countered', 'accepted', 'declined', 'withdrawn', 'expired'
  )),
  parent_offer_id uuid references public.offers(id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'offer', 'collection_details', 'system')),
  body text not null,
  offer_id uuid references public.offers(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation on public.messages (conversation_id, created_at asc);

create table if not exists public.seller_reviews (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null,
  seller_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, reviewer_id)
);

create table if not exists public.callback_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  requester_id uuid references public.profiles(id) on delete set null,
  requester_name text not null,
  phone_e164 text not null,
  preferred_time text,
  status text not null default 'pending' check (status in ('pending', 'called', 'dismissed')),
  created_at timestamptz not null default now()
);

-- 6. BLOCKS, REPORTS, APPEALS & MODERATION AUDIT TRAIL
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('listing', 'account', 'conversation')),
  target_listing_id uuid references public.listings(id) on delete set null,
  target_user_id uuid references public.profiles(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved', 'dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete set null,
  reason text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'approved', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.moderation_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null check (action in (
    'remove_listing', 'restore_listing', 'approve_listing', 'suspend_account', 'unsuspend_account',
    'resolve_report', 'dismiss_report', 'promote_listing', 'unpromote_listing',
    'external_verify', 'external_revoke', 'verification_reviewed', 'resolve_appeal',
    'role_changed', 'settings_updated', 'security_admin_recovery'
  )),
  target_listing_id uuid references public.listings(id) on delete set null,
  target_user_id uuid references public.profiles(id) on delete set null,
  report_id uuid references public.reports(id) on delete set null,
  reason text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, state, city)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'state', 'Lagos'),
    coalesce(new.raw_user_meta_data->>'city', 'Ikeja')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 7. BUYER REQUESTS
create table if not exists public.buyer_requests (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  category text not null check (category in (
    'phones', 'electronics', 'vehicles', 'vehicle_parts', 'property', 'furniture', 'fashion',
    'health_beauty', 'babies_kids', 'agriculture', 'commercial_equipment', 'jobs', 'services', 'other'
  )),
  max_budget_ngn bigint not null check (max_budget_ngn > 0),
  state text not null,
  city text not null,
  description text not null,
  status text not null default 'open' check (status in ('open', 'fulfilled', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.buyer_request_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.buyer_requests(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now()
);

-- 8. RATE LIMITS & STORAGE
create table if not exists public.rate_limit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.system_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_rate_limit_lookup on public.rate_limit_events (user_id, action, created_at desc);

insert into storage.buckets (id, name, public)
values ('listing-photos', 'listing-photos', true)
on conflict (id) do nothing;
