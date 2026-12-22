-- Pay a month more than once. Run after 028_hr_overtime_times.sql, at the same time the API with payouts is deployed.
-- 1. payouts: one row per Mark Paid, with the paid date, the amount, the work dates it covers and its frozen breakdown.
--    Work after a payout stays unpaid until the next Mark Paid.
-- 2. record_payout_with_audit saves a payout and its audit rows together, and refuses a work date that is already paid,
--    even when two HR users click Mark Paid at the same moment.
-- Months already marked paid in payments keep working: the API reads them as one older payout.
-- Needs 027_database_ids_and_audited_saves.sql (insert_audit_rows).

create sequence if not exists public.payouts_id_seq;

create table if not exists public.payouts (
  id text primary key default ('p-' || nextval('public.payouts_id_seq')),
  employee_id text not null references public.employees (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  paid_at timestamptz not null default now(),
  total_salary numeric(12, 2) not null check (total_salary >= 0),
  work_dates date[] not null check (cardinality(work_dates) > 0),
  snapshot jsonb not null
);

alter sequence public.payouts_id_seq owned by public.payouts.id;

create index if not exists payouts_employee_month_idx on public.payouts (employee_id, month);

comment on table public.payouts is
  'One row per Mark Paid. work_dates are the days this payment covers; snapshot is the breakdown frozen at payment.';

alter table public.payouts enable row level security;
revoke all on table public.payouts from public, anon, authenticated;
grant select, insert on table public.payouts to service_role;
revoke all on sequence public.payouts_id_seq from public, anon, authenticated;
grant usage, select on sequence public.payouts_id_seq to service_role;

-- Returns the new payout id, or null when one of the dates is already paid (nothing is saved then).
create or replace function public.record_payout_with_audit(
  p_employee_id text,
  p_month text,
  p_work_dates date[],
  p_total numeric,
  p_snapshot jsonb,
  p_audit jsonb
)
returns text
language plpgsql
set search_path = public
as $$
declare
  new_id text;
begin
  perform pg_advisory_xact_lock(hashtext('payout:' || p_employee_id || ':' || p_month));
  if exists (
    select 1 from public.payouts
    where employee_id = p_employee_id and month = p_month and work_dates && p_work_dates
  ) then
    return null;
  end if;
  insert into public.payouts (employee_id, month, total_salary, work_dates, snapshot)
  values (p_employee_id, p_month, p_total, p_work_dates, p_snapshot)
  returning id into new_id;
  -- HR's edited total belonged to the days just paid.
  update public.payments
  set total_override = null
  where employee_id = p_employee_id and month = p_month and paid = false;
  perform public.insert_audit_rows(p_audit);
  return new_id;
end;
$$;

revoke all on function public.record_payout_with_audit(text, text, date[], numeric, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_payout_with_audit(text, text, date[], numeric, jsonb, jsonb) to service_role;

-- Let the API see the new table and function right away.
notify pgrst, 'reload schema';
