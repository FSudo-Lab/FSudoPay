-- Time in and time out for one attendance day.
-- Run after 001_schema.sql. Existing worked days stay in place with empty times.

alter table public.attendance
  add column if not exists time_in timestamptz,
  add column if not exists time_out timestamptz;
