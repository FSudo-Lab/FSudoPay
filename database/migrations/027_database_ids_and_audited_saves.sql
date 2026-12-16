-- T-034: the database creates record IDs, and pay changes save together with their audit record.
-- Run after 026_lockdown_roles_and_links.sql, at the same time the T-034 API is deployed.
-- 1. Tables that used "highest ID + 1" get a sequence and an id default such as 'n-' || nextval(...).
--    Each sequence starts after the highest number already used, so old IDs keep working.
--    Two saves at the same moment always get different IDs.
-- 2. Functions that save a pay change and its audit records in one transaction.
--    If either part fails, neither is saved.

-- 1. Database-generated IDs ---------------------------------------------------------

do $$
declare
  item record;
  seq text;
  top bigint;
begin
  for item in
    select * from (values
      ('employees', 'e-'),
      ('job_roles', 'jr-'),
      ('notifications', 'n-'),
      ('employee_requests', 'r-'),
      ('hr_overtime_requests', 'ot-'),
      ('audit_log', 'a-')
    ) as t (table_name, prefix)
  loop
    seq := item.table_name || '_id_seq';
    execute format('create sequence if not exists public.%I', seq);
    execute format(
      'select coalesce(max(substring(id from %s)::bigint), 0) from public.%I where id ~ %L',
      length(item.prefix) + 1,
      item.table_name,
      '^' || item.prefix || '[0-9]+$'
    ) into top;
    perform setval(format('public.%I', seq)::regclass, top + 1, false);
    execute format('alter sequence public.%I owned by public.%I.id', seq, item.table_name);
    execute format(
      'alter table public.%I alter column id set default (%L || nextval(%L::regclass))',
      item.table_name,
      item.prefix,
      'public.' || seq
    );
    execute format('revoke all on sequence public.%I from public, anon, authenticated', seq);
    execute format('grant usage, select on sequence public.%I to service_role', seq);
  end loop;
end;
$$;

-- 2. Pay changes saved with their audit records -------------------------------------

create or replace function public.insert_audit_rows(p_rows jsonb)
returns void
language sql
set search_path = public
as $$
  insert into public.audit_log (
    created_at, actor_id, actor_name, actor_role, action, summary, target_type,
    target_id, target_label, subject_employee_id, subject_name, before, after
  )
  select
    coalesce(r.created_at, now()),
    r.actor_id,
    r.actor_name,
    r.actor_role,
    r.action,
    r.summary,
    r.target_type,
    coalesce(r.target_id, ''),
    coalesce(r.target_label, ''),
    coalesce(r.subject_employee_id, ''),
    coalesce(r.subject_name, ''),
    nullif(r.before, 'null'::jsonb),
    nullif(r.after, 'null'::jsonb)
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (
    created_at timestamptz,
    actor_id text,
    actor_name text,
    actor_role text,
    action text,
    summary text,
    target_type text,
    target_id text,
    target_label text,
    subject_employee_id text,
    subject_name text,
    before jsonb,
    after jsonb
  );
$$;

-- Daily fee, work week, position and department on one employee.
create or replace function public.update_employee_with_audit(p_employee_id text, p_changes jsonb, p_audit jsonb)
returns boolean
language plpgsql
set search_path = public
as $$
begin
  update public.employees
  set
    per_day_fee = case when p_changes ? 'per_day_fee' then (p_changes ->> 'per_day_fee')::numeric else per_day_fee end,
    work_days = case
      when p_changes ? 'work_days' then array(
        select day.value::smallint
        from jsonb_array_elements_text(p_changes -> 'work_days') with ordinality as day (value, n)
        order by day.n
      )
      else work_days
    end,
    position = case when p_changes ? 'position' then p_changes ->> 'position' else position end,
    department = case when p_changes ? 'department' then p_changes ->> 'department' else department end
  where id = p_employee_id and deleted_at is null;
  if not found then
    return false;
  end if;
  perform public.insert_audit_rows(p_audit);
  return true;
end;
$$;

-- HR's edited month total. Returns 'locked' and saves nothing when the month is already paid.
create or replace function public.set_month_total_with_audit(p_employee_id text, p_month text, p_total numeric, p_audit jsonb)
returns text
language plpgsql
set search_path = public
as $$
declare
  saved boolean;
begin
  insert into public.payments (employee_id, month, paid, total_override)
  values (p_employee_id, p_month, false, p_total)
  on conflict (employee_id, month) do update
    set total_override = excluded.total_override
    where public.payments.paid = false
  returning true into saved;
  if saved is null then
    return 'locked';
  end if;
  perform public.insert_audit_rows(p_audit);
  return 'saved';
end;
$$;

-- Mark Paid. The snapshot is only written when marking paid.
create or replace function public.set_paid_with_audit(p_employee_id text, p_month text, p_paid boolean, p_snapshot jsonb, p_audit jsonb)
returns void
language plpgsql
set search_path = public
as $$
begin
  insert into public.payments (employee_id, month, paid, snapshot)
  values (p_employee_id, p_month, p_paid, case when p_paid then p_snapshot end)
  on conflict (employee_id, month) do update
    set
      paid = excluded.paid,
      snapshot = case
        when excluded.paid and excluded.snapshot is not null then excluded.snapshot
        else public.payments.snapshot
      end;
  perform public.insert_audit_rows(p_audit);
end;
$$;

-- Overtime rate, company name and holidays. p_holidays null means the holidays stay as they are.
create or replace function public.save_settings_with_audit(p_changes jsonb, p_holidays jsonb, p_audit jsonb)
returns void
language plpgsql
set search_path = public
as $$
begin
  update public.company_settings
  set
    ot_hourly_rate = case when p_changes ? 'ot_hourly_rate' then (p_changes ->> 'ot_hourly_rate')::numeric else ot_hourly_rate end,
    holiday_day_rate = 2,
    company_name = case when p_changes ? 'company_name' then p_changes ->> 'company_name' else company_name end
  where id = true;
  if p_holidays is not null then
    delete from public.holidays where holiday_date is not null;
    insert into public.holidays (holiday_date)
    select distinct day::date from jsonb_array_elements_text(p_holidays) as day;
  end if;
  perform public.insert_audit_rows(p_audit);
end;
$$;

revoke all on function public.insert_audit_rows(jsonb) from public, anon, authenticated;
revoke all on function public.update_employee_with_audit(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.set_month_total_with_audit(text, text, numeric, jsonb) from public, anon, authenticated;
revoke all on function public.set_paid_with_audit(text, text, boolean, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_settings_with_audit(jsonb, jsonb, jsonb) from public, anon, authenticated;

grant execute on function public.insert_audit_rows(jsonb) to service_role;
grant execute on function public.update_employee_with_audit(text, jsonb, jsonb) to service_role;
grant execute on function public.set_month_total_with_audit(text, text, numeric, jsonb) to service_role;
grant execute on function public.set_paid_with_audit(text, text, boolean, jsonb, jsonb) to service_role;
grant execute on function public.save_settings_with_audit(jsonb, jsonb, jsonb) to service_role;

-- Let the API see the new functions right away.
notify pgrst, 'reload schema';
