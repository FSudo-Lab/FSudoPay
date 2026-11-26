-- Optional contact number on a person's profile. Address stays in location.
-- Run this in the Supabase SQL editor after 003_seed.sql.

alter table public.profiles
  add column if not exists phone text not null default '';
