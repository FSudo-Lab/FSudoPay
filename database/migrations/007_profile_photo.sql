-- Profile photo saved on the account, so the employee and HR see the same picture.
-- Run after 001_schema.sql.

alter table public.profiles
  add column if not exists photo text not null default '';
