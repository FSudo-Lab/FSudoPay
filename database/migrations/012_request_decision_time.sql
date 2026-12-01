-- Time an employee request or an HR overtime request was accepted or rejected.
-- Run after 011_hr_overtime_status.sql.

alter table public.employee_requests
  add column if not exists decided_at timestamptz;

alter table public.hr_overtime_requests
  add column if not exists decided_at timestamptz;
