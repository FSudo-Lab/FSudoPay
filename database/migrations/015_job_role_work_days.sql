-- Default work week for each job title. Run after 014_job_role_fee.sql.
-- Monday = 0 through Sunday = 6.

alter table public.job_roles
  add column if not exists work_days smallint[] not null default array[0, 1, 2, 3, 4]::smallint[];

alter table public.job_roles
  drop constraint if exists job_roles_work_days_valid;

alter table public.job_roles
  add constraint job_roles_work_days_valid check (
    cardinality(work_days) >= 1
    and work_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
  );

comment on column public.job_roles.work_days is 'Default work week for new employees in this job. Monday = 0 through Sunday = 6.';
