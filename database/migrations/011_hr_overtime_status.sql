-- Accept or reject on overtime requests HR already sent.
-- Run after 010_hr_overtime.sql.

alter table public.hr_overtime_requests
  add column if not exists status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected'));

alter table public.hr_overtime_requests
  add column if not exists decision_note text not null default '';
