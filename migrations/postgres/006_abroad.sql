-- Phase 5: Marketly Abroad (UK-to-Nigeria Purchasing Agents, Landed Cost Quotes & Inspection Evidence)
-- Feature-flagged via MARKETLY_ENABLE_ABROAD; Additive & Idempotent

create table if not exists public.overseas_agent_profiles (
  id text primary key,
  user_id text not null unique references public.profiles(id) on delete cascade,
  slug text not null unique,
  company_or_agent_name text not null,
  base_country text not null default 'United Kingdom' check (base_country = 'United Kingdom'),
  base_city text not null,
  uk_company_or_id_ref text not null,
  bank_account_masked text not null default '',
  speciality_categories jsonb not null default '[]'::jsonb,
  fee_structure text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  approved_by text references public.profiles(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  completed_orders_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.abroad_requests (
  id text primary key,
  buyer_id text not null references public.profiles(id) on delete cascade,
  product_name text not null,
  product_url text not null default '',
  brand text not null default '',
  model text not null default '',
  specifications text not null default '',
  item_category text not null,
  condition text not null default 'brand_new' check (condition in ('brand_new', 'refurbished', 'used_grade_a')),
  max_budget_ngn bigint not null check (max_budget_ngn > 0),
  purchase_country text not null default 'United Kingdom' check (purchase_country = 'United Kingdom'),
  destination_state text not null,
  destination_city text not null,
  destination_area text not null default '',
  deadline_date text,
  special_requirements text not null default '',
  status text not null default 'OPEN' check (
    status in (
      'DRAFT', 'OPEN', 'QUOTING', 'AGENT_SELECTED', 'PAYMENT_PENDING',
      'PAYMENT_PROTECTED', 'PURCHASED', 'INSPECTED', 'LOGISTICS_ASSIGNED',
      'SHIPPED', 'CUSTOMS_CLEARANCE', 'OUT_FOR_DELIVERY', 'DELIVERED',
      'COMPLETED', 'DISPUTED', 'CANCELLED'
    )
  ),
  selected_agent_id text references public.overseas_agent_profiles(id) on delete set null,
  selected_quote_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.abroad_quotes (
  id text primary key,
  request_id text not null references public.abroad_requests(id) on delete cascade,
  agent_id text not null references public.overseas_agent_profiles(id) on delete cascade,
  agent_user_id text not null references public.profiles(id) on delete cascade,
  product_price_ngn bigint not null check (product_price_ngn > 0),
  uk_taxes_ngn bigint not null default 0 check (uk_taxes_ngn >= 0),
  agent_fee_ngn bigint not null default 0 check (agent_fee_ngn >= 0),
  inspection_fee_ngn bigint not null default 0 check (inspection_fee_ngn >= 0),
  international_shipping_ngn bigint not null default 0 check (international_shipping_ngn >= 0),
  insurance_ngn bigint not null default 0 check (insurance_ngn >= 0),
  estimated_customs_ngn bigint not null default 0 check (estimated_customs_ngn >= 0),
  local_delivery_ngn bigint not null default 0 check (local_delivery_ngn >= 0),
  total_landed_cost_ngn bigint not null check (total_landed_cost_ngn > 0),
  customs_payer text not null default 'BUYER_PAYS_ADJUSTMENT' check (
    customs_payer in ('BUYER_PAYS_ADJUSTMENT', 'AGENT_ABSORBS_VARIANCE')
  ),
  delivery_estimate text not null,
  customs_disclaimer text not null,
  note text not null default '',
  status text not null default 'PENDING' check (status in ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, agent_id)
);

create table if not exists public.purchase_orders (
  id text primary key,
  request_id text not null unique references public.abroad_requests(id) on delete cascade,
  quote_id text not null references public.abroad_quotes(id) on delete restrict,
  buyer_id text not null references public.profiles(id) on delete cascade,
  agent_id text not null references public.overseas_agent_profiles(id) on delete restrict,
  merchant_name text not null default '',
  merchant_order_ref text not null default '',
  status text not null default 'CREATED' check (status in ('CREATED', 'PURCHASED', 'INSPECTED', 'SHIPPED', 'COMPLETED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchase_evidence (
  id text primary key,
  order_id text not null references public.purchase_orders(id) on delete cascade,
  request_id text not null references public.abroad_requests(id) on delete cascade,
  uploaded_by text not null references public.profiles(id) on delete cascade,
  merchant_receipt_url text not null default '',
  receipt_number text not null,
  amount_paid_gbp numeric not null default 0,
  purchase_date text not null,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.inspection_reports (
  id text primary key,
  order_id text not null references public.purchase_orders(id) on delete cascade,
  request_id text not null references public.abroad_requests(id) on delete cascade,
  inspector_user_id text not null references public.profiles(id) on delete cascade,
  imei_or_serial text not null default '',
  network_lock_status text not null default 'not_applicable',
  battery_health_pct integer check (battery_health_pct is null or (battery_health_pct >= 0 and battery_health_pct <= 100)),
  activation_lock_status text not null default 'not_applicable',
  package_condition text not null,
  warranty_info text not null default '',
  media_urls jsonb not null default '[]'::jsonb,
  passed boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.customs_estimates (
  id text primary key,
  request_id text not null references public.abroad_requests(id) on delete cascade,
  quote_id text not null references public.abroad_quotes(id) on delete cascade,
  hs_category text not null default 'General Consumer Goods',
  estimated_duty_ngn bigint not null default 0,
  actual_duty_ngn bigint,
  adjustment_ngn bigint not null default 0,
  who_pays_adjustment text not null default 'BUYER',
  disclaimer text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.abroad_status_history (
  id text primary key,
  request_id text not null references public.abroad_requests(id) on delete cascade,
  actor_id text references public.profiles(id) on delete set null,
  from_status text,
  to_status text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
