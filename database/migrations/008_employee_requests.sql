-- Employee leave, overtime, and half-day requests.
-- Run after 001_schema.sql.

create table if not exists public.employee_requests (
  id text primary key,
  employee_id text not null references public.employees (id) on delete cascade,
  type text not null check (type in ('leave', 'overtime', 'half-day')),
  start_date date not null,
  end_date date not null,
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decision_note text not null default '',
  attachment_name text not null default '',
  attachment_data text not null default '',
  created_at timestamptz not null default now(),
  constraint employee_requests_date_order check (end_date >= start_date)
);

create index if not exists employee_requests_employee_id_idx on public.employee_requests (employee_id);
create index if not exists employee_requests_status_idx on public.employee_requests (status);

revoke all on table public.employee_requests from anon, authenticated;
grant select, insert, update, delete on table public.employee_requests to authenticated;
alter table public.employee_requests enable row level security;

create policy employee_requests_admin_all on public.employee_requests
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy employee_requests_select_own on public.employee_requests
  for select to authenticated
  using (employee_id = public.current_employee_id());

create policy employee_requests_insert_own on public.employee_requests
  for insert to authenticated
  with check (
    employee_id = public.current_employee_id()
    and status = 'pending'
    and decision_note = ''
  );

create policy employee_requests_delete_own_pending on public.employee_requests
  for delete to authenticated
  using (
    employee_id = public.current_employee_id()
    and status = 'pending'
  );
