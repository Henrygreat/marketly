-- 008_abroad_logistics_avatars.sql
-- Extends Marketly Abroad (UK, United States, China -> Nigeria),
-- Logistics (Within Nigeria vs International + coverage origin countries),
-- and ensures profile avatar columns are ready. Additive & Idempotent.

-- 1) Preserve existing UK data before expanding origin country constraints
update public.overseas_agent_profiles
set base_country = 'United Kingdom'
where base_country is null or btrim(base_country) = '';

update public.abroad_requests
set purchase_country = 'United Kingdom'
where purchase_country is null or btrim(purchase_country) = '';

alter table public.overseas_agent_profiles
  drop constraint if exists overseas_agent_profiles_base_country_check;

alter table public.overseas_agent_profiles
  add constraint overseas_agent_profiles_base_country_check
  check (base_country in ('United Kingdom', 'United States', 'China'));

alter table public.abroad_requests
  drop constraint if exists abroad_requests_purchase_country_check;

alter table public.abroad_requests
  add constraint abroad_requests_purchase_country_check
  check (purchase_country in ('United Kingdom', 'United States', 'China'));

alter table public.abroad_requests
  add column if not exists quantity integer not null default 1,
  add column if not exists photos jsonb not null default '[]'::jsonb;

alter table public.abroad_requests
  drop constraint if exists abroad_requests_quantity_check;

alter table public.abroad_requests
  add constraint abroad_requests_quantity_check
  check (quantity >= 1 and quantity <= 1000);

create index if not exists idx_abroad_requests_origin_status
  on public.abroad_requests (purchase_country, status, created_at desc);

-- 2) Delivery Requests & Logistics Coverage: Within Nigeria + International (UK, United States, China -> Nigeria)
alter table public.delivery_requests
  add column if not exists scope text not null default 'within_nigeria',
  add column if not exists origin_country text not null default 'Nigeria',
  add column if not exists item_description text not null default '';

update public.delivery_requests
set scope = 'within_nigeria'
where scope is null or btrim(scope) = '';

update public.delivery_requests
set origin_country = 'Nigeria'
where origin_country is null or btrim(origin_country) = '';

alter table public.delivery_requests
  drop constraint if exists delivery_requests_scope_check;

alter table public.delivery_requests
  add constraint delivery_requests_scope_check
  check (scope in ('within_nigeria', 'international'));

alter table public.delivery_requests
  drop constraint if exists delivery_requests_origin_country_check;

alter table public.delivery_requests
  add constraint delivery_requests_origin_country_check
  check (origin_country in ('Nigeria', 'United Kingdom', 'United States', 'China'));

alter table public.logistics_coverage
  add column if not exists origin_country text not null default 'Nigeria';

update public.logistics_coverage
set origin_country = 'Nigeria'
where origin_country is null or btrim(origin_country) = '';

alter table public.logistics_coverage
  drop constraint if exists logistics_coverage_origin_country_check;

alter table public.logistics_coverage
  add constraint logistics_coverage_origin_country_check
  check (origin_country in ('Nigeria', 'United Kingdom', 'United States', 'China'));

-- 3) Ensure profiles.avatar_url exists cleanly
alter table public.profiles
  add column if not exists avatar_url text;
