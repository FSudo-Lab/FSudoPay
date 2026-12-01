-- Overtime requests that HR sends to employees.
-- Run after 009_request_schedule.sql.

create table if not exists public.hr_overtime_requests (
  id text primary key,
  employee_id text not null references public.employees (id) on delete cascade,
  work_date date not null,
  day_length text not null check (day_length in ('whole', 'half')),
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (employee_id, work_date)
);

create index if not exists hr_overtime_requests_employee_id_idx on public.hr_overtime_requests (employee_id);

revoke all on table public.hr_overtime_requests from anon, authenticated;
grant select, insert, update, delete on table public.hr_overtime_requests to authenticated;
alter table public.hr_overtime_requests enable row level security;

drop policy if exists hr_overtime_requests_admin_all on public.hr_overtime_requests;
create policy hr_overtime_requests_admin_all on public.hr_overtime_requests
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists hr_overtime_requests_select_own on public.hr_overtime_requests;
create policy hr_overtime_requests_select_own on public.hr_overtime_requests
  for select to authenticated
  using (employee_id = public.current_employee_id());
