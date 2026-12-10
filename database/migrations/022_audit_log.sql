-- T-028: who changed employees, pay, requests, and settings. Run after 021_hr_job_is_admin.sql.
-- Rows are kept even if the employee is removed later. No password columns.

create table if not exists public.audit_log (
  id text primary key,
  created_at timestamptz not null default now(),
  actor_id text not null,
  actor_name text not null,
  actor_role text not null check (actor_role in ('admin', 'employee')),
  action text not null,
  summary text not null,
  target_type text not null,
  target_id text not null default '',
  target_label text not null default '',
  subject_employee_id text not null default '',
  subject_name text not null default '',
  before jsonb,
  after jsonb
);

create index if not exists audit_log_created_at_idx on public.audit_log (created_at desc);

revoke all on table public.audit_log from anon, authenticated;

create or replace function public.audit_log_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Audit records cannot be changed or deleted';
end;
$$;

drop trigger if exists audit_log_no_change on public.audit_log;
create trigger audit_log_no_change
  before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();
