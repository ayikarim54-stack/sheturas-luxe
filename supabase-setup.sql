-- =====================================================================
-- Shop database setup — paste into Supabase → SQL Editor → Run
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Admins ----------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
-- no policies: nobody can read/write this table from the browser

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- Products ----------
create table if not exists public.products (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  brand            text,
  category         text not null default 'Perfumes',
  description      text,
  price            numeric(10,2) not null check (price >= 0),
  compare_at_price numeric(10,2) check (compare_at_price is null or compare_at_price >= 0),
  stock            integer not null default 0 check (stock >= 0),
  sizes            text,                       -- e.g. "50ml, 100ml"
  images           text[] not null default '{}',
  featured         boolean not null default false,
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists products_active_idx on public.products (active, created_at desc);
alter table public.products enable row level security;

drop policy if exists "Anyone can view live products" on public.products;
create policy "Anyone can view live products" on public.products
  for select using (active or public.is_admin());
drop policy if exists "Admins insert products" on public.products;
create policy "Admins insert products" on public.products
  for insert with check (public.is_admin());
drop policy if exists "Admins update products" on public.products;
create policy "Admins update products" on public.products
  for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Admins delete products" on public.products;
create policy "Admins delete products" on public.products
  for delete using (public.is_admin());

-- ---------- Store settings (single row) ----------
create table if not exists public.store_settings (
  id           integer primary key default 1 check (id = 1),
  store_name   text not null default 'Shetura’s Luxe',
  announcement text default 'Delivery across Ghana · Pay with Mobile Money or card',
  whatsapp     text,
  delivery_fee numeric(10,2) not null default 0 check (delivery_fee >= 0),
  payments_enabled boolean not null default false,
  updated_at   timestamptz not null default now()
);
insert into public.store_settings (id) values (1) on conflict (id) do nothing;
alter table public.store_settings enable row level security;
drop policy if exists "Anyone can read settings" on public.store_settings;
create policy "Anyone can read settings" on public.store_settings for select using (true);
drop policy if exists "Admins update settings" on public.store_settings;
create policy "Admins update settings" on public.store_settings
  for update using (public.is_admin()) with check (public.is_admin());

-- ---------- Orders ----------
-- Customers never write here directly: the create-order Edge Function
-- inserts orders (with prices taken from the database, not the browser).
create table if not exists public.orders (
  id            uuid primary key default gen_random_uuid(),
  reference     text not null unique,
  customer_name text not null,
  phone         text not null,
  email         text not null,
  region        text,
  address       text,
  notes         text,
  items         jsonb not null,
  subtotal      numeric(10,2) not null,
  delivery_fee  numeric(10,2) not null default 0,
  total         numeric(10,2) not null,
  currency      text not null default 'GHS',
  status        text not null default 'pending'
                check (status in ('pending','paid','processing','shipped','delivered','cancelled')),
  paid_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists orders_created_idx on public.orders (created_at desc);
alter table public.orders enable row level security;
drop policy if exists "Admins read orders" on public.orders;
create policy "Admins read orders" on public.orders for select using (public.is_admin());
drop policy if exists "Admins update orders" on public.orders;
create policy "Admins update orders" on public.orders
  for update using (public.is_admin()) with check (public.is_admin());

-- Stock is reduced only when a payment is confirmed (called by verify-order)
create or replace function public.decrement_stock(p_id uuid, p_qty integer)
returns void language sql security definer set search_path = public as $$
  update public.products set stock = greatest(stock - p_qty, 0), updated_at = now() where id = p_id;
$$;
revoke execute on function public.decrement_stock(uuid, integer) from public, anon, authenticated;
grant execute on function public.decrement_stock(uuid, integer) to service_role;

-- ---------- Product photos (Storage) ----------
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

drop policy if exists "Public can view product images" on storage.objects;
create policy "Public can view product images" on storage.objects
  for select using (bucket_id = 'product-images');
drop policy if exists "Admins upload product images" on storage.objects;
create policy "Admins upload product images" on storage.objects
  for insert with check (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "Admins update product images" on storage.objects;
create policy "Admins update product images" on storage.objects
  for update using (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "Admins delete product images" on storage.objects;
create policy "Admins delete product images" on storage.objects
  for delete using (bucket_id = 'product-images' and public.is_admin());

-- =====================================================================
-- LAST STEP — make yourself admin (after creating your user in
-- Authentication → Users). Replace the email and run this line:
-- =====================================================================
-- insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';
