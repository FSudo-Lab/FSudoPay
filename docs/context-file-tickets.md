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

## T-031 — Added scope: rest-day time in needs approved overtime, holiday double-pay label

- Priority: not set. Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-031-Lock-Payroll1`. Base: `development` at `1ea53c4` (after PR #37).
- Scope note: this is not the Lock Payroll work. The developer chose to ship it on the T-031 branch instead of a new ticket. QA should test it as its own item.
- Evidence: Employees could time in on a day outside their work days with no approval. HR overtime sent for a holiday did not say it pays double, so neither HR nor the employee saw it before deciding.

### Implementation

- Time in on a day that is not in the employee's `work_days` is refused (422) with "Today is not on your work schedule. File an overtime request for this day and wait for HR to approve it before you time in."
- It opens for that date only when an approved overtime request from the employee has a schedule entry on that date, or the employee accepted HR's overtime request for that date. Pending and rejected requests do not open it. Other rest days stay closed.
- HR accounts linked to an employee record follow the same rule. Accounts with no employee record have no schedule and are not limited.
- Cloud mode: if approved overtime cannot be read, time in is allowed, so an approved person is not locked out.
- HR overtime requests return `holiday: true` when `work_date` is a company holiday. HR sees a "Holiday · Double pay" note when picking the date, a "Pay: Double pay (holiday)" line on confirm and details, and the badge in the sent list. The employee sees the same badge and line before accepting or rejecting.
- Pay rules are unchanged. Holidays already pay `holiday_day_rate` (2.0). Rest-day hours are still paid at the OT rate, now only on approved days.

### Files changed

- `backend/app/store.py` adds `REST_DAY_MESSAGE`, `rest_day_block` and `_covers_day`; `time_in_block` checks the schedule first.
- `backend/app/routers/employees.py` adds `_with_holiday` and marks HR overtime rows on list, create and decide.
- `backend/app/schemas.py` adds `holiday` to `HrOvertimeOut`.
- `backend/tests/test_api.py` adds an autouse fixture so time-in tests pass on weekends, and tests for the rest-day block, approved request, accepted HR request and the holiday flag.
- `frontend/lib/api.ts` adds `holiday` to `HrOvertimeRecord`.
- `frontend/components/ui.tsx` adds `HolidayPayBadge`.
- `frontend/app/admin/requests/page.tsx` shows the holiday note, pay line and badge.
- `frontend/app/requests/page.tsx` shows the badge and pay line on requests from HR.

### Verification

- pytest: 67 passed. `tsc --noEmit` passed. `next build` was not run, to avoid overwriting the running dev server's `.next`.
- Browser (1440×900 and 390×844, local JSON data on a separate copy, not Supabase): with Miguel Santos's work days set to exclude Tuesday, Time in showed the schedule message; after HR approved his overtime request for that day, Time in worked. A Dec 25 holiday showed the badge in HR's form, HR's sent list, and the employee's list and details. No page scrolled sideways on a phone.

### Pending

- PM: should a holiday that falls on a work day still allow time in without a request? It is allowed now.
- PM: confirm that rest-day hours stay paid at the OT rate. This also answers the T-032 question on rest-day approval.
- Run `next build` before merging.

## T-031 — QA revision: paid payroll changed after the overtime rate changed

- Priority: High (QA N2). Type: Bug. Role: HR.
- Ticket branch: `bug/T-031-Lock-Payroll1`. Base: `development` at `1ea53c4`.
- Evidence: Manual QA failed "Paid Payroll Snapshot". Miguel Santos's paid payroll amount changed after the overtime rate was updated. Salary edit blocking, new paid snapshots and unpaid recalculation passed.

### Implementation

- Cause: months marked paid before snapshots existed have `paid = true` and `snapshot = null`. `_apply_paid_snapshot` only applies a saved snapshot, so those months were recalculated with today's rates. In Supabase, older paid rows (for example `e-1` in Aug–Oct and Dec 2026) had a null snapshot. Cloud `set_paid` also retried without the snapshot if saving it failed, which could create more such rows.
- `set_paid` in cloud mode no longer retries without the snapshot. If the snapshot cannot be saved, Mark Paid fails instead of saving a paid month that still moves.
- New one-time script `python -m app.backfill_snapshots` lists paid months with no snapshot and the amount each would be frozen at. With `--apply` it saves those snapshots. It does not change the paid status, send email or add notifications, and it skips months that already have a snapshot.
- The backfill freezes today's computed amount. Rate, schedule or holiday changes made after those months were paid must be undone first, or the changed amount gets frozen.

### Files changed

- `backend/app/store.py` adds `paid_without_snapshot` and `save_paid_snapshot`.
- `backend/app/cloud_store.py` adds the same two for Supabase and removes the retry without the snapshot in `set_paid`.
- `backend/app/services/payroll.py` adds `backfill_paid_snapshots`.
- `backend/app/backfill_snapshots.py` is the command-line script (list by default, `--apply` to save).
- `backend/tests/test_api.py` adds `test_backfill_freezes_paid_months_saved_before_snapshots`.

### Verification

- pytest: 68 passed. The new test marks a month paid with no snapshot, backfills it, raises the overtime rate, and checks the total, OT pay and OT rate stay the same. It also checks list mode saves nothing, no notification is added, and a second run skips the month.
- Script run on a copy of the local JSON data: list mode showed 16 paid months and changed nothing; `--apply` saved 16; a second run said every paid month has a snapshot. It was not run against Supabase.

### Pending

- Before deploying: restore the overtime rate QA changed (and any other rate, schedule or holiday changes since those months were paid), then run `python -m app.backfill_snapshots`, check the listed amounts with HR, and run it with `--apply`. Needs approval because it writes to production.
- QA to re-test Miguel Santos after the backfill.
- `backend/data/fsudopay.json` (demo data) still has 16 paid months with no snapshot. They are fixed by running the script in local mode if wanted.

## T-031 — Added scope: past pending requests are rejected, Close button on request details, overtime rate modal

- Type: Bug / UI. Role: Employee / HR. Branch: `bug/T-031-Lock-Payroll1`.
- Evidence: A request for Dec 11 still showed Pending on Dec 15 and could still be decided. Request details had no button at the bottom. The overtime rate modal had right-aligned buttons and hid its own errors behind it.

### Implementation

- `expire_past_requests` rejects requests still pending after their date: an employee request after its `end_date`, HR's overtime request after its `work_date`. It sets `decision_note` to "Expired: no decision before the requested date." and `decided_at`. It runs before listing and before deciding, so a late approve or accept gets 409. No notification is sent. In cloud mode a failure is logged and the list still loads.
- The employee form only allows today or later, so a new request is never expired on creation.
- Details modals with no pending action (HR's sent request, a decided employee request, the employee's own decided request, a decided request from HR) end with a filled Close button. The employee side labels the expiry note "Note", not "Your note".
- Overtime rate modal: subtitle, full-width rate field with a live 8-hour example, holiday pay card, errors shown inside the modal, equal-width centered buttons. The shared salary modal title is truly centered (`px-10`).

### Files changed

- `backend/app/store.py` adds `EXPIRED_REQUEST_NOTE` and `expire_past_requests`, called from the request list and decision functions.
- `backend/app/cloud_store.py` adds `expire_past_requests` for Supabase.
- `backend/tests/test_api.py` adds `test_pending_requests_past_their_date_are_rejected`; `test_employee_request_is_saved_for_hr` now uses dates relative to today.
- `frontend/app/admin/requests/page.tsx` and `frontend/app/requests/page.tsx` add the Close buttons and the note label.
- `frontend/app/admin/salary/page.tsx` restyles the overtime rate modal.

### Verification

- pytest: 69 passed. `tsc --noEmit` passed.
- Browser (1440×900, local JSON copy): a pending HR overtime request for Dec 11 showed Rejected on Dec 15, details showed the expiry note, Close closed the modal. Overtime rate modal checked at 1440×900 and 390×844, including the empty-rate error.

### Pending

- On the first request list after deploy, every pending request in Supabase whose date has passed becomes rejected. Tell HR before deploying.
- Other modals still mix right-aligned and centered buttons and `rounded-2xl`/`rounded-3xl`. Not changed here.

## T-031 — UI fix: one scrollbar in the Request overtime modal

- Type: UI. Role: HR. Branch: `bug/T-031-Lock-Payroll1`.
- Evidence: With a holiday selected, the Request overtime modal was taller than the screen and showed two scrollbars: one on the employee list and a long one along the side of the modal.

### Implementation

- The modal box still scrolls when it is taller than the screen, but its scrollbar is hidden with the same classes the admin dashboard modals use (`[scrollbar-width:none] [&::-webkit-scrollbar]:hidden`). Only the employee list keeps a visible scrollbar.
- The holiday label was checked again on the user's app: picking Dec 25 shows "Holiday · Double pay" once Dec 25 is saved in Salary → Holidays. It was missing before only because Dec 25 was not saved.

### Files changed

- `frontend/app/admin/requests/page.tsx` hides the modal box scrollbar.

### Verification

- `tsc --noEmit` passed. Not yet checked in a browser.

### Pending

- Check in the browser that only the employee list shows a scrollbar and that Send request can still be reached by scrolling on a short screen.

## T-035 — Use Philippine Time for Work Dates

- Priority: P1 - High (QA finding N4). Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-035-Use-Philippine-Time-for-Work-Dates`. Base: `development` at `1a71ade`.
- Evidence: Production runs on UTC (8 hours behind Philippine time). Early-morning time-ins (e.g. Dec 10 at 7:55 AM PHT = Dec 9 at 11:55 PM UTC) were saved under the previous day's `work_date` because `store.py`, `cloud_store.py`, `payroll.py`, `employees.py`, and frontend screens used `date.today()`, server-local `datetime.now()`, or browser-local `new Date()`.

### Implementation

- Extended the shared Philippine time module `backend/app/clock.py` to use `ZoneInfo("Asia/Manila")` with a fixed UTC+8 fallback when `tzdata` is absent, and added `today_manila`, `today_manila_iso`, `now_manila_iso`, and `punch_date_mismatch`.
- Replaced all remaining `date.today()` and server-local `datetime.now()` calls across `store.py`, `cloud_store.py`, `routers/employees.py`, `services/payroll.py`, and `seed.py` (covering time-in/time-out, breaks, auto time-out, HR time-out correction, expiring past requests, leave checks, overtime validation, payroll default month, and timestamps).
- Added shared `MANILA_TIME_ZONE`, `manilaParts`, `manilaIsoDate`, and `manilaYear` helpers in `frontend/lib/format.ts`, and updated `formatClock`, `formatDateTime`, `isLateTimeIn`, `timeInOpensAt`, and `timeOutClosesAt` to evaluate in `Asia/Manila`.
- Updated frontend pages and API warmup (`lib/api.ts`, attendance, admin attendance, dashboards, employees absence calendar, notifications, requests, schedule/upcoming holidays, salary, reports, and profiles) so all on-screen dates, clocks, and date defaults match Philippine time.
- Ran a read-only audit on the `FSudoPay/FSudoLab` Supabase database (`(time_in AT TIME ZONE 'Asia/Manila')::date <> work_date`) and confirmed 0 mismatched rows in `attendance` (495 total, 18 with `time_in`) and 0 in `staff_attendance`.

### Files changed

- `backend/app/clock.py` — uses `ZoneInfo("Asia/Manila")` with UTC+8 fallback; adds `today_manila`, `today_manila_iso`, `now_manila_iso`, and `punch_date_mismatch`.
- `backend/app/store.py` and `backend/app/cloud_store.py` — route all work dates, punch/break/auto-out timestamps, expiring past requests, leave checks, and audit/notification timestamps through the `clock.py` Manila helpers.
- `backend/app/routers/employees.py` — validates HR overtime `work_date` against `today_manila()`.
- `backend/app/services/payroll.py` and `backend/app/seed.py` — compute `default_month()` and sample dates using `today_manila()`.
- `backend/tests/test_api.py` — adds `test_manila_work_date_during_utc_previous_day`, `test_manila_midnight_and_year_boundaries`, and `test_punch_date_mismatch_detects_utc_misdated_records`.
- `frontend/lib/format.ts` — adds `MANILA_TIME_ZONE`, `manilaParts`, `manilaIsoDate`, and `manilaYear`; evaluates clock formatting, late checks, and time-in/out windows in `Asia/Manila`.
- `frontend/lib/api.ts` — uses `manilaIsoDate()` and `manilaYear()` in workspace warmup.
- `frontend/app/attendance/page.tsx`, `frontend/app/admin/attendance/page.tsx`, `frontend/app/dashboard/page.tsx`, `frontend/app/admin/dashboard/page.tsx`, `frontend/app/admin/employees/page.tsx`, `frontend/app/admin/notifications/page.tsx`, `frontend/app/admin/requests/page.tsx`, `frontend/app/requests/page.tsx`, `frontend/app/my-schedule/page.tsx`, `frontend/app/admin/salary/page.tsx`, `frontend/app/salary-details/page.tsx`, `frontend/app/reports/page.tsx`, `frontend/app/profile/page.tsx`, and `frontend/app/admin/profile/page.tsx` — replace browser-local today/year/timestamp formatting with the shared `Asia/Manila` helpers.
- `docs/context-file-tickets.md` — records T-035 context.

### Verification

- Backend: `pytest -q` under `TZ=UTC` (72 passed, including 3 new T-035 tests).
- Frontend: `npx tsc --noEmit` and `npm run build` passed cleanly (25/25 routes).
- Browser (desktop `1280×800` and mobile `390×844`, local dev servers): verified Philippine date/clock display and date defaults on `/admin/dashboard`, `/admin/attendance`, `/dashboard`, and `/attendance` with zero console errors.
- Supabase read-only audit (`FSudoPay/FSudoLab`): 0 mismatched rows in `attendance` and `staff_attendance`.

### Pending

- Confirm production server timezone with DevOps/QA (fix is safe whether server is UTC or `Asia/Manila`).
- No existing Supabase rows need correction based on the read-only audit; PM sign-off only needed if a separate production project has older rows.

## T-036 — Lock Down User Roles and Account Links

- Priority: P1 - High (QA findings T-023a, N5, B2, B7, B6, B8). Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-036-Lock-Down-User-Roles-and-Account-Links`. Base: `development` at `5d6e657`.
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

- Backend: `pytest -q` — 78 passed (including 6 new T-036 tests covering all 6 acceptance criteria).
- Frontend: `npx tsc --noEmit` and `npm run build` passed cleanly (25/25 routes).
- Browser (desktop `1280×800` and mobile `390×844`, local dev servers): verified demo admin login, `/admin/dashboard`, and `/admin/employees` load cleanly with zero console errors.
- Supabase (`FSudoPay/FSudoLab`): executed `026_lockdown_roles_and_links.sql` in SQL Editor (verified `profiles_protect_role_and_link` trigger and `profiles_employee_id_unique` index live in Postgres) and disabled **Allow new users to sign up** under `Authentication -> Sign In / Providers -> User Signups` (persisted after reload).

### Pending

- None.

## T-033 — Block HR From Editing Their Own Salary

- Priority: High (QA B1). Type: Bug. Role: HR.
- Ticket branch: `bug/T-033---Block-HR-From-Editing-Their-Own-Salary`. Base: `development` at `1a71ade` (after PR #38), then merged with `development` at `bee226f` (after T-035 PR #39 and T-036 PR #40).
- Evidence: An HR user could open their own employee record and raise their own daily rate (₱800 → ₱1,500), and the server saved it with no other approval.

### Implementation

- The server refuses (403) pay changes on the caller's own employee record with "You can't change your own salary. Ask another HR user to make this change." (`store.OWN_SALARY_LOCKED`). Hiding the button is not the only guard, so a direct API call is refused too.
- Blocked on your own record: daily fee and work week in `PATCH /employees/{id}` (days outside the work week are paid as overtime), and the monthly total in `PATCH /payroll/{id}/{month}/total`. Sending the same daily fee or work week back is allowed, and a position-only change is still allowed.
- Every blocked attempt writes a `salary.self_change_blocked` audit record with the old value and the value tried. The audit write is best effort, like the others.
- Another HR user can still change that person's pay normally.
- Not blocked, with reasons: HR accounts cannot file or accept requests or overtime (both need the employee role), so HR cannot approve their own extra pay. The overtime rate is a company-wide setting, not a per-record field. Marking your own month paid does not change the amount, so it was left alone.
- UI: on your own profile the Employment information Edit button is hidden and the message shows; the work-week days are disabled with the message. On the payroll detail panel, Edit salary is replaced by the message for your own row.

### Files changed

- `backend/app/store.py` adds `OWN_SALARY_LOCKED` and `is_own_record`.
- `backend/app/routers/employees.py` adds `_block_own_pay_change` to `PATCH /employees/{id}`.
- `backend/app/routers/payroll.py` blocks the own-record total override.
- `backend/app/services/audit.py` adds `salary.self_change_blocked` and `own_salary_blocked`.
- `backend/tests/test_api.py` adds `test_hr_cannot_change_own_salary`.
- `frontend/lib/auth.tsx` exports `OWN_SALARY_LOCKED`.
- `frontend/app/admin/employees/page.tsx` hides Edit and disables the work week on your own record.
- `frontend/app/admin/page.tsx` hides Edit salary on your own payroll row.
- `frontend/app/admin/audit/page.tsx` adds the "Blocked own salary change" filter.

### Verification

- pytest after merging `bee226f`: 76 passed, 3 failed. The 3 failures (`test_updating_job_emails_the_employee`, `test_updating_daily_rate_notifies_hr`, `test_hr_can_override_month_total`) fail the same way on a clean `development` at `bee226f`: a "New employee added" notification sorts ahead of the one each test expects. They pass when run alone. Not caused by T-033.
- `test_hr_cannot_change_own_salary` uses `login_onboarded` (T-036 blocks API calls until the temporary password is changed). It creates two HR employees and checks that own fee, work week and total override get 403 by direct request with nothing saved, the audit record is written, an unchanged fee still saves, and the second HR can change both.
- `tsc --noEmit` passed. `next build` was not run.
- Browser: checked by the developer on localhost (two HR accounts with employee records). The demo admin has no employee record, so the block never applies to it.

### Pending

- PM: if the company has only one HR user, that person's pay can no longer be changed by anyone. Decide who approves HR salary changes.
- PM: should HR be blocked from marking their own month as paid too?

## T-032 — QA revision: Mark as reviewed for automatic time-outs

- Priority: P1 - High. Type: Bug. Role: HR.
- Branch: `bug/T-032-revision-auto-timeout`. Base: `development` at `fbf908b`.
- Evidence: QA found that a day flagged Needs review stays flagged forever once the month is paid, because HR can no longer correct the time out. QA asked for a "Mark as reviewed" option.

### Implementation

- New HR action `POST /attendance/{employee_id}/{work_date}/reviewed` clears `needs_review` and keeps the time out, breaks and pay as they are. It is allowed on a paid month, because nothing that is paid changes. It is refused with 409 if the day is already reviewed, 422 if the day has no time out, and 403 on HR's own record or for an employee. It writes an `attendance.time_out_reviewed` audit record.
- A paid month's breakdown shows today's review flag instead of the one saved in the snapshot, so the badge clears in Mark Paid too. Amounts still come from the snapshot.
- HR attendance page: the time out cell shows only the time and the Needs review badge. A new Action column after Worked has a filled "Review" button for a flagged day and an outline "Edit" button for other finished days (also on the phone cards). Review opens "Review time out", which has the time out field plus a "Mark as reviewed" box ("Time out is right, or the month is already paid?"). Days that are not flagged open "Correct time out". The dialog's title, text and buttons are centered, like the other modals.
- When HR picks another date, the time log shows a loading placeholder until that date's rows arrive. Before, the previous date's rows (and their Needs review badges) stayed on screen under the new date for a moment. If the new date fails to load, the error shows with no old rows. `SkeletonRows` in `ui.tsx` is now exported for this.

### Files changed

- `backend/app/store.py` adds `mark_time_out_reviewed`, `REVIEW_NOTHING_MESSAGE` and `ALREADY_REVIEWED_MESSAGE`.
- `backend/app/cloud_store.py` adds `mark_time_out_reviewed` for Supabase.
- `backend/app/routers/employees.py` adds the route.
- `backend/app/services/audit.py` adds `attendance.time_out_reviewed`.
- `backend/app/services/payroll.py` keeps today's review flag on a paid month's days.
- `backend/tests/test_api.py` adds `test_hr_marks_auto_timeout_reviewed_even_after_payment` and `test_hr_cannot_mark_their_own_time_out_reviewed`.
- `frontend/lib/api.ts` adds `api.markTimeOutReviewed`.
- `frontend/app/admin/attendance/page.tsx` adds the Action column, the Mark as reviewed box, and centers the dialog.
- `frontend/app/admin/audit/page.tsx` adds the "Marked a time out reviewed" filter.
- `frontend/components/ui.tsx` updates the Needs review badge tooltip.

### Verification

- pytest: 78 passed, 3 failed. The 3 failures (`test_updating_job_emails_the_employee`, `test_updating_daily_rate_notifies_hr`, `test_hr_can_override_month_total`) also fail on `development` without this change; they expect a newer notification than "New employee added". Not part of this ticket.
- `tsc --noEmit` passed.
- Browser (1440×900, local JSON copy, admin@fsudopay.demo): on a paid October day with an automatic 5:00 PM time out, Save time out was refused with the paid message, Mark as reviewed cleared the badge, and payroll stayed paid with the same total and no flag on that day.

### Pending

- No migration needed; it uses the `needs_review` column from migration 025.
- The 3 failing notification tests on `development` need a separate fix.

## T-034 — Fix Saving Errors After About 1,000 Records

- Priority: High (QA N12, N1, T-023b). Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/T-034---Fix-Saving-Errors-After-About-1,000-Records`. Base: `development` at `fbf908b` (after T-033, PR #41), then merged with `development` at `a1b2c85` (after the T-032 Mark as reviewed revision, PR #42).
- Evidence: New IDs were "highest ID + 1", read from a table query. Supabase returns at most 1,000 rows per request, so past 1,000 rows the real highest ID was missed and the new ID already existed. Two saves at the same moment could also pick the same ID. This hit notifications, requests, overtime, the audit log, job roles and employees. A failed notification after Mark Paid turned a saved payment into a server error, and audit records failed silently.

### Implementation

- Cause: every insert read the whole table to find the next ID, and whole-table reads stop at 1,000 rows (Auth `list_users` stops at 50 users per page).
- Migration `027_database_ids_and_audited_saves.sql` gives `employees`, `job_roles`, `notifications`, `employee_requests`, `hr_overtime_requests` and `audit_log` an `id` default from a sequence (for example `'n-' || nextval('public.notifications_id_seq')`). Each sequence starts after the highest number already used. The API now inserts without an ID and reads back the one the database chose (`CloudStore._insert_new`). Two saves at once always get different IDs.
- Before 027 runs, an insert with no ID default falls back to the highest ID across every row (paged) and logs a warning naming the migration, so nothing breaks in between.
- A pay change and its audit record save in one database transaction, through new functions: `update_employee_with_audit` (daily fee, work week, position, department), `set_month_total_with_audit`, `set_paid_with_audit` (Mark Paid) and `save_settings_with_audit` (overtime rate, company name, holidays). If either part fails, neither is saved. The routers build the audit rows before saving (`audit.employee_update_rows`, `payroll_status_row`, `payroll_total_row`, `settings_rows`) and pass them to the store. In local JSON mode the rows are written in the same save. If a function is missing (027 not run), the old two-step save runs and the audit write is logged on failure.
- Follow-up steps no longer turn a saved action into an error: a failed notification is logged (`Notification was not saved`), a failed standalone audit record is logged (`Audit record was not saved`), and the paid email and job change email are wrapped and logged.
- Every Supabase read that can return a whole table now pages through all rows (`CloudStore._all`, `_read_all`), ordered by a unique key so pages do not overlap: notifications, audit log, requests, overtime, approved overtime, the month list (all attendance), month payroll attendance, an employee's full attendance history, team attendance, employees, profiles, job roles, holidays, unpaid snapshots. Auth users are paged too (`_auth_users`), so email checks and account lookups work past 50 users. Reads limited to one employee's year, one day, or one month of one employee are left as they are (well under 1,000).
- Tests: three notification checks (`test_updating_job_emails_the_employee`, `test_updating_daily_rate_notifies_hr`, `test_hr_can_override_month_total`) assumed their notification was the newest. Tests that freeze the clock later in the day leave notifications with a later time, so these failed when the suite ran in the morning. They now look for the matching notification.

### Files changed

- `database/migrations/027_database_ids_and_audited_saves.sql` adds the sequences, ID defaults and the four `*_with_audit` functions (service role only).
- `database/README.md` and `database/SCHEMA.md` document 027.
- `backend/app/cloud_store.py` adds `_all`, `_read_all`, `_auth_users`, `_insert_new`, `_next_id`, `_rpc`; inserts without IDs; pages whole-table reads; saves pay changes through the functions; logs failed notifications and audit records.
- `backend/app/store.py` adds `audit_row` and `_append_audit`; `update_employee`, `set_paid`, `set_month_total` and `save_rates` take `audit` rows and save them in the same write.
- `backend/app/services/audit.py` adds row builders for employee edits, payroll status, payroll total and settings.
- `backend/app/routers/employees.py` and `backend/app/routers/payroll.py` pass audit rows into the save and log failed emails after a save.
- `backend/tests/test_cloud_store.py` (new) runs `CloudStore` against a fake Supabase that returns at most 1,000 rows per request, creates IDs like 027, rejects duplicate IDs, and runs the functions all-or-nothing.
- `backend/tests/test_api.py` adds `test_mark_paid_succeeds_when_the_paid_email_step_fails` and `test_salary_change_keeps_its_audit_record_past_1000_audit_rows`, and fixes the three time-of-day notification checks.

### Verification

- pytest: 91 passed on `fbf908b`, 93 passed after merging `a1b2c85`. `tsc --noEmit` passed. `test_cloud_store.py` covers: new notifications, requests, overtime and audit records save with 1,050 rows already in each table; lists return all 1,050 rows and a month found only after row 1,000; 20 notifications saved at the same moment get 20 different IDs; before 027 the fallback still finds the highest ID; a failed notification is logged and Mark Paid still saves its payment and audit record; a salary change saves its audit record past 1,000 audit rows; when the audit insert fails, the salary change is not saved either; a total on a paid month saves nothing; before 027 pay changes still save with their audit record; a login email is found past the first page of 1,200 users.
- The same `test_cloud_store.py` run against `development` at `fbf908b`: 10 of 10 failed (duplicate IDs, lists stopping at 1,000, users stopping at 50).
- Migration 027 was run on a throwaway local Postgres (PGlite 0.6.3, Postgres in WebAssembly) after migrations 001–026, with stand-ins for Supabase's `anon`, `authenticated`, `service_role` roles and `auth` schema. With 1,050 rows already in each table, 45 of 45 checks passed: 027 runs, and runs again safely; new IDs continue after the highest number (`n-1051`, `r-1051`, `ot-1051`, `a-1051`, next `e-` and `jr-`); 200 rows in one insert get 200 different IDs; each `*_with_audit` function saves the change and its audit row; a failing audit row rolls back the salary change; an inactive employee and a paid month save nothing; Mark Paid keeps the snapshot and total override; holidays are replaced without duplicates; only `service_role` can run the functions and use the sequences; audit rows still cannot be changed. It has not been run on Supabase.
- No UI changes, so no browser check. The local API (connected to the team Supabase, without 027) started and answered `/health`.

### Pending

- Run `027_database_ids_and_audited_saves.sql` in the Supabase SQL Editor when this is deployed, then check `select column_default from information_schema.columns where table_name = 'notifications' and column_name = 'id';` shows the sequence. Until it runs, the API uses the fallback paths and logs a warning.
- Deploy the API and run 027 together. If the old API keeps inserting its own IDs after 027 runs, a later database-made ID can collide once.
- QA: test with more than 1,000 rows of test data in notifications, requests, overtime and audit log on a test project, not production.

## T-033 — QA revision: another HR's daily fee showed the old amount after saving

- Priority: High (QA B1 re-test). Type: Bug. Role: HR.
- Ticket branch: `bug/T-033---Block-HR-From-Editing-Their-Own-Salary`. Base: `development` at `984d7b6` (after T-034, PR #43).
- Evidence: QA re-test (video `hr.mp4`, Dec 16): HR #1 changed HR #2 (Ellie Williams) from ₱800 to ₱900. "Employee saved" showed, but the profile still said ₱800. Own-rate blocking, the 403 on a direct request, the message and the blocked-attempt audit record all passed.

### Implementation

- Cause: the save did work. In Supabase Ellie's `employees.per_day_fee` was ₱900, and JJ, whose fee changes "failed" the same way on Dec 18, was ₱3,000. `CloudStore.get_employee` and `list_employees` merge today's attendance into the employee, and since the daily rate is locked per attendance day (017), that merge carried `attendance.per_day_fee` and replaced the employee's own daily fee. Anyone who had timed in that day showed the fee locked at time in, not the saved one. Ellie had timed in on Dec 16 at ₱800 and JJ on Dec 18 at ₱1,200. People with no attendance that day (Andrea Cruz, T-026) showed correctly, which is why it looked HR-only.
- The same stale read made every audit row for those edits start at "before ₱800" and stopped the "Employee updated" notification (old and new fee looked equal).
- Fix: `_without_day_fee` drops the locked fee from today's punch before it is merged into an employee. Today's earnings still use the locked fee (`today_punch` keeps it). Local JSON mode never merged the fee, so it was not affected.
- Not an HR rule problem: the T-033 own-record block is unchanged and still only applies to your own record.

### Files changed

- `backend/app/cloud_store.py` adds `_without_day_fee` and uses it in `list_employees` and `get_employee`.
- `backend/tests/test_cloud_store.py` adds `test_new_daily_fee_shows_even_after_timing_in_today`.

### Verification

- pytest: 94 passed. `tsc --noEmit` passed. The new test fails without the fix (shows ₱1,200 instead of ₱1,500) and passes with it: after timing in at ₱1,200, a change to ₱1,500 shows ₱1,500 in the save response, `get_employee` and `list_employees`, today's punch keeps ₱1,200, and the notification says "₱1,200.00 to ₱1,500.00".
- Supabase, read only: Ellie `e-21` is ₱900 with a ₱800 attendance on Dec 16; JJ `e-28` is ₱3,000 with a ₱1,200 attendance on Dec 18. Through the fixed store JJ reads ₱3,000 (the old merge read ₱1,200).
- Not re-checked in the browser with two HR logins.

### Pending

- QA: re-test HR #1 changing HR #2's daily fee on a day HR #2 has timed in. The new fee should show right after saving, and a notification should be added.
- Audit rows a-97 to a-105 for Ellie and a-126, a-127, a-129 for JJ show a wrong "before" amount (the locked attendance fee). They cannot be edited.
- Migration 027 (T-034) is still not run on Supabase, so saves use the fallback path.

## T-037 — Minor UI Revisions 2

- Priority: P2 - Medium. Type: Bug. Role: HR.
- Ticket branch: `bug/T-037-Minor-UI-Revisions-2`. Base: `development` at `9c2f176`.
- Evidence: On mobile, the HR Audit Log (`/admin/audit`) stacked filters awkwardly (`Search name` narrow above the pills, `Action` and `Date` vertically with inline labels), centered the `Activity` header, clipped the `What happened` column off the right side of the card via a `min-w-[44rem]` table, and had no pagination.

### Implementation

- Reordered and styled mobile filters on `/admin/audit`: `All | HR | Employees` pill toggle on top, full-width `Search name` input underneath, and a 2-column side-by-side grid for `Action` and `Date` with top-aligned labels (preserving the single-row filter bar on desktop `md:`).
- Left-aligned the `Activity (N)` card header and added a compact, viewport-fitting 3-column mobile layout (`WHEN` | `DONE BY` | `WHAT`) with a soft `bg-violet/10` header strip, 2-line `Asia/Manila` date/time (`splitAuditDateTime`), stacked name + role pill, and tappable rows that still open the `AuditDetail` dialog — eliminating horizontal overflow on phones while keeping the full 5-column table on `md:` and up.
- Added client-side pagination (`PAGE_SIZE = 10`) with a `Showing X–Y of N` footer and `<` / numbered / `>` page buttons, automatically resetting to page 1 when filters change.

### Files changed

- `frontend/app/admin/audit/page.tsx` — responsive filter layout, compact 3-column mobile Activity view with zero horizontal clipping, soft violet table header, and 10-per-page pagination footer.
- `docs/context-file-tickets.md` — adds the T-037 section.

### Verification

- Frontend: `npx tsc --noEmit` (0 errors) and `npm run build` (25/25 routes clean).
- Browser (desktop `1280×800` and mobile `390×844`, local dev servers, `admin@fsudopay.demo`): verified `/admin/audit` matches the UI Revisions 2 mobile layout with zero horizontal overflow, clean filter rows, 3-column `WHEN / DONE BY / WHAT` list, working detail modal, and pagination footer, and clean 5-column desktop table with zero console errors.

### Pending

- None.

## T-038 — Overtime From and To Times

- Priority: Medium. Type: Feature. Role: HR & Employee.
- Ticket branch: `feature/T-038-Overtime-From-and-To-Times`. Base: `development` at `9c2f176`.
- Evidence: HR's overtime request form only offered "Whole day" or "Half day" with no start/end times or total hours, while the employee overtime form used a native `<input type="time">` picker that accepted times outside 8:00 AM–10:00 PM and silently coerced morning `To` times into PM (`asAfternoon`).

### Implementation

- Added migration `database/migrations/028_hr_overtime_times.sql` adding `time_from` and `time_to` (`text not null default ''`) to `public.hr_overtime_requests` and relaxing `day_length` to allow `''` (default `''`) so older Whole day / Half day records stay readable.
- Added shared overtime time constants and helpers in `backend/app/clock.py`: `format_time_12h`, `format_overtime_window`, `shift_end_minutes`, and `validate_overtime_times` enforcing 8:00 AM–10:00 PM bounds, 30-minute steps, `To > From`, minimum 1-hour duration, start at or after shift end on work days (latest shift end across selected employees when HR picks multiple), and maximum 8 hours on rest days.
- Wired server-side validation into both `POST /overtime-requests` (HR) and `POST /me/requests` (employee) in `backend/app/routers/employees.py`, and updated `backend/app/schemas.py`, `backend/app/store.py`, `backend/app/cloud_store.py`, and `backend/app/services/audit.py` so `time_from`/`time_to` are persisted, 12-hour windows (`"6:00 PM to 9:00 PM"`) appear in notifications and audit logs, legacy Whole day / Half day records still display their original length, and accepted HR overtime requests control automatic time-out (capped at 10:00 PM) just like approved employee overtime requests.
- Created shared `frontend/components/overtime-time-fields.tsx` (`OvertimeTimeFields` + pure window/option/formatting helpers) and used it on both HR's overtime modal (`frontend/app/admin/requests/page.tsx`) and the employee's overtime form (`frontend/app/requests/page.tsx`): 12-hour 30-minute `From`/`To` dropdowns that filter to valid times per work day vs rest day (and latest shift end across multiple employees), clear invalid `To` selections when `From`/employee/date changes, display live total hours and max available hours, and remove `asAfternoon` so morning `To` times save as-is.
- Updated `frontend/lib/api.ts` and `frontend/app/admin/audit/page.tsx` to send/display `time_from`/`time_to` and 12-hour formatted overtime windows across HR lists/details, employee "From HR" and own requests, notifications, and audit log.

### Files changed

- `database/migrations/028_hr_overtime_times.sql` — adds `time_from`/`time_to` columns and allows empty `day_length` on `hr_overtime_requests`.
- `database/README.md` and `database/SCHEMA.md` — document migration `028`.
- `backend/app/clock.py` — adds overtime window constants, 12-hour formatting, shift-end lookup, and `validate_overtime_times`.
- `backend/app/schemas.py` — adds `time_from`/`time_to` to `HrOvertimeCreate` and `HrOvertimeOut`.
- `backend/app/routers/employees.py` — validates overtime windows on both HR and employee overtime endpoints.
- `backend/app/store.py` and `backend/app/cloud_store.py` — persist `time_from`/`time_to`, format 12-hour notifications, include accepted HR overtime in auto time-out/overtime lookups, and invalidate overtime/month cache on HR overtime decisions.
- `backend/app/services/audit.py` — formats 12-hour overtime windows in `overtime.sent` and `overtime.accepted`/`overtime.rejected` audit rows.
- `backend/tests/test_api.py` — updates existing overtime tests and adds T-038 tests for validation on both forms, multi-employee latest shift end, morning `To` preservation, 12-hour notifications/audit, accepted HR overtime auto time-out, and legacy Whole/Half day compatibility.
- `frontend/components/overtime-time-fields.tsx` — shared `From`/`To` 12-hour 30-min dropdown component and overtime formatting helpers.
- `frontend/lib/api.ts` — adds `time_from`/`time_to` to `HrOvertimeRecord` and `sendHrOvertime`.
- `frontend/app/admin/requests/page.tsx` — replaces Whole day / Half day with `OvertimeTimeFields` and renders 12-hour windows (with legacy fallback).
- `frontend/app/requests/page.tsx` — replaces `<input type="time">` with `OvertimeTimeFields`, removes `asAfternoon`, loads employee `work_days`, and renders 12-hour windows.
- `frontend/app/admin/audit/page.tsx` — formats overtime `hours`/`time_from`/`time_to`/`schedule` fields in 12-hour format.

### Verification

- `cd backend; pytest -q` — 97 passed, 0 failed.
- `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` — 0 TypeScript/lint errors, clean production build (25/25 routes).
- Ran `database/migrations/028_hr_overtime_times.sql` on Supabase (`FSudoPay/FSudoLab`) and verified `day_length`, `time_from`, and `time_to` columns (`text`, default `''::text`).
- Verified in browser at `http://localhost:3000` on desktop (`1280×800`) and mobile (`390×844`): HR modal (`/admin/requests`) and employee form (`/requests`) use identical 12-hour 30-min `From`/`To` dropdowns, work-day (`5:00 PM`–`9:00 PM`, `"Up to 5 hours available"`) and rest-day (`8:00 AM`–`9:00 PM`, `"Up to 8 hours available"`, `8:00 AM` caps `To` at `4:00 PM`, `3:00 PM` caps `To` at `10:00 PM`) rules work, changing `From` clears invalid `To`, live totals (`"3 hours"`, `"1.5 hours"`) update immediately, no horizontal overflow on mobile, zero console errors.

### Pending

- None.

## Half day requests choose morning or afternoon

- Priority: revision. Type: Feature. Role: Employee / HR.
- Ticket branch: `bug/revision-halday-timeout`. Base: `development` at `f8bb597`.
- Evidence: A Half Day request only stored the dates, so HR could not tell whether the employee would work the morning or the afternoon.

### Implementation

- The employee Half Day form shows one Morning or Afternoon dropdown for each day in the From and To range, in the same per-day cards used for overtime.
- The choice is stored on the existing `schedule` list as `period` (`morning` or `afternoon`). No new SQL column is needed.
- A half day with a missing day or a blank period is rejected with "Choose morning or afternoon for each half day".
- HR request details show Morning or Afternoon for each half day. Leave and the employee overtime From/To form are unchanged. Payroll math is unchanged.
- The HR overtime modal lets From start at 8:00 AM and To end at 10:00 PM, including on a work day or holiday. Employee overtime on a work day still starts at the shift end.
- The From and To lists are a short scrollable menu next to the field. They stay inside the window and do not stretch to the top of the screen.

### Files changed

- `backend/app/schemas.py` adds `period` to each schedule row and lets half-day rows omit the overtime times.
- `backend/app/clock.py` and `backend/app/routers/employees.py` let HR overtime start at 8:00 AM through 10:00 PM, and require morning or afternoon for every half day in the date range.
- `backend/app/store.py` and `backend/app/cloud_store.py` keep `period` when they read a saved schedule.
- `frontend/app/requests/page.tsx` adds the per-day dropdowns and shows the choice on confirm and details.
- `frontend/app/admin/requests/page.tsx` shows Morning or Afternoon on half-day rows and opens the HR overtime From list at 8:00 AM.
- `frontend/components/overtime-time-fields.tsx` replaces the native time selects with a short list that opens beside the field.
- `frontend/app/admin/audit/page.tsx` shows Morning or Afternoon on half-day rows.
- `frontend/lib/api.ts` and `frontend/lib/format.ts` add the period field and the Morning / Afternoon label.
- `backend/tests/test_api.py` rejects a half day with no period and keeps morning then afternoon on a two-day request.

### Verification

- pytest: 98 passed. `tsc --noEmit` passed.
- Browser, `localhost:3001`, live Supabase: Miguel chose Half Day from Dec 22 to Dec 23. Two Morning or Afternoon dropdowns appeared. He set Dec 22 to Morning and Dec 23 to Afternoon. The confirm dialog and his details showed those choices. HR opened the same pending request and saw "Dec 22, 2026: Morning" and "Dec 23, 2026: Afternoon". Overtime still showed the T-038 From and To dropdowns. That test request was then cancelled.
- Browser, `localhost:3000`, live Supabase: HR opened Request overtime for JJ on Dec 22, 2026. From started at 8:00 AM and ended at 9:00 PM. After choosing 8:00 AM, To ended at 10:00 PM. The request was not sent.
- Browser, `localhost:3000`, HR Request overtime: the From list opened just above the field on a short window, about 195px below the top of the screen, and stayed 192px tall with a scroll. Choosing 8:00 AM worked. The To list opened the same way and still ended at 10:00 PM. On a taller window the To list opened just below the field. The request was not sent.
- Browser, `localhost:3000`, employee Requests: Miguel opened Overtime for Dec 23, 2026. From still started at 5:00 PM. The list opened just above the field, about 178px below the top of the screen. Nothing was submitted.

### Pending

- None.

## Employee requests cannot overlap

- Priority: revision. Type: Bug. Role: Employee / HR.
- Ticket branch: `bug/revision-employee`. Base: `development` at `f8bb597`.
- Evidence: An employee could file overtime and half day, or leave and any other request, on the same date. A leave from Dec 25 to Dec 31 did not block another request on any of those days.

### Implementation

- A new employee request is rejected when any day in its range already has a pending or approved leave, overtime, or half day, or a pending or accepted HR overtime.
- The message names the first conflicting date: "You already have a request on YYYY-MM-DD."
- A rejected request does not block that day. A cancelled pending request is removed, so that day is free again.
- HR cannot send overtime to an employee who already has a request on that day. If every selected employee is blocked, the send is rejected. If only some are blocked, those employees are skipped.
- On the employee form, Submit Request opens the confirm dialog. If a date already has a request, that dialog names the date, shows the request already on file, and offers only OK. The new form values are not shown.

### Files changed

- `backend/app/routers/employees.py` checks the employee's existing requests before saving a new one, and skips HR overtime for an employee who already has a request that day.
- `backend/tests/test_api.py` covers a leave range blocking overtime inside it, HR overtime on that same day, a free day after the range, and a rejected leave no longer blocking.
- `frontend/app/requests/page.tsx` shows the conflict on the confirm step, before the employee can submit.

### Verification

- pytest: 98 passed.
- Browser, `localhost:3000`, live Supabase: Miguel filed Leave from Jan 11 to Jan 15, 2027. A Half Day on Jan 13, 2027 was blocked with "You already have a request on 2027-01-13." The half day was not saved. The test leave was then cancelled.
- Browser, same session: Miguel's Overtime on Dec 21, 2026 opened "You already have a request" with "You already have a request on December 21, 2026." and only OK. Dec 22, covered by the approved Half Day Dec 21–22, showed the same dialog for December 22. Dec 23 still opened "Submit this request?" with Cancel and Submit. That dialog was cancelled. My Requests stayed at 10. Typecheck passed.
- Browser, later: Miguel tried Leave on Dec 21, 2026 with reason "hehehehe". The dialog showed the request already on file: Half Day, December 21, 2026 – December 22, 2026, Approved, reason "medyo masakit paa". It did not show Leave or "hehehehe". A Leave on Dec 23 still showed the new form summary. That dialog was cancelled. My Requests stayed at 10. Typecheck passed.
- After merging `development` at `a81c897`: pytest 99 passed. Typecheck passed. Half Day on Dec 23, 2026 still showed Morning or Afternoon. Leave on Dec 21, 2026 still opened the existing Half Day dialog with only OK. Nothing new was submitted.

### Pending

- Merge commit is local until it is pushed. PR is not opened yet.

## Paid employees leave the payroll list, with a new breakdown after each payment

- Priority: revision. Type: Bug / Feature. Role: HR / Employee.
- Ticket branch: `bug/revision-oncepaid-newbreakdown`. Base: `development` at `a81c897`.
- Evidence: After HR marked an employee as paid, the employee's new time-ins kept adding to the paid salary for that month. A paid employee also stayed in the main payroll list.

### Implementation

- Each Mark as paid now saves a **payout**: the paid date, the amount, the days it covers, and a frozen breakdown. A month can have several payouts.
- Mark as paid pays every finished day in the month that no earlier payout covers. If nothing is unpaid, it returns 409 "Nothing to pay. Every finished day this month is already paid."
- Work after a payment becomes a new unpaid balance in the same month. The employee shows in Unpaid again, and HR can pay them again.
- Paid days are locked. Attendance on a paid day cannot be changed ("This day is already paid, so its attendance can't be changed."). Days after the payment can still be changed.
- Edit salary changes only the unpaid balance. The edited total is cleared when that balance is paid. With nothing unpaid it returns 409 "Nothing is unpaid this month, so there is no total to change."
- Paid payroll still cannot be marked unpaid.
- A month marked paid before this change counts as one payout with no paid date ("Date not recorded"). It covers the days in its snapshot, or the whole month if it has no snapshot.
- The payroll row keeps the whole-month figures (`total_salary`, `days_worked`) so the dashboard, reports and annual overview are unchanged. New fields: `paid_total`, `unpaid_total`, `last_paid_at`, `balance` (the unpaid part) and `payouts` (one entry per payment). `paid` is true only when there are payouts and nothing is unpaid.
- HR Payroll page: an Unpaid / Paid filter with counts.
  - Unpaid lists employees with unpaid days, with the unpaid days, amount and "Last paid" date. Mark as paid shows only the unpaid days and what was already paid this month. The success message shows the amount.
  - Paid lists one row per payment, newest first: employee, paid date, days and amount. View details opens the paid days with a navy Close button.
  - View details on an unpaid employee shows the unpaid days, Paid this month, and each payment this month.
- Employee Salary Details: the top cards keep the whole-month totals. After the first payment, the page shows "New breakdown" for work after the last payment, and a "Payment history" card with each paid date, amount and an expandable breakdown.
- Mark as paid waits for review. If any unpaid day still says "Needs review" (an automatic time-out), the modal disables Mark as paid, and the API returns 409 "Review the automatic time-outs on the Attendance page before marking this paid. (dates)". Clicking a Needs review badge opens `/admin/attendance?date=YYYY-MM-DD&review=<employee id>`. The Attendance page jumps to that date, opens the Review dialog for that employee, and shows a "Back to Payroll" button. Paid days are not blocked.
- Attendance tables: the time in has a fixed width, so every Late badge lines up in one column (employee History and HR time log).
- Employee Attendance History shows a shimmer while the year's records load, instead of "No time records" on a slow connection. Retry shows the shimmer again.
- Supabase: new `payouts` table and `record_payout_with_audit` function in migration 029. The function locks per employee and month, refuses a day already paid, clears the unpaid edited total, and writes the audit row in one transaction. Until 029 is run, Mark as paid falls back to the old whole-month paid flag and logs a warning.

### Files changed

- `database/migrations/029_payouts.sql`: new `payouts` table (IDs `p-N` from the database, service role only) and `record_payout_with_audit`. Needs 027.
- `backend/app/services/payroll.py`: splits each month into payouts and the unpaid balance, and combines them into the month row.
- `backend/app/store.py`: stores payouts in the local JSON file, `record_payout`, per-day paid lock, payouts in the month context and employee history, unpaid months based on uncovered days.
- `backend/app/cloud_store.py`: reads the `payouts` table, calls `record_payout_with_audit`, falls back before 029.
- `backend/app/routers/payroll.py`: Mark as paid records a payout of the unpaid balance; Edit salary works on the balance; paid and unpaid totals come from payouts.
- `backend/app/schemas.py`: `PayrollPart`, `PayrollPayout`, and the new `PayrollRow` fields.
- `backend/app/services/audit.py`: the paid audit row includes the amount and the paid days.
- `frontend/lib/api.ts`: types for the new fields and the Mark as paid response.
- `frontend/app/admin/page.tsx`: Unpaid / Paid filter, payment rows, payment details, balance-based Mark as paid and details.
- `frontend/app/salary-details/page.tsx`: New breakdown and Payment history.
- `frontend/app/admin/attendance/page.tsx`: opens the date and Review dialog from the Payroll link, with a Back to Payroll button. Late badges line up.
- `frontend/app/attendance/page.tsx`: History loader, and Late badges line up.
- `backend/tests/test_api.py` and `backend/tests/test_cloud_store.py`: work after payment, legacy paid months, overlap refusal, the pre-029 fallback, and Mark as paid blocked until automatic time-outs are reviewed.

### Verification

- pytest: 103 passed. `tsc --noEmit` passed.
- Browser, isolated copy, review block: Andrea had Dec 1 and Dec 2 unpaid, with Dec 2 flagged Needs review. The Mark as paid modal showed the warning and a disabled Mark as paid button. Clicking the Dec 2 badge opened Attendance on Dec 2 with Andrea's Review time out dialog already open. After Mark as reviewed and Back to Payroll, the badge was gone and Mark as paid was enabled.
- Browser, isolated copy (local JSON on port 8100, frontend on 3100, not Supabase): Miguel worked Dec 1 to 3 and Andrea Dec 1 to 2. HR marked Miguel paid ₱3,150.00. Miguel left Unpaid. Paid showed one row: Dec 22, 2026, 7:42 AM, 3 days, ₱3,150.00, and its details listed Dec 1 to 3.
- Miguel then worked Dec 7 and 8. He came back to Unpaid with 2 days, ₱2,100.00 and "Last paid Dec 22, 2026, 7:42 AM". The Paid card stayed ₱3,150.00 and Unpaid became ₱4,462.50. His details showed only Dec 7 and 8 as unpaid, plus the earlier payment.
- Miguel's Salary Details showed the month total ₱5,250.00 in the top cards, "New breakdown" ₱2,100.00 for work after the last payment, and Payment history with ₱3,150.00 paid on Dec 22 and its breakdown.

### Pending

- Back to Payroll opens the default payroll month, not the month HR was looking at before.
- Migration 029 was run on production Supabase on Dec 22, 2026 and verified: `to_regclass('public.payouts')` returned `payouts` and `record_payout_with_audit` exists (count 1).
- Months marked paid before this change with no snapshot still cover every day of that month until the T-031 snapshot backfill runs.
- A month marked paid before this change that later gets new work cannot have its total edited, because `set_month_total_with_audit` treats the month as locked.
- `/me/salaries` builds its context without overtime requests. This was already the case before this change.
- Committed on the branch. PR is not opened yet.

## T-038 — QA revision: align HR overtime schedule rules, expose shift_end, and show employee OT times in audit/notifications

- Priority: High (QA Failed). Type: Bug. Role: HR & Employee.
- Ticket branch: `bug/T-038-QA-Revision-Overtime-From-and-To-Times`. Base: `development` at `7723015`.
- Evidence: QA re-test on `development` failed T-038 after PR #47 (`bug/revision-halday-timeout`) added `fullDay` / `full_day` to HR overtime: HR's form always started at 8:00 AM and ignored the employee's schedule, the server skipped shift-end and 8-hour rest-day checks on HR requests, `shift_end` was not returned by employee/salary APIs, and employee overtime audit log summaries and HR notifications omitted the 12-hour time window.

### Implementation

- Removed `fullDay` from `OvertimeTimeFields` (`frontend/components/overtime-time-fields.tsx`, `frontend/app/admin/requests/page.tsx`) and `full_day` from `validate_overtime_times` (`backend/app/clock.py`, `backend/app/routers/employees.py`) so HR and employee overtime forms and server validation follow the exact same rules:
  - Work days: `From` starts at the employee's shift end (or latest shift end across selected work-day employees when HR picks multiple) through `9:00 PM`, `To` through `10:00 PM`.
  - Rest days and company holidays: `From` starts at `8:00 AM` through `9:00 PM`, `To` capped at `min(From + 8 hours, 10:00 PM)`.
- Added `shift_end_hhmm` (`backend/app/clock.py`) and exposed `shift_end` (default `"17:00"`) on `EmployeeOut` and `PayrollDetail` (`backend/app/schemas.py`, `backend/app/store.py`, `backend/app/cloud_store.py`, `backend/app/services/payroll.py`, `frontend/lib/api.ts`), and wired both `shift_end` and `holidays` into `<OvertimeTimeFields>` on HR (`/admin/requests`) and employee (`/requests`) pages.
- Added `format_request_overtime_windows` (`backend/app/clock.py`) and included the 12-hour overtime time window in employee OT `request.filed` audit summaries (`backend/app/services/audit.py`) and HR `"Request filed"` notifications (`backend/app/store.py`, `backend/app/cloud_store.py`).

### Files changed

- `backend/app/clock.py` — removes `full_day` bypass from `validate_overtime_times`; adds `shift_end_hhmm` and `format_request_overtime_windows`.
- `backend/app/routers/employees.py` — enforces shift-end, rest-day, and company-holiday overtime rules identically for both HR and employee endpoints.
- `backend/app/schemas.py` — adds `shift_end: str = "17:00"` to `EmployeeOut` and `PayrollDetail`.
- `backend/app/services/payroll.py` — includes `shift_end` in `compute_month`.
- `backend/app/store.py` and `backend/app/cloud_store.py` — include `shift_end` on serialized employees and append 12-hour OT time windows to `"Request filed"` HR notifications.
- `backend/app/services/audit.py` — includes 12-hour OT time windows in `request.filed` audit summaries.
- `backend/tests/test_api.py` — updates T-038 tests to verify HR work-day shift-end enforcement, HR/employee 8-hour rest-day and holiday caps, `shift_end` exposure on `/employees` and `/me/salaries`, and 12-hour OT windows in employee OT notifications and audit summaries.
- `frontend/components/overtime-time-fields.tsx` — removes `fullDay` prop and adds `holidays` support so holidays follow rest-day 8:00 AM / 8-hour rules.
- `frontend/lib/api.ts` — adds `shift_end?: string` to `Employee` and `PayrollDetail`.
- `frontend/app/admin/requests/page.tsx` — removes `fullDay` and passes `holidays` to `<OvertimeTimeFields>`.
- `frontend/app/requests/page.tsx` — loads `shift_end` and `holidays` and passes both to `<OvertimeTimeFields>`.
- `docs/context-file-tickets.md` — adds this T-038 QA revision section.

### Verification

- `cd backend; pytest -q` — 99 passed, 0 failed.
- `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` — 0 errors, clean production build (25/25 routes).
- Browser (`http://localhost:3000`, desktop `1280×800` & mobile `390×844`, zero console errors): verified HR modal (`/admin/requests`) starts `From` at `5:00 PM` with `"Up to 5 hours available"` on work day (`2026-12-23`), starts `From` at `8:00 AM` with `"Up to 8 hours available"` and caps `To` at `4:00 PM` on rest day (`2026-12-27`), and matches employee `/requests` identically with zero horizontal overflow on mobile.

### Pending

- None.

## T-033 / T-032 QA revision: overtime review, HR accepting overtime, rest-day pay

- Priority: revision. Type: Bug. Role: HR / Employee.
- Ticket branch: `bug/revision-on-T033`. Base: `development` at `cb28224` (after PR #50).
- Evidence: QA list.
  - Approved OT after an automatic time-out was in payroll before HR reviewed it (Annie, Dec 17: auto out at 7:00 PM, "Needs review", 2 hours OT already counted).
  - HR accounts could not accept OT that another HR sent them.
  - The paid total still changed (Annie: paid, then Dec 21 added).
  - Rest-day work was paid for the whole shift, not just the approved OT hours (OT 3:00-5:00 PM, time in 1:00 PM paid 4 hours instead of 2).

### Implementation

- Needs review: while a day is flagged `needs_review` (automatic time-out), nothing after 5:00 PM is paid that day (`payable_ot_windows`). Workday and holiday overtime is 0 until HR reviews it, and a rest day pays only its approved time before 5:00 PM. After Mark as reviewed or a corrected time out, the approved hours are paid. Mark as paid was already blocked while a day needs review (PR #49).
- Rest days: pay only the time inside an approved overtime request for that day (`rest_day_hours`), minus breaks and the lunch hour. A rest day with no approved overtime pays nothing. `approved_overtime_windows` now keeps approved time from 8:00 AM (it used to start at 5:00 PM), so a rest-day request like 3:00-5:00 PM counts. Workday overtime still counts only after 5:00 PM, and the automatic time-out is never earlier than 5:00 PM (`approved_overtime_close`).
- HR accepting overtime: any account with an employee record can list and answer overtime sent to it (`/me/overtime-requests`), HR included. HR cannot send overtime to themselves: 403 "You can't send overtime to yourself. Ask another HR user to send it.", and their own name is not in the Request overtime list. HR still cannot file their own leave, overtime or half day.
- HR Requests page: a "Sent to me" tab (only for HR with an employee record) lists overtime sent to them, with Review, Accept and Reject (with a reason). The Requests badge in the sidebar also counts pending overtime sent to them.
- Paid total changing: already fixed by PR #49 (payouts). A payment is frozen, and new days go to a new unpaid balance. No change here, QA should re-test.

### Files changed

- `backend/app/clock.py`: `payable_ot_windows`, `rest_day_hours`, approved windows from 8:00 AM, auto time-out never before 5:00 PM; `day_earnings` uses rest-day hours.
- `backend/app/services/payroll.py`: rest-day pay uses approved hours only; rules note updated.
- `backend/app/routers/employees.py`: HR can answer overtime sent to them; HR cannot send overtime to themselves.
- `backend/tests/test_api.py`: rest day pays only approved hours (QA example), overtime waits for review, morning overtime does not move the time-out, HR answers overtime from another HR but cannot send it to themselves; two rest-day tests now add an approved overtime request.
- `frontend/app/admin/requests/page.tsx`: "Sent to me" tab; own name removed from the Request overtime list.
- `frontend/components/app-shell.tsx`: HR Requests badge counts pending overtime sent to them.

### Verification

- pytest: 108 passed. `tsc --noEmit` passed.
- Browser, isolated copy (local JSON on port 8100, frontend on 3100, not Supabase): the admin sent overtime on Dec 29, 2026, 5:00-7:00 PM to a new HR account (Rina Test HR). Rina's Requests badge showed 1. The "Sent to me" tab listed it as Pending. Review, Accept and the confirm dialog worked; it showed Accepted and the badge cleared. In Request overtime, searching "Rina" showed "No employees match this search."
- Payroll rules were checked by tests, not in the browser.

### Pending

- Rest-day work with no approved overtime now pays nothing. Unpaid months are recalculated with this rule; paid payments stay frozen.
- QA to re-test the paid total change (fixed by PR #49).
- An approved Half Day still blocks Time in for the whole day (found Dec 22). Not fixed here.
- Not committed, pushed, or opened as a PR.

## T-039 — Payday Settings

- Priority: High. Type: Feature. Role: HR & Employee.
- Ticket branch: `feature/T-039-Payday-Settings`. Base: `development` at `c6a5dcf`.
- Evidence: Payroll was strictly monthly with no configurable payday frequency, no per-period payment splitting, no Upcoming/Due/Overdue due-status indicators, no older-unpaid-period alerts, and no next-payday visibility for employees.

### Implementation

- Added migration `database/migrations/030_payday_settings.sql` adding `payday_frequency` (`'15'` | `'30'`), `payday_effective_from`, and `payday_history` (`jsonb`) on `company_settings`, optional `period_key`/`period_start`/`period_end` on `payouts`, and `public.period_totals` (with `work_dates` snapshot at edit time so new work added before payment drops the edited total automatically).
- Created `backend/app/services/pay_periods.py` using Philippine time (`Asia/Manila`) for all period boundaries (28/29/30/31-day months), `1st–15th` (payday 16th) / `16th–month end` (payday 1st) for 15-day schedules, whole-month (payday 1st of next month) for 30-day schedules, 1st-of-next-month start dates (`next_month_first`), historical schedule resolution (earlier months/payments/overrides stay unchanged), and `Upcoming` / `Due` / `Overdue` status calculation.
- Updated `backend/app/store.py`, `backend/app/cloud_store.py`, `backend/app/schemas.py`, `backend/app/services/payroll.py`, `backend/app/services/audit.py`, `backend/app/services/mail.py`, `backend/app/routers/employees.py`, and `backend/app/routers/payroll.py`:
  - `PATCH /settings` (HR only) accepts `"15"` or `"30"` only, starts on the 1st of next month, and audits old/new `payday_frequency` and `payday_effective_from`.
  - Added `GET /payroll/periods` (admin) and `GET /me/next-payday` (employee).
  - Updated `GET /payroll`, `GET /payroll/{employee_id}`, `PATCH /payroll/{employee_id}/{month}/paid`, and `PATCH /payroll/{employee_id}/{month}/total` to accept optional `period`:
    - Pays only finished, unpaid days in the selected period; rejects periods that haven't started (`422`); allows early payment; checks `needs_review` only inside that period; prevents double payment across all payouts/schedule changes; includes `period_label` in payment emails and audit rows; returns `older_unpaid` periods with unpaid balances.
    - Per-period edited totals apply to one period only and drop automatically (`override_dropped: true`) when new finished work is added before payment.
    - Monthly reports (`GET /payroll?month=YYYY-MM` without `period`) continue summing all payouts + all unpaid balances in the month.
- Updated HR Salary (`frontend/app/admin/salary/page.tsx`) to add the `Payday` card beside `Overtime rate` and `Holidays` (pre-selecting Every 15 days, showing the Philippine labor law note when Every 30 days is picked without blocking save, and previewing start date, first period, and first payday before saving).
- Updated HR Payroll (`frontend/app/admin/page.tsx`) with pay period selector pills, `Upcoming` / `Due` / `Overdue` badges, older unpaid periods notice with jump links, Mark as paid period details + early-payment warning + not-started guard, per-period Edit salary with dropped-override notice, and period labels on Paid rows.
- Updated Employee Dashboard (`frontend/app/dashboard/page.tsx`) and Salary Details (`frontend/app/salary-details/page.tsx`) to show the Next payday card (payday date, period covered, unpaid so far) and period labels on Payment history items.

### Files changed

- `database/migrations/030_payday_settings.sql` — adds payday schedule columns, payout period columns, and `period_totals` table.
- `database/README.md` — documents migrations `029` and `030`.
- `backend/app/services/pay_periods.py` — pure Asia/Manila pay-period calculation and schedule-history engine.
- `backend/app/schemas.py` — adds payday settings, period summary, older unpaid, override_dropped, payout period fields, and `NextPaydayOut`.
- `backend/app/store.py` and `backend/app/cloud_store.py` — persist payday schedule settings, per-period `period_totals`, and payout period metadata.
- `backend/app/services/payroll.py` — adds `compute_period`, per-period override resolution/drop-on-new-work, and month summation across periods.
- `backend/app/services/audit.py` — audits payday settings changes and includes period labels on payroll paid/total rows.
- `backend/app/services/mail.py` — shows pay period covered in the payment confirmation email.
- `backend/app/routers/employees.py` — validates and saves `payday_frequency` on `PATCH /settings`.
- `backend/app/routers/payroll.py` — adds `/payroll/periods` and `/me/next-payday`, and wires period-scoped summary, detail, Mark as paid, and Edit salary.
- `backend/tests/test_api.py` — adds T-039 tests covering validation/auth/audit, 28/29/30/31-day months, period splitting, Upcoming/Due/Overdue, not-started block, early pay, period-scoped auto time-out review, older unpaid notice, per-period edited totals & drop-on-new-work, monthly report totals, email period labels, and `/me/next-payday`.
- `frontend/lib/api.ts` — mirrors new types and period-aware API calls.
- `frontend/app/admin/salary/page.tsx` — adds Payday setting card and modal with legal note and schedule preview.
- `frontend/app/admin/page.tsx` — adds period selector, due badges, older unpaid notice, early-pay warning, not-started guard, and period-scoped Edit salary.
- `frontend/app/dashboard/page.tsx` and `frontend/app/salary-details/page.tsx` — add Next payday card and period labels on payment history.
- `frontend/app/admin/audit/page.tsx` — adds audit field labels for payday schedule and pay period.
- `docs/context-file-tickets.md` — adds this T-039 section.

### Verification

- `cd backend; pytest -q` — 111 passed, 0 failed.
- `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` — 0 errors, clean production build (25/25 routes).
- Ran `database/migrations/030_payday_settings.sql` on Supabase (`FSudoPay/FSudoLab`) and verified all 11 new columns across `company_settings`, `payouts`, and `period_totals`.
- Verified in browser at `http://localhost:3000` on desktop (`1280×800`) and mobile (`390×844`): HR `/admin/salary` shows `Overtime rate`, `Holidays`, and `Payday` side by side; Payday modal defaults to `Every 15 days` with accurate next-month preview, displays the exact legal note on `Every 30 days` without blocking save; HR `/admin` and employee `/dashboard` + `/salary-details` load with zero console errors and zero horizontal overflow on mobile.

### Pending

- None.

## T-038 — QA revision 2: rest-day auto time-out follows approved OT end time

- Priority: High (QA Failed). Type: Bug. Role: Employee & HR.
- Ticket branch: `bug/T-038-Rest-Day-Auto-Timeout-Follows-OT-End`. Base: `development` at `7090a22`.
- Evidence: On a rest day (Tuesday Dec 22), an employee accepted an HR overtime request for 2:00 PM–3:00 PM and timed in at 1:43 PM. Past 3:00 PM (3:17 PM after refresh), the employee was still timed in because `approved_overtime_close()` always clamped the close time to `max(ot_end, 5:00 PM)`.

### Implementation

- Added `rest_day: bool = False` to `approved_overtime_close()` in `backend/app/clock.py`: on a workday it keeps `max(ot_end, 5:00 PM)` so morning OT never shortens a regular shift, while on a rest day (no regular shift) it returns `windows[-1][1]` (the approved OT `To` time, capped at 10:00 PM).
- Passed `rest_day` from `backend/app/store.py` (`_auto_close_at`, `time_in_block`) and `backend/app/cloud_store.py` (`_persist_auto_out`, `_auto_close_today`, `_load_month`) based on each employee's `work_days`.
- Added unit and end-to-end API test `test_t038_rest_day_hr_overtime_auto_timeout_before_5pm` in `backend/tests/test_api.py` reproducing the exact QA scenario (rest day, HR OT 2:00–3:00 PM, time in 1:43 PM, still in at 2:55 PM, auto-timed out at 3:00 PM by 3:17 PM).

### Files changed

- `backend/app/clock.py` — adds `rest_day` parameter to `approved_overtime_close`.
- `backend/app/store.py` — passes `rest_day` in `_auto_close_at` and `time_in_block`.
- `backend/app/cloud_store.py` — looks up employee `work_days` and passes `rest_day` into `_persist_auto_out` across `_auto_close_today` and `_load_month`.
- `backend/tests/test_api.py` — adds rest-day auto time-out coverage for OT ending before 5:00 PM.
- `docs/context-file-tickets.md` — adds this T-038 QA revision 2 section.

### Verification

- `cd backend; pytest -q` — 112 passed, 0 failed.

### Pending

- None.

