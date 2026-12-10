-- Saved report cards were snapshots. The Reports screens read live payroll.
-- Run after 021_hr_job_is_admin.sql.

drop table if exists public.report_lines cascade;
drop table if exists public.reports cascade;
