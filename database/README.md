# FSudoPay database

SQL for the Supabase project. The local app still reads `backend/data/fsudopay.json` until the API is switched over.

Run these files in the Supabase SQL Editor, in order:

1. `migrations/001_schema.sql` — tables and the new-user profile trigger
2. `migrations/002_policies.sql` — grants and row level security
3. `migrations/003_seed.sql` — the six demo employees and notifications
4. `migrations/005_attendance_times.sql` — time in and time out on each attendance day
5. `migrations/006_attendance_breaks.sql` — break and back to work on each attendance day
6. `migrations/007_profile_photo.sql` — profile photo on each account
7. `migrations/008_employee_requests.sql` — employee leave, overtime, and half-day requests
8. `migrations/009_request_schedule.sql` — overtime hours for each day of a request
9. `migrations/010_hr_overtime.sql` — overtime requests HR sends to employees
10. `migrations/011_hr_overtime_status.sql` — employee accept or reject on those requests
11. `migrations/012_request_decision_time.sql` — time a request was accepted or rejected
12. `migrations/013_job_roles.sql` — master list of job titles HR can assign
13. `migrations/014_job_role_fee.sql` — default per-day fee on each job title
14. `migrations/015_job_role_work_days.sql` — default work week on each job title
15. `migrations/016_salary_override.sql` — HR override for an employee month total salary
16. `migrations/017_attendance_day_fee.sql` — daily rate locked on each attendance day
17. `migrations/018_schema_cleanup.sql` — HR `staff_attendance` table plus indexes on live query columns
18. `migrations/019_drop_leaves.sql` — drop `leaves`; HR leave now lives on Requests (`employee_requests`)
19. `migrations/020_employee_deleted_at.sql` — `employees.deleted_at` so HR can remove a person without deleting payroll history
20. `migrations/021_hr_job_is_admin.sql` — logins linked to a Human Resources employee become admin
21. `migrations/022_audit_log.sql` — audit log of employee, pay, request, and settings changes
22. `migrations/023_drop_reports.sql` — drop saved `reports` and `report_lines`; the Reports screens use live payroll
23. `migrations/024_payroll_snapshot.sql` — save the final amount and rates when a payroll is marked paid
24. `migrations/025_attendance_needs_review.sql` — flag days closed by the automatic time-out for HR review
25. `migrations/026_lockdown_roles_and_links.sql` — lock `profiles.role` and `profiles.employee_id`, enforce unique employee login link, force new sign-ups to `employee`, and demote stale admins
26. `migrations/027_database_ids_and_audited_saves.sql` — the database creates IDs (`e-`, `jr-`, `n-`, `r-`, `ot-`, `a-`) from sequences, and pay changes save with their audit record in one transaction. Run it when the T-034 API is deployed
27. `migrations/028_hr_overtime_times.sql` — `time_from` and `time_to` on `hr_overtime_requests` (keeping legacy `day_length` readable)
28. `migrations/029_payouts.sql` — `payouts` table and `record_payout_with_audit` so a month can be paid more than once
29. `migrations/030_payday_settings.sql` — payday frequency/schedule history on `company_settings`, per-period `period_totals`, and period columns on `payouts`

See `SCHEMA.md` for the table audit. The browser does not talk to Supabase; only the API service role does.

Login accounts are not in the seed. Create them under Authentication, after the SQL has run, and set user metadata so the trigger can fill `profiles`:

- Admin: email `admin@fsudopay.demo`, metadata `{"name":"Hannah Reyes","role":"admin","position":"HR"}`
- Employee: email `employee@fsudopay.demo`, metadata `{"name":"Miguel Santos","role":"employee","position":"Frontend Developer","employee_id":"e-1"}`

Do not commit the database password or the service role key.
