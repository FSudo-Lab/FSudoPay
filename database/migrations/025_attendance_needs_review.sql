-- T-032: mark days closed by the automatic time-out so HR can review them.
-- Run after 024_payroll_snapshot.sql. HR correcting the time out clears the flag.

alter table public.attendance
  add column if not exists needs_review boolean not null default false;

alter table public.staff_attendance
  add column if not exists needs_review boolean not null default false;

comment on column public.attendance.needs_review is
  'True when the system timed this day out automatically and HR has not corrected it yet.';
comment on column public.staff_attendance.needs_review is
  'True when the system timed this day out automatically.';
