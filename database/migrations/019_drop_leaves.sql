-- Leave management was replaced by employee_requests (Requests page).
-- Run after 018_schema_cleanup.sql.

drop table if exists public.leaves cascade;
