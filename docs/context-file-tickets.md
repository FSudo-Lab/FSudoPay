# Session Context

Add a section here after finishing each ticket, using the same headings. Link the section from the PR description's **Context File** line.

Each section uses this shape:

- `## T-0NN — Ticket title`
- A short list: priority, type, role; ticket branch and its base (branch and commit); evidence (what was wrong or missing).
- `### Implementation` — the cause, the decisions made, and what changed in behavior.
- `### Files changed` — one line per file and what it does.
- `### Verification` — tests, typecheck, build, and what was checked in the browser (screen size, demo account).
- `### Pending` — open questions, follow-ups, and checks that were not run.

Branches follow `feature/T-0NN-Title`, `bug/T-0NN-Title` or `task/T-0NN-Title`, based on `development`.

## T-032 — Auto Time-Out Ignores Approved Overtime

- Priority: P1 - High. Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-032-Auto-timeout`. Base: `development`. Merged in PR #34 at `1263dce`.
- Evidence: Everyone was timed out automatically at 10:00 PM, so hours after 5:00 PM could be recorded without an approved overtime request.

### Implementation

- The automatic time-out is now 5:00 PM (`regular_auto_out_at`).
- An approved overtime request keeps the punch open until the latest `time_to` on that request for that day, and never past 10:00 PM (`approved_overtime_close`). Pending and rejected requests still time out at 5:00 PM.
- `should_auto_out` and `close_open_punch` take a `close_at` deadline, so local and cloud mode stamp the same time.
- The attendance pages show 5:00 PM as the regular time-out (`REGULAR_AUTO_OUT`, `formatRegularAutoOut` in `format.ts`).

### Files changed

- `backend/app/clock.py` adds `regular_auto_out_at`, `approved_overtime_close` and the `close_at` deadline.
- `backend/app/store.py` and `backend/app/cloud_store.py` read the employee's approved overtime before closing a punch.
- `backend/app/services/payroll.py` updates the time-out note.
- `backend/tests/test_api.py` adds `test_auto_timeout_at_five_for_employee_and_hr` and `test_approved_overtime_delays_auto_timeout`.
- `frontend/app/admin/attendance/page.tsx` and `frontend/app/attendance/page.tsx` show the 5:00 PM time-out.
- `frontend/lib/format.ts` adds `REGULAR_AUTO_OUT` and `formatRegularAutoOut`.

### Verification

- pytest covers the 5:00 PM time-out for employees and HR, and the later time-out with approved overtime.
- PR test plan: no request times out at 5:00 PM; a pending request still times out at 5:00 PM; an approved request until 10:00 PM times out at 10:00 PM; an approved request until 8:00 PM times out at 8:00 PM.

### Pending

- QA follow-up: see "T-032 — QA revisions" below (Needs review flag, HR time-out correction, approved-only overtime pay, migration 025).
- Open question for the PM: rest-day work is still paid at the OT rate without an approved request.

## T-032 — QA revisions: Needs review, HR time-out correction, approved-only overtime

- Priority: P1 - High. Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-032-Auto-Time-Out-Should-Not-Count-as-Overtime`. Base: `development` at `1263dce` (includes T-031's payroll snapshot).
- Evidence: QA (Trello card comment, Dec 13) failed the ticket. Automatic time-outs had no "Needs review" marker, HR could not correct a time out, and payroll did not check overtime approval. Also found in review: a time in after 5:00 PM got a 5:00 PM time out (earlier than the time in), overtime approved after the day was lost for good, and in cloud mode a failed overtime lookup silently timed everyone out at 5:00 PM.

### Implementation

- `close_open_punch` sets `needs_review: true` on every automatic time out, and never stamps a time out earlier than the time in.
- HR sets the real time out with `PATCH /attendance/{employee_id}/{work_date}/time-out` (`{"time_out": "HH:MM"}`, Philippine time). It must be after the time in and no later than 10:00 PM. Breaks after the new time are trimmed, the flag is cleared, and an `attendance.time_out_corrected` audit record is written. It is refused (409) on a paid month and (403) on HR's own record.
- Payroll counts hours after 5:00 PM on a workday as overtime only inside an approved overtime request's `time_from`–`time_to` for that day (`approved_overtime_windows`). Pending, rejected or missing requests pay no extra hours. Rest days and holidays are unchanged.
- Time in is refused after the day's automatic time-out (5:00 PM, or the approved overtime end) with "Time in is closed after 5:00 PM today…".
- Cloud mode caches approved overtime for 15 seconds and, if it cannot be read, skips the automatic time-out instead of closing at 5:00 PM. Approving a request clears that cache and the month cache.
- Migration `025_attendance_needs_review.sql` adds `needs_review` to `attendance` and `staff_attendance`. Code still works before it runs, without the flag.

### Files changed

- `backend/app/clock.py` adds `approved_overtime_windows`, `time_in_closed`, `correct_time_out`; flags auto time-outs; gates `extra_ot_hours` and `day_earnings` on approved windows.
- `backend/app/store.py` keeps `needs_review`, adds `time_in_block`, `correct_time_out`, and approved overtime in `month_context`.
- `backend/app/cloud_store.py` mirrors the above for Supabase, caches approved overtime, and stops the 5:00 PM fallback.
- `backend/app/services/payroll.py` passes approved windows per day and returns `needs_review` on each day.
- `backend/app/routers/employees.py` adds the correction route and the time-in check.
- `backend/app/schemas.py` adds `needs_review` and `TimeOutCorrection`.
- `backend/app/services/audit.py` adds `attendance.time_out_corrected`.
- `backend/tests/test_api.py` adds tests for the flag, HR correction (bad times, paid month, own record, employee refused), approved-only overtime, time in after 5:00 PM, and the cloud fallback.
- `database/migrations/025_attendance_needs_review.sql`, `database/README.md`, `database/SCHEMA.md` add and document the column.
- `frontend/components/ui.tsx` adds `NeedsReviewBadge`.
- `frontend/lib/api.ts` adds `needs_review` and `api.correctTimeOut`.
- `frontend/app/admin/attendance/page.tsx` shows the badge and a "Set time out" / "Edit" dialog.
- `frontend/app/admin/page.tsx` shows the badge and a warning in the Mark Paid breakdown.
- `frontend/app/admin/audit/page.tsx` adds the "Corrected a time out" filter.

### Verification

- pytest: 63 passed on this base. `tsc --noEmit` and `next build` passed.
- Browser (1400×1000, local JSON mode, admin@fsudopay.demo): badge shows on an auto time out, the dialog saves a 7:30 PM time out, and the badge clears.

### Pending

- Run migration 025 in Supabase before deploying.
- PM to confirm whether rest-day work should also need approved overtime.

## T-036 — Lock Down User Roles and Account Links

- Priority: P1 - High (QA findings T-023a, N5, B2, B7, B6, B8). Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-036-Lock-Down-User-Roles-and-Account-Links`. Base: `development` at `1ea53c4`.
- Evidence: Six related authorization/account-link gaps were found in QA: (T-023a) `handle_new_user()` copied client-supplied `role` and `employee_id` from `raw_user_meta_data` and Supabase public sign-up was enabled; (N5) `profiles_update_own` locked `role` but not `employee_id`, `profiles.employee_id` had no unique constraint, and `ProfileUpdate` accepted extra fields; (B2) renaming a job to `"Human Resources"` was allowed if the HR job record was missing and promoted all employees on that job; (B7) stale admin roles could persist when moving away from HR; (B6) `CloudStore.user_from_access_token` cached the full user/role/active state for up to 45 seconds after deactivation; (B8) new accounts with `must_change_password=true` could bypass the onboarding screen and call HR/employee API routes directly.

### Implementation

- Added migration `database/migrations/026_lockdown_roles_and_links.sql`:
  - `handle_new_user()` now always inserts `role = 'employee'` and `employee_id = null`, never trusting `raw_user_meta_data` for role or account link.
  - `profiles_update_own` RLS policy and `protect_profile_role_and_link` `BEFORE UPDATE` trigger block non-admin/non-service updates to both `role` and `employee_id`.
  - Partial unique index `profiles_employee_id_unique` guarantees one employee record can only be linked to one login.
  - One-time cleanup demotes any stale `admin` profile whose linked employee job is no longer `Human Resources`.
- `CloudStore._account()` now trusts only `public.profiles` for `role` and `employee_id` (never `user_metadata`), and `CloudStore.add_employee()` explicitly sets `profiles` via the service-role client after creating the Auth user.
- `CloudStore.user_from_access_token()` caches only the immutable token identity (`token_auth:`) and always checks fresh `profiles.role` and `employees.deleted_at` (using a lightweight 1-row query in `_account_may_sign_in`), so deactivation (B6) and role demotion (B7) take effect on the very next request with zero stale cache window.
- `ProfileUpdate` in `backend/app/schemas.py` sets `ConfigDict(extra="forbid")`, rejecting any attempt to pass `employee_id` or `role` to `PATCH /auth/profile` with `422`.
- `store.update_job_role()` and `cloud_store.update_job_role()` reject renaming any job to `"Human Resources"` (`HUMAN_RESOURCES_PROTECTED_NAME`) even when the HR job record is missing, and never promote users to `admin` during a job rename.
- Added `auth.current_user_allow_onboarding` for onboarding routes (`/auth/me`, `/auth/password`, `/auth/profile`, `/auth/photo`, `/auth/password/otp*`), while `auth.current_user` (and `require_admin`) rejects any account with `must_change_password=True` with `403`.

### Files changed

- `database/migrations/026_lockdown_roles_and_links.sql` — hardens `handle_new_user()`, locks `profiles.role` and `profiles.employee_id` via RLS + trigger, adds `profiles_employee_id_unique`, and demotes stale non-HR admins.
- `database/README.md` and `database/SCHEMA.md` — document migration 026.
- `backend/app/schemas.py` — sets `ConfigDict(extra="forbid")` on `ProfileUpdate`.
- `backend/app/auth.py` and `backend/app/routers/auth.py` — adds `current_user_allow_onboarding` and blocks non-onboarding endpoints with `403` until `must_change_password` is cleared.
- `backend/app/store.py` — adds `HUMAN_RESOURCES_PROTECTED_NAME`, rejects renaming any job to `"Human Resources"`, and prevents job renames from granting `admin`.
- `backend/app/cloud_store.py` — mirrors job-rename protection, stops trusting `user_metadata` for `role`/`employee_id`, writes `profiles` explicitly in `add_employee`, and checks live `profiles.role` + `employees.deleted_at` on every authenticated request.
- `backend/tests/test_api.py` — adds `login_onboarded` helper and 6 dedicated T-036 tests covering T-023a, N5, B2, B7, B6, and B8.
- `docs/context-file-tickets.md` — adds the T-036 section.

### Verification

- Backend: `pytest -q` — 69 passed (including 6 new T-036 tests covering all 6 acceptance criteria).
- Frontend: `npx tsc --noEmit` and `npm run build` passed cleanly (25/25 routes).
- Browser (desktop `1280×800` and mobile `390×844`, local dev servers): verified demo admin login, `/admin/dashboard`, and `/admin/attendance` load cleanly with zero console errors.
- Supabase Dashboard check (`FSudoPay/FSudoLab` → Authentication → Sign In / Providers): confirmed "Allow new users to sign up" is currently **enabled** (read-only for the OJT account role).

### Pending

- Project owner / senior dev must disable **Allow new users to sign up** in Supabase Dashboard (`Authentication -> Sign In / Providers -> User Signups`) on production (toggle is read-only for non-owner roles).
- Run `database/migrations/026_lockdown_roles_and_links.sql` in Supabase SQL Editor before or alongside deploying this PR.
