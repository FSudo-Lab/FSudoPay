-- T-038: From and To times on HR overtime requests. Run after 027_database_ids_and_audited_saves.sql.
-- Keeps day_length readable for older Whole day / Half day records.

alter table public.hr_overtime_requests
  add column if not exists time_from text not null default '',
  add column if not exists time_to text not null default '';

alter table public.hr_overtime_requests
  drop constraint if exists hr_overtime_requests_day_length_check;

alter table public.hr_overtime_requests
  alter column day_length set default '';

alter table public.hr_overtime_requests
  add constraint hr_overtime_requests_day_length_check
  check (day_length in ('whole', 'half', ''));
