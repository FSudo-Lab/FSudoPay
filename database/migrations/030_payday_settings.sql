-- T-039: Payday settings (every 15 days or every 30 days) and per-period salary overrides.
-- Run after 029_payouts.sql.
-- 1. company_settings: payday_frequency ('15' | '30' | null), payday_effective_from (date), payday_history (jsonb).
--    Payroll stays monthly until HR saves a setting and its effective_from date arrives.
-- 2. period_totals: per-period edited total overrides, storing the unpaid work_dates snapshot at edit time
--    so new work added before payment drops the override automatically.
-- 3. payouts: optional period_key, period_start, period_end columns (older payouts keep null/empty).

alter table public.company_settings
  add column if not exists payday_frequency text check (payday_frequency in ('15', '30')),
  add column if not exists payday_effective_from date,
  add column if not exists payday_history jsonb not null default '[]'::jsonb;

alter table public.payouts
  add column if not exists period_key text not null default '',
  add column if not exists period_start date,
  add column if not exists period_end date;

create table if not exists public.period_totals (
  employee_id text not null references public.employees (id) on delete cascade,
  period_key text not null,
  total_override numeric(12, 2) not null check (total_override >= 0),
  work_dates date[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (employee_id, period_key)
);

comment on table public.period_totals is
  'HR edited total for a single pay period. Dropped automatically if new finished work is added before payment.';

alter table public.period_totals enable row level security;
revoke all on table public.period_totals from public, anon, authenticated;
grant select, insert, update, delete on table public.period_totals to service_role;

notify pgrst, 'reload schema';
