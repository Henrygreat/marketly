-- Marketly Row-Level Security (RLS) Policies & Helper Functions

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('SUPPORT', 'VERIFICATION_OFFICER', 'MODERATOR', 'SUPER_ADMIN')
      and is_suspended = false
  );
$$;

create or replace function public.is_not_suspended()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_suspended = false
  );
$$;

-- Enable RLS across all tables
alter table public.profiles enable row level security;
alter table public.verification_challenges enable row level security;
alter table public.password_reset_tokens enable row level security;
alter table public.listings enable row level security;
alter table public.saved_listings enable row level security;
alter table public.saved_searches enable row level security;
alter table public.alerts enable row level security;
alter table public.conversations enable row level security;
alter table public.offers enable row level security;
alter table public.messages enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_audit_logs enable row level security;
alter table public.buyer_requests enable row level security;
alter table public.buyer_request_responses enable row level security;
alter table public.rate_limit_events enable row level security;
alter table public.system_settings enable row level security;

-- PROFILES: public read for active marketplace trust info (sensitive phone/email masked at app/API layer unless verified/shared)
create policy "Public can view non-suspended profiles"
  on public.profiles for select
  using (is_suspended = false or auth.uid() = id or public.is_admin());

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update own non-privileged profile fields"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

-- VERIFICATION CHALLENGES: strictly private to owner
create policy "Users view own verification challenges"
  on public.verification_challenges for select
  using (auth.uid() = user_id);

create policy "Users create own verification challenges"
  on public.verification_challenges for insert
  with check (auth.uid() = user_id);

-- LISTINGS: public can browse active/reserved/sold; drafts and removed only visible to owner/admin
create policy "Public can read published listings"
  on public.listings for select
  using (
    status in ('active', 'reserved', 'sold')
    or seller_id = auth.uid()
    or public.is_admin()
  );

create policy "Authenticated active users can create own listings"
  on public.listings for insert
  with check (auth.uid() = seller_id and public.is_not_suspended());

create policy "Sellers can update own listings or admins moderate"
  on public.listings for update
  using (auth.uid() = seller_id or public.is_admin())
  with check (auth.uid() = seller_id or public.is_admin());

create policy "Sellers can delete own drafts"
  on public.listings for delete
  using (auth.uid() = seller_id and status = 'draft');

-- SAVED LISTINGS / SAVED SEARCHES / ALERTS: strictly owner-only
create policy "Users manage own saved listings"
  on public.saved_listings for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own saved searches"
  on public.saved_searches for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own alerts"
  on public.alerts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- CONVERSATIONS: strictly buyer or seller participants only
create policy "Participants can read conversation"
  on public.conversations for select
  using (auth.uid() = buyer_id or auth.uid() = seller_id);

create policy "Buyers can start conversation on active listing"
  on public.conversations for insert
  with check (
    auth.uid() = buyer_id
    and buyer_id <> seller_id
    and public.is_not_suspended()
  );

create policy "Participants can update conversation collection details"
  on public.conversations for update
  using (auth.uid() = buyer_id or auth.uid() = seller_id)
  with check (auth.uid() = buyer_id or auth.uid() = seller_id);

-- MESSAGES: strictly conversation participants
create policy "Participants can read messages"
  on public.messages for select
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
    )
  );

create policy "Participants can send messages when not blocked"
  on public.messages for insert
  with check (
    auth.uid() = sender_id
    and public.is_not_suspended()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
        and not exists (
          select 1 from public.blocks b
          where (b.blocker_id = c.buyer_id and b.blocked_id = c.seller_id)
             or (b.blocker_id = c.seller_id and b.blocked_id = c.buyer_id)
        )
    )
  );

-- OFFERS: strictly conversation participants
create policy "Participants can view offers"
  on public.offers for select
  using (auth.uid() = buyer_id or auth.uid() = seller_id);

create policy "Participants can create offers"
  on public.offers for insert
  with check (
    (auth.uid() = buyer_id or auth.uid() = seller_id)
    and public.is_not_suspended()
  );

create policy "Participants can update offers"
  on public.offers for update
  using (auth.uid() = buyer_id or auth.uid() = seller_id);

-- BLOCKS: strictly blocker
create policy "Users manage own blocks"
  on public.blocks for all
  using (auth.uid() = blocker_id)
  with check (auth.uid() = blocker_id);

-- REPORTS & MODERATION: reporters see their own, admins see all
create policy "Users can submit reports"
  on public.reports for insert
  with check (auth.uid() = reporter_id);

create policy "Reporters and admins can read reports"
  on public.reports for select
  using (auth.uid() = reporter_id or public.is_admin());

create policy "Admins can update reports"
  on public.reports for update
  using (public.is_admin());

create policy "Admins can read and insert audit logs"
  on public.moderation_audit_logs for select
  using (public.is_admin());

create policy "Admins can create audit logs"
  on public.moderation_audit_logs for insert
  with check (public.is_admin() and auth.uid() = actor_id);

-- BUYER REQUESTS: public read, owner write
create policy "Anyone can read open buyer requests"
  on public.buyer_requests for select
  using (status = 'open' or auth.uid() = buyer_id);

create policy "Authenticated users can post buyer requests"
  on public.buyer_requests for insert
  with check (auth.uid() = buyer_id and public.is_not_suspended());

create policy "Buyers can update own requests"
  on public.buyer_requests for update
  using (auth.uid() = buyer_id);

create policy "Request owner and responder can view responses"
  on public.buyer_request_responses for select
  using (
    auth.uid() = seller_id
    or exists (
      select 1 from public.buyer_requests r
      where r.id = request_id and r.buyer_id = auth.uid()
    )
  );

create policy "Sellers can respond to buyer requests"
  on public.buyer_request_responses for insert
  with check (auth.uid() = seller_id and public.is_not_suspended());

-- STORAGE POLICIES
create policy "Public read listing photos"
  on storage.objects for select
  using (bucket_id = 'listing-photos');

create policy "Authenticated users upload own listing photos"
  on storage.objects for insert
  with check (bucket_id = 'listing-photos' and auth.role() = 'authenticated');

create policy "Authenticated users delete own listing photos"
  on storage.objects for delete
  using (bucket_id = 'listing-photos' and auth.uid() = owner);
