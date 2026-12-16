-- T-036: lock down user roles and account links. Run after 025_attendance_needs_review.sql.
-- 1. handle_new_user() always creates an employee profile with no employee_id link
--    (never trusts client-supplied raw_user_meta_data for role or employee_id).
-- 2. profiles_update_own locks both role and employee_id, backed by a trigger.
-- 3. One employee record can only be linked to one login (unique partial index).
-- 4. Demote any stale admin profile whose employee job is no longer Human Resources.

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
    'employee',
    null,
    coalesce(new.raw_user_meta_data ->> 'position', ''),
    coalesce(new.raw_user_meta_data ->> 'location', '')
  );
  return new;
end;
$$;

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and employee_id is not distinct from (select p.employee_id from public.profiles p where p.id = auth.uid())
  );

create or replace function public.protect_profile_role_and_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Service-role (auth.uid() is null) and admins may update role/employee_id.
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'You cannot change your own role.' using errcode = '42501';
    end if;
    if new.employee_id is distinct from old.employee_id then
      raise exception 'You cannot change your linked employee record.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_role_and_link on public.profiles;
create trigger profiles_protect_role_and_link
  before update on public.profiles
  for each row execute function public.protect_profile_role_and_link();

create unique index if not exists profiles_employee_id_unique
  on public.profiles (employee_id)
  where employee_id is not null;

-- Clean up any stale admin role left behind after an HR employee moved to another job.
update public.profiles as profiles
set role = 'employee'
from public.employees as employees
where profiles.employee_id = employees.id
  and profiles.role = 'admin'
  and lower(btrim(employees.position)) <> 'human resources';
