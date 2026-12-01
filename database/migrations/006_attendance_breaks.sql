-- Breaks taken between time in and time out.
-- Run after 005_attendance_times.sql. Each item is {"start": "...", "end": "..."}.

alter table public.attendance
  add column if not exists breaks jsonb not null default '[]'::jsonb;
