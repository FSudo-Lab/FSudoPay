# Public schema (after 018)

Audit of the production `public` schema against `backend/app/cloud_store.py`.

The Next.js app does not query Supabase. The FastAPI service role client is the only writer. Row Level Security still applies if someone uses the anon or authenticated key.

## Tables

| Table | Used | Notes |
| --- | --- | --- |
| `employees` | yes | Payroll people, fees, work week. `deleted_at` set when HR removes them |
| `profiles` | yes | Auth user, role, photo, phone, linked `employee_id` (unique, server-locked in 026) |
| `attendance` | yes | Employee punches; `per_day_fee` locked per day; `needs_review` on automatic time-outs (025) |
| `staff_attendance` | yes (code) | HR punches; created in 018 if missing |
| `payments` | yes | Paid flag + optional `total_override` |
| `job_roles` | yes | Title, default fee, default work days |
| `company_settings` | yes | OT hourly rate, holiday multiplier, company name |
| `holidays` | yes | Dates that pay holiday rate |
| `notifications` | yes | HR inbox |
| `reports` / `report_lines` | dropped in 023 | Old snapshots. Reports screens use live payroll |
| `employee_requests` | yes | Employee leave / OT / half-day (Requests page) |
| `hr_overtime_requests` | yes | OT asked by HR (`time_from`, `time_to` added in 028; legacy `day_length` kept) |

`leaves` was the old Leave management screen. It duplicated Requests, so it was dropped in 019.

## 018 changes

- Create `staff_attendance` with RLS (admins only).
- Indexes: `attendance.work_date`, `payments.month`, `profiles.employee_id`, `staff_attendance.work_date`.

## 019 changes

- Drop `leaves`. Use Requests (`employee_requests`) for leave.

## 023 changes

- Drop `report_lines`, then `reports`. The Reports pages build their cards from the current payroll, not from saved rows.

## 020 changes

- Add `employees.deleted_at`, `inactive_reason`, and `inactive_notes`. Set as inactive no longer deletes the row, attendance, payments, or the Auth user.

## 027 changes

- `employees`, `job_roles`, `notifications`, `employee_requests`, `hr_overtime_requests` and `audit_log` get an `id` default from a sequence (`<table>_id_seq`), for example `'n-' || nextval('public.notifications_id_seq')`. Each sequence starts after the highest number already used. The API no longer reads a table to find the next ID.
- Functions `update_employee_with_audit`, `set_month_total_with_audit`, `set_paid_with_audit` and `save_settings_with_audit` save a pay change and its `audit_log` rows in one transaction (`insert_audit_rows` writes the rows). Only `service_role` can run them.

## Types

`frontend/lib/database.types.ts` is a snapshot of these tables. The UI still uses `frontend/lib/api.ts`. To refresh from a linked project:

```bash
npx supabase gen types typescript --project-id <id> > frontend/lib/database.types.ts
```
