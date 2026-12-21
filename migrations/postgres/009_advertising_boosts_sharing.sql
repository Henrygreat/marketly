-- 009_advertising_boosts_sharing.sql
-- Configurable Advertising Placements, Display Campaigns (Banner & Video),
-- Paid Boost Requests & Packages, Payment Idempotency, and Ad/Share Tracking.
-- Additive & Idempotent.

create table if not exists public.ad_placements (
  id text primary key,
  slug text not null unique,
  name text not null,
  description text not null,
  placement_kind text not null check (placement_kind in ('BANNER', 'CAROUSEL', 'FEED_CARD', 'VIDEO')),
  supports_listing boolean not null default false,
  supports_buyer_request boolean not null default false,
  supports_abroad_request boolean not null default false,
  supports_campaign boolean not null default true,
  is_enabled boolean not null default true,
  max_visible_ads integer not null default 1 check (max_visible_ads >= 0 and max_visible_ads <= 20),
  rotation_mode text not null default 'ROTATE' check (rotation_mode in ('ROTATE', 'FIXED', 'RECENCY')),
  frequency_every_n integer not null default 6 check (frequency_every_n >= 1 and frequency_every_n <= 50),
  updated_at timestamptz not null default now()
);

create table if not exists public.ad_campaigns (
  id text primary key,
  advertiser_name text not null,
  placement_slug text not null references public.ad_placements(slug) on delete restrict,
  media_type text not null check (media_type in ('IMAGE', 'VIDEO')),
  media_url text not null,
  mobile_media_url text not null default '',
  poster_url text not null default '',
  alt_text text not null,
  headline text not null default '',
  cta_label text not null,
  destination_url text not null,
  target_category text not null default '',
  target_state text not null default '',
  target_origin_country text not null default '',
  status text not null default 'DRAFT' check (status in ('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED')),
  starts_at timestamptz,
  ends_at timestamptz,
  impressions_count bigint not null default 0,
  clicks_count bigint not null default 0,
  video_plays_count bigint not null default 0,
  created_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ad_campaigns_placement_status
  on public.ad_campaigns (placement_slug, status, starts_at, ends_at);

create table if not exists public.boost_packages (
  id text primary key,
  slug text not null unique,
  name text not null,
  description text not null,
  price_ngn bigint not null check (price_ngn > 0),
  duration_days integer not null check (duration_days >= 1 and duration_days <= 90),
  carousel_days integer not null default 0 check (carousel_days >= 0 and carousel_days <= 90),
  eligible_placements jsonb not null default '[]'::jsonb,
  compatible_target_types jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  sort_order integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.boost_requests (
  id text primary key,
  owner_user_id text not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('LISTING', 'BUYER_REQUEST', 'ABROAD_REQUEST')),
  target_id text not null,
  package_id text not null references public.boost_packages(id) on delete restrict,
  package_name_snapshot text not null,
  agreed_price_ngn bigint not null check (agreed_price_ngn > 0),
  currency text not null default 'NGN',
  agreed_duration_days integer not null check (agreed_duration_days >= 1),
  agreed_carousel_days integer not null default 0 check (agreed_carousel_days >= 0),
  agreed_placements jsonb not null default '[]'::jsonb,
  status text not null default 'PENDING_REVIEW' check (
    status in (
      'PENDING_REVIEW',
      'CHANGES_REQUESTED',
      'APPROVED_AWAITING_PAYMENT',
      'PAYMENT_PENDING',
      'SCHEDULED',
      'ACTIVE',
      'PAUSED',
      'REJECTED',
      'EXPIRED',
      'ENDED',
      'CANCELLED'
    )
  ),
  admin_note text not null default '',
  reviewed_by text references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  payment_provider text not null default '',
  payment_order_ref text not null default '',
  payment_verified_at timestamptz,
  preferred_start_at timestamptz,
  started_at timestamptz,
  ends_at timestamptz,
  carousel_ends_at timestamptz,
  remaining_seconds integer,
  carousel_remaining_seconds integer,
  paused_reason text not null default '',
  impressions_count bigint not null default 0,
  opens_count bigint not null default 0,
  enquiries_count bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_boost_requests_status_target
  on public.boost_requests (status, target_type, target_id, ends_at);

create index if not exists idx_boost_requests_owner
  on public.boost_requests (owner_user_id, created_at desc);

create table if not exists public.boost_payment_events (
  id text primary key,
  boost_id text not null references public.boost_requests(id) on delete cascade,
  idempotency_key text not null unique,
  order_ref text not null,
  provider text not null,
  amount_ngn bigint not null,
  currency text not null,
  status text not null check (status in ('VERIFIED', 'DUPLICATE_IGNORED', 'REJECTED')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.ad_and_share_events (
  id text primary key,
  event_kind text not null check (
    event_kind in (
      'CAMPAIGN_IMPRESSION',
      'CAMPAIGN_CLICK',
      'CAMPAIGN_VIDEO_PLAY',
      'BOOST_IMPRESSION',
      'BOOST_OPEN',
      'BOOST_ENQUIRY',
      'SHARE_TAP',
      'SHARED_VISIT'
    )
  ),
  entity_type text not null,
  entity_id text not null,
  placement_slug text not null default '',
  channel text not null default '',
  actor_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ad_share_events_entity
  on public.ad_and_share_events (entity_type, entity_id, event_kind, created_at desc);

-- Ensure audit log constraint supports advertising/boost actions cleanly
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

-- Idempotent seed of the 7 named website placements
insert into public.ad_placements (
  id, slug, name, description, placement_kind,
  supports_listing, supports_buyer_request, supports_abroad_request, supports_campaign,
  is_enabled, max_visible_ads, rotation_mode, frequency_every_n
) values
  ('plc-homepage-banner', 'homepage_sponsor_banner', 'Homepage Sponsor Banner', 'Image banner below search and category shortcuts.', 'BANNER', false, false, false, true, true, 1, 'ROTATE', 1),
  ('plc-homepage-featured', 'homepage_featured_listings', 'Homepage Featured Listings', 'Rotating sponsored listing cards on the homepage.', 'CAROUSEL', true, false, false, false, true, 4, 'ROTATE', 4),
  ('plc-category-banner', 'category_sponsor_banner', 'Category Sponsor Banner', 'Image banner for a selected category.', 'BANNER', false, false, false, true, true, 1, 'ROTATE', 1),
  ('plc-category-search', 'category_search_results', 'Category and Search Results', 'Sponsored cards matching the active category, location, search query, and filters.', 'FEED_CARD', true, false, false, false, true, 2, 'ROTATE', 6),
  ('plc-buyer-requests', 'buyer_requests', 'Buyer Requests', 'Sponsored buyer request cards in the buyer requests feed.', 'FEED_CARD', false, true, false, true, true, 2, 'ROTATE', 5),
  ('plc-abroad', 'request_from_abroad', 'Request from Abroad', 'Sponsored request cards and a separate sponsor banner targeting UK, USA, or China routes.', 'FEED_CARD', false, false, true, true, true, 2, 'ROTATE', 5),
  ('plc-video-sponsor', 'video_sponsor', 'Video Sponsor', 'Tap-to-play placement below the first group of results on homepage or eligible category pages.', 'VIDEO', false, false, false, true, true, 1, 'ROTATE', 4)
on conflict (id) do nothing;

-- Idempotent seed of the 3 editable pilot boost packages
insert into public.boost_packages (
  id, slug, name, description, price_ngn, duration_days, carousel_days,
  eligible_placements, compatible_target_types, is_active, sort_order
) values
  (
    'pkg-quick-boost',
    'quick_boost',
    'Quick Boost',
    'Rotation in the relevant category or request feed for 3 days.',
    1000,
    3,
    0,
    '["category_search_results", "buyer_requests", "request_from_abroad"]'::jsonb,
    '["LISTING", "BUYER_REQUEST", "ABROAD_REQUEST"]'::jsonb,
    true,
    1
  ),
  (
    'pkg-featured',
    'featured',
    'Featured',
    'Higher-visibility rotation plus eligible search placement for 7 days.',
    2500,
    7,
    0,
    '["category_search_results", "buyer_requests", "request_from_abroad"]'::jsonb,
    '["LISTING", "BUYER_REQUEST", "ABROAD_REQUEST"]'::jsonb,
    true,
    2
  ),
  (
    'pkg-spotlight',
    'spotlight',
    'Spotlight',
    'Featured placements for 14 days and 7 days in the Homepage Featured Listings carousel.',
    5000,
    14,
    7,
    '["homepage_featured_listings", "category_search_results"]'::jsonb,
    '["LISTING"]'::jsonb,
    true,
    3
  )
on conflict (id) do nothing;
