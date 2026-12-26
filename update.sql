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
