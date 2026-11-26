-- Row Level Security. Run after 001_schema.sql.
-- The anon key cannot read payroll. Signed-in employees see their own rows.
-- Admins see and change every row.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

create or replace function public.current_employee_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select employee_id
  from public.profiles
  where id = auth.uid();
$$;

revoke all on table public.employees from anon, authenticated;
revoke all on table public.profiles from anon, authenticated;
revoke all on table public.attendance from anon, authenticated;
revoke all on table public.payments from anon, authenticated;
revoke all on table public.company_settings from anon, authenticated;
revoke all on table public.holidays from anon, authenticated;
revoke all on table public.notifications from anon, authenticated;
revoke all on table public.reports from anon, authenticated;
revoke all on table public.report_lines from anon, authenticated;
revoke all on table public.leaves from anon, authenticated;

grant select, insert, update, delete on table public.employees to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.attendance to authenticated;
grant select, insert, update, delete on table public.payments to authenticated;
grant select, update on table public.company_settings to authenticated;
grant select, insert, update, delete on table public.holidays to authenticated;
grant select, insert, update, delete on table public.notifications to authenticated;
grant select, insert, update, delete on table public.reports to authenticated;
grant select, insert, update, delete on table public.report_lines to authenticated;
grant select, insert, update, delete on table public.leaves to authenticated;
grant usage, select on sequence public.report_lines_id_seq to authenticated;

alter table public.employees enable row level security;
alter table public.profiles enable row level security;
alter table public.attendance enable row level security;
alter table public.payments enable row level security;
alter table public.company_settings enable row level security;
alter table public.holidays enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.report_lines enable row level security;
alter table public.leaves enable row level security;

create policy employees_admin_all on public.employees
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy employees_select_own on public.employees
  for select to authenticated
  using (id = public.current_employee_id());

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select p.role from public.profiles p where p.id = auth.uid()));

create policy profiles_admin_write on public.profiles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy attendance_admin_all on public.attendance
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy attendance_select_own on public.attendance
  for select to authenticated
  using (employee_id = public.current_employee_id());

create policy payments_admin_all on public.payments
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy payments_select_own on public.payments
  for select to authenticated
  using (employee_id = public.current_employee_id());

create policy settings_select on public.company_settings
  for select to authenticated
  using (true);

create policy settings_admin_write on public.company_settings
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy holidays_select on public.holidays
  for select to authenticated
  using (true);

create policy holidays_admin_write on public.holidays
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy notifications_admin_all on public.notifications
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy reports_admin_all on public.reports
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy report_lines_admin_all on public.report_lines
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy leaves_admin_all on public.leaves
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy leaves_select_own on public.leaves
  for select to authenticated
  using (employee_id = public.current_employee_id());

create policy leaves_insert_own on public.leaves
  for insert to authenticated
  with check (
    employee_id = public.current_employee_id()
    and status = 'pending'
    and decision_note = ''
  );
