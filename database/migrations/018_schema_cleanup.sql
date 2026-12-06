-- T-023: align public schema with the live API. Run after 017_attendance_day_fee.sql.
-- Audit (Dec 2026): 13 public tables, all used. No drops.
-- Missing: staff_attendance (HR clock). Also indexes on hot query columns.

create table if not exists public.staff_attendance (
  user_id uuid not null references auth.users (id) on delete cascade,
  work_date date not null,
  time_in timestamptz,
  time_out timestamptz,
  breaks jsonb not null default '[]'::jsonb,
  primary key (user_id, work_date)
);

comment on table public.staff_attendance is 'Time in/out for HR accounts. Employee punches stay on attendance.';

create index if not exists staff_attendance_work_date_idx on public.staff_attendance (work_date);
create index if not exists attendance_work_date_idx on public.attendance (work_date);
create index if not exists payments_month_idx on public.payments (month);
create index if not exists profiles_employee_id_idx on public.profiles (employee_id);

revoke all on table public.staff_attendance from anon, authenticated;
grant select, insert, update, delete on table public.staff_attendance to authenticated;
alter table public.staff_attendance enable row level security;

drop policy if exists staff_attendance_admin_all on public.staff_attendance;
create policy staff_attendance_admin_all on public.staff_attendance
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());
