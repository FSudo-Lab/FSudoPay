-- Default daily fee for each job title. Run after 013_job_roles.sql.

alter table public.job_roles
  add column if not exists per_day_fee numeric(12, 2) not null default 1000 check (per_day_fee > 0);

update public.job_roles as jobs
set per_day_fee = src.fee
from (
  select position, min(per_day_fee) as fee
  from public.employees
  group by position
) as src
where lower(jobs.title) = lower(src.position);
