-- T-017: keep removed employees for payroll history. Run after 019_drop_leaves.sql.

alter table public.employees
  add column if not exists deleted_at timestamptz;

alter table public.employees
  add column if not exists inactive_reason text not null default '';

alter table public.employees
  add column if not exists inactive_notes text not null default '';

comment on column public.employees.deleted_at is
  'Set when HR marks the employee inactive. Login stops; attendance and payments stay.';

comment on column public.employees.inactive_reason is
  'Separation reason: Resigned, Terminated, End of Contract, Retired, Deceased, or Other.';

create index if not exists employees_deleted_at_idx on public.employees (deleted_at);
