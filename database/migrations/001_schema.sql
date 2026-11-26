-- FSudoPay schema. Run this first in the Supabase SQL editor.
-- Passwords stay in Supabase Auth (Authentication → Users), not in these tables.

create table public.employees (
  id text primary key,
  name text not null,
  position text not null,
  department text not null default '',
  per_day_fee numeric(12, 2) not null check (per_day_fee > 0),
  work_days smallint[] not null default array[0, 1, 2, 3, 4]::smallint[],
  created_at timestamptz not null default now(),
  constraint employees_work_days_valid check (
    cardinality(work_days) >= 1
    and work_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
  )
);

comment on column public.employees.work_days is 'Monday = 0 through Sunday = 6.';

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  role text not null default 'employee' check (role in ('admin', 'employee')),
  employee_id text references public.employees (id) on delete set null,
  position text not null default '',
  location text not null default '',
  created_at timestamptz not null default now()
);

create table public.attendance (
  employee_id text not null references public.employees (id) on delete cascade,
  work_date date not null,
  primary key (employee_id, work_date)
);

create table public.payments (
  employee_id text not null references public.employees (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  paid boolean not null default false,
  primary key (employee_id, month)
);

create table public.company_settings (
  id boolean primary key default true check (id),
  ot_hourly_rate numeric(12, 2) not null check (ot_hourly_rate > 0),
  holiday_day_rate numeric(6, 2) not null default 2 check (holiday_day_rate > 0),
  company_name text not null default 'FSudoLab'
);

create table public.holidays (
  holiday_date date primary key
);

create table public.notifications (
  id text primary key,
  title text not null,
  message text not null,
  kind text not null default 'info',
  created_at timestamptz not null default now(),
  read boolean not null default false
);

create table public.reports (
  id text primary key,
  title text not null,
  period text not null,
  summary text not null default ''
);

create table public.report_lines (
  id bigint generated always as identity primary key,
  report_id text not null references public.reports (id) on delete cascade,
  sort_order integer not null,
  label text not null,
  value text not null,
  unique (report_id, sort_order)
);

create table public.leaves (
  id text primary key,
  employee_id text not null references public.employees (id) on delete cascade,
  type text not null check (type in ('vacation', 'sick', 'emergency')),
  start_date date not null,
  end_date date not null,
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decision_note text not null default '',
  created_at timestamptz not null default now(),
  constraint leaves_date_order check (end_date >= start_date)
);

create index leaves_employee_id_idx on public.leaves (employee_id);
create index leaves_status_idx on public.leaves (status);
create index notifications_created_at_idx on public.notifications (created_at desc);

-- New Auth users become a profile. Pass role, name, position, and employee_id
-- in the user's raw_user_meta_data when the account is created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, role, employee_id, position, location)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'role', 'employee'),
    nullif(new.raw_user_meta_data ->> 'employee_id', ''),
    coalesce(new.raw_user_meta_data ->> 'position', ''),
    coalesce(new.raw_user_meta_data ->> 'location', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
