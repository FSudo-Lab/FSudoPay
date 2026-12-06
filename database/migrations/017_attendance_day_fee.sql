-- Daily rate earned on each attendance day. Run after 016_salary_override.sql.
-- Existing days keep the employee's rate at the time HR next changes the job.

alter table public.attendance
  add column if not exists per_day_fee numeric(12, 2);

comment on column public.attendance.per_day_fee is 'Per-day fee used for that work date. Null means use the employee current rate.';
