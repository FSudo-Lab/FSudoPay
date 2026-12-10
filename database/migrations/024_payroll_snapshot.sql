-- Freeze a paid payroll. Later rate or schedule changes must not rewrite it.
-- Run after 023_drop_reports.sql.

alter table public.payments
  add column if not exists snapshot jsonb;

comment on column public.payments.snapshot is
  'Rates, hours, and amount saved when this month was marked paid. Null while unpaid.';
