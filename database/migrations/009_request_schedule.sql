-- Overtime hours for each day covered by an employee request.
-- Run after 008_employee_requests.sql.

alter table public.employee_requests
  add column if not exists schedule jsonb not null default '[]'::jsonb;
