-- Master list of job titles HR can assign. Run after 001_schema.sql.

create table if not exists public.job_roles (
  id text primary key,
  title text not null unique
);

insert into public.job_roles (id, title)
select 'jr-' || row_number() over (order by lower(position)), position
from (
  select distinct position
  from public.employees
  where trim(position) <> ''
) jobs
on conflict (title) do nothing;

revoke all on table public.job_roles from anon, authenticated;
grant select, insert, update, delete on table public.job_roles to authenticated;
alter table public.job_roles enable row level security;

drop policy if exists job_roles_admin_all on public.job_roles;
create policy job_roles_admin_all on public.job_roles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists job_roles_select_authenticated on public.job_roles;
create policy job_roles_select_authenticated on public.job_roles
  for select to authenticated
  using (true);
