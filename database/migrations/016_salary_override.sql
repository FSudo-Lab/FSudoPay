-- HR-edited monthly total on payments. Run after 015_job_role_work_days.sql.

alter table public.payments
  add column if not exists total_override numeric(12, 2);

alter table public.payments
  drop constraint if exists payments_total_override_positive;

alter table public.payments
  add constraint payments_total_override_positive check (
    total_override is null or total_override > 0
  );

comment on column public.payments.total_override is 'HR override for that employee month total salary. Null means use computed pay.';
