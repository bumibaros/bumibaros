-- Jalankan di Supabase > SQL Editor (aman dijalankan ulang; data tidak terhapus)
create extension if not exists pgcrypto with schema extensions;

-- ===== AKUN & SESI (tidak memakai email) =====
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username ~ '^[a-z0-9_.]{3,30}$'),
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.sessions (
  token_hash bytea primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  expires_at timestamptz not null
);
-- kedua tabel ini tidak bisa dibaca dari web, hanya lewat fungsi di bawah
alter table public.accounts enable row level security;
alter table public.sessions enable row level security;
revoke all on public.accounts, public.sessions from public, anon, authenticated;

create or replace function public.current_account() returns uuid
language sql stable security definer set search_path = '' as $$
  select account_id from public.sessions
  where expires_at > now() and token_hash = sha256(convert_to(
    coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-session', ''), 'UTF8'))
$$;
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as
$$ select public.current_account() is not null $$;

create or replace function public.has_account() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.accounts) $$;

-- akun pertama bebas dibuat (pemilik); berikutnya hanya oleh yang sudah login
create or replace function public.create_account(p_username text, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare u text := lower(trim(p_username));
begin
  lock table public.accounts in exclusive mode;
  if exists (select 1 from public.accounts) and public.current_account() is null then
    raise exception 'Akun hanya bisa ditambahkan dari menu Atur.';
  end if;
  if u is null or u !~ '^[a-z0-9_.]{3,30}$' then raise exception 'Username 3-30 karakter: huruf, angka, titik, atau _'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{6,12}$' then raise exception 'PIN harus 6-12 angka.'; end if;
  if exists (select 1 from public.accounts where username = u) then raise exception 'Username sudah dipakai.'; end if;
  insert into public.accounts (username, pin_hash) values (u, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));
end $$;

-- 5 kali salah = terkunci 15 menit. Gagal dikembalikan sebagai nilai (bukan error) agar hitungan tersimpan.
create or replace function public.login(p_username text, p_pin text) returns json
language plpgsql security definer set search_path = '' as $$
declare a public.accounts; tok text;
begin
  select * into a from public.accounts where username = lower(trim(p_username)) for update;
  if a.id is null then return json_build_object('error', 'Username atau PIN salah.'); end if;
  if a.locked_until > now() then return json_build_object('error', 'Akun terkunci. Coba lagi 15 menit lagi.'); end if;
  if a.pin_hash is distinct from extensions.crypt(p_pin, a.pin_hash) then
    update public.accounts set
      failed = case when a.failed >= 4 then 0 else a.failed + 1 end,
      locked_until = case when a.failed >= 4 then now() + interval '15 minutes' end
    where id = a.id;
    return json_build_object('error', 'Username atau PIN salah.');
  end if;
  update public.accounts set failed = 0, locked_until = null where id = a.id;
  delete from public.sessions where expires_at <= now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.sessions values (sha256(convert_to(tok, 'UTF8')), a.id, now() + interval '30 days');
  return json_build_object('token', tok);
end $$;

create or replace function public.logout() returns void
language sql security definer set search_path = '' as $$
  delete from public.sessions where token_hash = sha256(convert_to(
    coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-session', ''), 'UTF8'))
$$;

create or replace function public.list_accounts() returns table (id uuid, username text, me boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.username, a.id = public.current_account() from public.accounts a
  where public.current_account() is not null order by a.created_at
$$;

create or replace function public.change_pin(p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_account();
begin
  if me is null then raise exception 'Silakan login lagi.'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{6,12}$' then raise exception 'PIN harus 6-12 angka.'; end if;
  update public.accounts set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)) where id = me;
  delete from public.sessions where account_id = me and token_hash <> sha256(convert_to(
    current_setting('request.headers', true)::json ->> 'x-session', 'UTF8'));
end $$;

create or replace function public.delete_account(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.current_account() is null then raise exception 'Silakan login lagi.'; end if;
  if p_id = public.current_account() then raise exception 'Akun yang sedang dipakai tidak bisa dihapus.'; end if;
  delete from public.accounts where id = p_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['current_account()','is_member()','has_account()','create_account(text,text)','login(text,text)',
    'logout()','list_accounts()','change_pin(text)','delete_account(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to anon', f);
  end loop;
end $$;

-- ===== DATA =====
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  saldo_awal_kas bigint not null default 0,
  saldo_awal_bank bigint not null default 0
);
insert into public.settings (id) values (1) on conflict do nothing;

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.tenancies (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  tenant_name text not null,
  phone text,
  start_month date not null,
  end_month date,
  due_day int not null check (due_day between 1 and 31),
  rates jsonb not null,           -- riwayat harga: [{"from":"2026-01","price":800000}]
  created_at timestamptz not null default now(),
  check (end_month is null or end_month >= start_month)
);
-- satu kontrakan hanya boleh punya satu penyewa aktif
create unique index if not exists one_active_tenant on public.tenancies(unit_id) where end_month is null;

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  buyer_name text not null,
  house text not null,
  phone text,
  total bigint not null check (total > 0),
  paid_before bigint not null default 0 check (paid_before >= 0),
  certificate_held boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  type text not null check (type in ('masuk','keluar','pindah')),
  amount bigint not null check (amount > 0),
  account text not null check (account in ('kas','bank')),  -- 'pindah': akun asal
  category text,
  person text,
  note text,
  tenancy_id uuid references public.tenancies(id) on delete restrict,
  sale_id uuid references public.sales(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (tenancy_id is null or sale_id is null),
  check ((tenancy_id is null and sale_id is null) or type = 'masuk')
);

do $$
declare t text;
begin
  foreach t in array array['settings','units','tenancies','sales','transactions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to anon', t);
    execute format('drop policy if exists member_all on public.%I', t);
    execute format('create policy member_all on public.%I for all to anon
                    using ((select public.is_member())) with check ((select public.is_member()))', t);
  end loop;
end $$;

drop table if exists public.app_users;   -- sisa versi lama

-- PEMBARUAN: hutang sewa diisi per bulan + hapus otomatis (aman dijalankan berkali-kali)
alter table public.tenancies add column if not exists debt bigint not null default 0 check (debt >= 0);
alter table public.tenancies add column if not exists debt_at timestamptz not null default now();
alter table public.tenancies add column if not exists debts jsonb not null default '[]';  -- [{"m":"2026-10","a":1500000}]
drop trigger if exists stamp_debt on public.tenancies;

-- total hutang dari versi sebelumnya dipindahkan ke bulan sebelum angka itu diisi (bisa diubah di web)
update public.tenancies set
  debts = jsonb_build_array(jsonb_build_object('m', to_char(debt_at - interval '1 month', 'YYYY-MM'), 'a', debt)),
  debt = 0
where debt > 0 and debts = '[]';

-- catat kapan daftar hutang terakhir diisi; pembayaran sesudahnya yang menguranginya
create or replace function public.stamp_debt() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.debts is distinct from old.debts then new.debt_at := now(); end if;
  return new;
end $$;
create trigger stamp_debt before insert or update on public.tenancies for each row execute function public.stamp_debt();

-- hapus kontrakan / penyewa / pembeli ikut menghapus pembayarannya
alter table public.tenancies drop constraint if exists tenancies_unit_id_fkey,
  add constraint tenancies_unit_id_fkey foreign key (unit_id) references public.units(id) on delete cascade;
alter table public.transactions drop constraint if exists transactions_tenancy_id_fkey,
  add constraint transactions_tenancy_id_fkey foreign key (tenancy_id) references public.tenancies(id) on delete cascade;
alter table public.transactions drop constraint if exists transactions_sale_id_fkey,
  add constraint transactions_sale_id_fkey foreign key (sale_id) references public.sales(id) on delete cascade;
