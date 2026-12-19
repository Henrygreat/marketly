-- Development seed data for Supabase (fictional Nigerian sellers and listings)
-- Note: In Supabase Auth, create corresponding auth.users entries or use the Marketly app signup / local dev mode.

-- Example fictional profile & listing records for reference after user creation:
-- Profiles:
--   1. Chinedu Okafor (TechHub Ikeja - Business storefront, verified phone & email & ID)
--   2. Amina Bello (Individual seller in Wuse, Abuja - verified phone & email)
--   3. Tunde Adeyemi (Autos dealer in Lekki, Lagos - verified phone & email & ID)
--   4. Funke Balogun (Buyer & occasional seller in Yaba, Lagos - verified phone)
-- Note: Do not seed administrator accounts via demo SQL scripts.

-- Enable realtime on messages and offers for live chat updates
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
    alter publication supabase_realtime add table public.offers;
    alter publication supabase_realtime add table public.alerts;
  end if;
end $$;
