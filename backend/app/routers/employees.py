import logging
from datetime import date, timedelta
from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import auth, store
from ..clock import shift_end_minutes, today_manila, validate_overtime_times
from ..services import audit, mail, pay_periods
from ..schemas import (
    EmployeeCreate,
    EmployeeInactive,
    EmployeeOut,
    EmployeeUpdate,
    JobRoleCreate,
    JobRoleOut,
    JobRoleUpdate,
    EmployeeRequestCreate,
    EmployeeRequestOut,
    EmployeeRequestStatusUpdate,
    HrOvertimeBatch,
    HrOvertimeCreate,
    HrOvertimeOut,
    HrOvertimeStatusUpdate,
    AttendanceRow,
    NotificationOut,
    AuditOut,
    SettingsOut,
    SettingsUpdate,
    TimeLog,
    TimeOutCorrection,
    TimePunch,
)

REQUEST_TYPES = {"leave", "overtime", "half-day"}
REQUEST_STATUSES = {"approved", "rejected"}

router = APIRouter(tags=["employees"])
logger = logging.getLogger(__name__)


def _people_for_audit() -> list[dict] | None:
    try:
        return store.list_employees(include_deleted=True)
    except Exception:
        return None


def _send_status_mail(email: str, send: Callable[[], object]) -> None:
    """The status is already saved. A failed notice must not fail the request."""
    if not email.strip():
        return
    try:
        send()
    except Exception:
        return


def _saved_punch(punch: dict | None | bool | str) -> dict:
    if punch is None:
        raise HTTPException(404, "Employee not found")
    if punch is False:
        raise HTTPException(409, "Time in first")
    if isinstance(punch, str):
        raise HTTPException(409, punch)
    return punch


def _with_leave(user: dict, punch: dict) -> dict:
    employee_id = user.get("employee_id")
    row = dict(punch)
    row["on_leave"] = bool(employee_id) and str(employee_id) in store.on_leave_employee_ids()
    return row


def _track(user: dict, employee_call, staff_call):
    """Employees punch on their record. HR punches on the account."""
    try:
        if user.get("employee_id"):
            return employee_call(user["employee_id"])
        if user.get("role") == "admin":
            return staff_call(user["id"])
    except store.TimeTrackingNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    raise HTTPException(403, "This account has no employee record")


@router.get("/attendance", response_model=list[AttendanceRow])
def team_attendance(
    day: str = Query(..., alias="date", pattern=r"^\d{4}-\d{2}-\d{2}$"),
    _: dict = Depends(auth.require_admin),
) -> list[dict]:
    try:
        return store.team_attendance(day)
    except store.TimeTrackingNotReady as exc:
        raise HTTPException(503, str(exc)) from exc


@router.patch("/attendance/{employee_id}/{work_date}/time-out", response_model=AttendanceRow)
def correct_time_out(
    employee_id: str,
    work_date: str,
    body: TimeOutCorrection,
    user: dict = Depends(auth.require_admin),
) -> dict:
    """HR sets the real time out on a day, for example after an automatic time-out."""
    try:
        date.fromisoformat(work_date)
    except ValueError as exc:
        raise HTTPException(422, "Use a date like 2026-12-15.") from exc
    if user.get("employee_id") and str(user["employee_id"]) == employee_id:
        raise HTTPException(403, "Another HR account has to correct your own time out.")
    try:
        result = store.correct_time_out(employee_id, work_date, body.time_out)
    except store.TimeTrackingNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if result is None:
        raise HTTPException(404, "Employee not found")
    if isinstance(result, str):
        raise HTTPException(409 if result == store.ATTENDANCE_PAID_MESSAGE else 422, result)
    audit.time_out_corrected(user, result["row"], result["before"])
    return result["row"]


@router.post("/attendance/{employee_id}/{work_date}/reviewed", response_model=AttendanceRow)
def mark_time_out_reviewed(
    employee_id: str,
    work_date: str,
    user: dict = Depends(auth.require_admin),
) -> dict:
    """HR confirms an automatic time out was checked. The time and pay stay the same, so a paid month is allowed."""
    try:
        date.fromisoformat(work_date)
    except ValueError as exc:
        raise HTTPException(422, "Use a date like 2026-12-15.") from exc
    if user.get("employee_id") and str(user["employee_id"]) == employee_id:
        raise HTTPException(403, "Another HR account has to review your own time out.")
    try:
        result = store.mark_time_out_reviewed(employee_id, work_date)
    except store.TimeTrackingNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if result is None:
        raise HTTPException(404, "Employee not found")
    if isinstance(result, str):
        raise HTTPException(409 if result == store.ALREADY_REVIEWED_MESSAGE else 422, result)
    audit.time_out_reviewed(user, result)
    return result


@router.get("/me/time/history", response_model=list[TimeLog])
def my_time_history(
    year: int = Query(..., ge=2000, le=2100),
    user: dict = Depends(auth.current_user),
) -> list[dict]:
    rows = _track(user, lambda employee_id: store.time_history(employee_id, year), lambda user_id: store.staff_history(user_id, year))
    if rows is None:
        raise HTTPException(404, "Account not found")
    return rows


@router.get("/me/time", response_model=TimePunch)
def my_time(user: dict = Depends(auth.current_user)) -> dict:
    punch = _track(user, store.today_punch, store.staff_today)
    if punch is None:
        raise HTTPException(404, "Account not found")
    return _with_leave(user, punch)


@router.post("/me/time-in", response_model=TimePunch)
def clock_in(user: dict = Depends(auth.current_user)) -> dict:
    punch = _track(user, store.today_punch, store.staff_today)
    if punch is None:
        raise HTTPException(404, "Account not found")
    if punch.get("time_in"):
        return _with_leave(user, punch)
    employee_id = user.get("employee_id")
    if employee_id and str(employee_id) in store.on_leave_employee_ids():
        raise HTTPException(409, store.TIME_IN_ON_LEAVE_MESSAGE)
    if store.time_in_too_early():
        raise HTTPException(422, store.TIME_IN_OPENS_MESSAGE)
    if store.time_window_closed():
        raise HTTPException(422, store.TIME_WINDOW_CLOSED_MESSAGE)
    blocked = store.time_in_block(str(employee_id) if employee_id else None)
    if blocked:
        raise HTTPException(422, blocked)
    return _with_leave(user, _saved_punch(_track(user, store.time_in, store.staff_time_in)))


@router.post("/me/break", response_model=TimePunch)
def clock_break(user: dict = Depends(auth.current_user)) -> dict:
    return _saved_punch(_track(user, store.start_break, store.staff_start_break))


@router.post("/me/back", response_model=TimePunch)
def clock_back(user: dict = Depends(auth.current_user)) -> dict:
    return _saved_punch(_track(user, store.end_break, store.staff_end_break))


@router.post("/me/time-out", response_model=TimePunch)
def clock_out(user: dict = Depends(auth.current_user)) -> dict:
    if store.time_window_closed():
        punch = _track(user, store.today_punch, store.staff_today)
        if punch is None:
            raise HTTPException(404, "Account not found")
        if not punch.get("time_in"):
            raise HTTPException(409, "Time in first")
        if punch.get("time_out"):
            return punch
        raise HTTPException(422, store.TIME_WINDOW_CLOSED_MESSAGE)
    return _saved_punch(_track(user, store.time_out, store.staff_time_out))


@router.get("/job-roles", response_model=list[JobRoleOut])
def list_job_roles(_: dict = Depends(auth.require_admin)) -> list[dict]:
    try:
        return store.list_job_roles()
    except store.RolesNotReady as exc:
        raise HTTPException(503, str(exc)) from exc


@router.post("/job-roles", response_model=JobRoleOut, status_code=201)
def create_job_role(body: JobRoleCreate, _: dict = Depends(auth.require_admin)) -> dict:
    try:
        created = store.add_job_role(body.title, body.per_day_fee, body.work_days)
    except store.RolesNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if isinstance(created, str):
        raise HTTPException(409 if "already" in created.lower() else 422, created)
    return created


@router.patch("/job-roles/{role_id}", response_model=JobRoleOut)
def patch_job_role(role_id: str, body: JobRoleUpdate, user: dict = Depends(auth.require_admin)) -> dict:
    if body.title is None and body.per_day_fee is None and body.work_days is None:
        raise HTTPException(422, "Nothing to update")
    before_people = _people_for_audit() if body.title else None
    try:
        updated = store.update_job_role(role_id, title=body.title, per_day_fee=body.per_day_fee, work_days=body.work_days)
    except store.RolesNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if updated == "Job not found":
        raise HTTPException(404, updated)
    if isinstance(updated, str):
        raise HTTPException(422, updated)
    if before_people is not None:
        after_people = _people_for_audit()
        if after_people is not None:
            audit.employees_compared(user, before_people, after_people)
    return updated


@router.delete("/job-roles/{role_id}", status_code=204)
def delete_job_role(role_id: str, _: dict = Depends(auth.require_admin)) -> None:
    try:
        error = store.remove_job_role(role_id)
    except store.RolesNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if error == "Job not found":
        raise HTTPException(404, error)
    if error:
        raise HTTPException(409, error)


@router.get("/employees", response_model=list[EmployeeOut])
def list_employees(
    removed: bool = Query(default=False),
    status: str | None = Query(default=None),
    _: dict = Depends(auth.require_admin),
) -> list[dict]:
    kind = (status or "").strip().lower()
    if removed and not kind:
        kind = "inactive"
    if not kind:
        kind = "active"
    if kind not in {"active", "inactive", "on_leave"}:
        raise HTTPException(422, "status must be active, inactive, or on_leave")
    on_leave = store.on_leave_employee_ids()
    if kind == "inactive":
        people = store.list_employees(include_deleted=True)
        return [
            store.with_employment_status(employee, on_leave)
            for employee in people
            if str(employee.get("deleted_at") or "").strip()
        ]
    people = store.list_employees()
    if kind == "on_leave":
        return [
            store.with_employment_status(employee, on_leave)
            for employee in people
            if employee["id"] in on_leave
        ]
    return [
        store.with_employment_status(employee, on_leave)
        for employee in people
        if employee["id"] not in on_leave
    ]


@router.post("/employees", response_model=EmployeeOut, status_code=201)
def create_employee(body: EmployeeCreate, user: dict = Depends(auth.require_admin)) -> dict:
    email = body.email.strip().lower()
    local, separator, domain = email.partition("@")
    if not local or separator != "@" or domain != "gmail.com" or any(ch.isspace() for ch in local):
        raise HTTPException(422, "Email must end with @gmail.com")
    if not body.work_days or any(day < 0 or day > 6 for day in body.work_days):
        raise HTTPException(422, "work_days must contain values from 0 (Mon) to 6 (Sun)")
    created = store.add_employee(
        name=body.name,
        position=body.position,
        department=body.department,
        per_day_fee=body.per_day_fee,
        email=body.email,
        password=body.password,
        work_days=body.work_days,
    )
    if created is None:
        raise HTTPException(409, "That email is already used")
    created["invite_sent"] = mail.send_welcome(
        name=created["name"],
        email=email,
        position=created["position"],
        per_day_fee=float(created["per_day_fee"]),
        password=body.password,
        work_days=list(created.get("work_days") or body.work_days),
        company_name=str(store.get_settings().get("company_name") or "FSudoLab"),
    )
    audit.employee_added(user, created)
    return created


@router.post("/employees/{employee_id}/inactive", status_code=204)
def set_employee_inactive(
    employee_id: str,
    body: EmployeeInactive,
    user: dict = Depends(auth.require_admin),
) -> None:
    reason = body.reason.strip()
    notes = body.notes.strip()
    if reason not in store.INACTIVE_REASONS:
        raise HTTPException(422, "Choose a separation reason.")
    if reason == "Other" and not notes:
        raise HTTPException(422, "Add notes for Other.")
    current = store.get_employee(employee_id)
    if current is None or str(current.get("deleted_at") or "").strip():
        raise HTTPException(404, "Employee not found")
    if user.get("employee_id") and str(user.get("employee_id")) == employee_id:
        raise HTTPException(409, store.OWN_ACCOUNT_STAYS_ACTIVE)
    if store.unpaid_payroll_months(employee_id):
        raise HTTPException(409, store.UNPAID_REMOVE_MESSAGE)
    try:
        removed = store.remove_employee(employee_id, reason=reason, notes=notes)
    except store.EmployeeDeleteNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if not removed:
        raise HTTPException(404, "Employee not found")
    email = str(current.get("email") or "").strip() or store.login_email_for_employee(employee_id)
    current["email"] = email
    audit.employee_inactive(user, current, reason, notes)
    _send_status_mail(
        email,
        lambda: mail.send_inactive(
            name=str(current.get("name") or ""),
            email=email,
            reason=reason,
            notes=notes,
            company_name=str(store.get_settings().get("company_name") or "FSudoLab"),
        ),
    )


@router.post("/employees/{employee_id}/active", status_code=204)
def set_employee_active(employee_id: str, user: dict = Depends(auth.require_admin)) -> None:
    current = store.get_employee(employee_id)
    if current is None or not str(current.get("deleted_at") or "").strip():
        raise HTTPException(404, "Employee not found")
    try:
        restored = store.restore_employee(employee_id)
    except store.EmployeeDeleteNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if not restored:
        raise HTTPException(404, "Employee not found")
    email = str(current.get("email") or "").strip() or store.login_email_for_employee(employee_id)
    current["email"] = email
    audit.employee_restored(user, current)
    _send_status_mail(
        email,
        lambda: mail.send_active(
            name=str(current.get("name") or ""),
            email=email,
            company_name=str(store.get_settings().get("company_name") or "FSudoLab"),
        ),
    )


@router.patch("/employees/{employee_id}", response_model=EmployeeOut)
def update_employee(
    employee_id: str,
    body: EmployeeUpdate,
    user: dict = Depends(auth.require_admin),
) -> dict:
    if body.work_days is not None:
        if not body.work_days or any(d < 0 or d > 6 for d in body.work_days):
            raise HTTPException(422, "work_days must contain values from 0 (Mon) to 6 (Sun)")
    current = store.get_employee(employee_id)
    if current is None or str(current.get("deleted_at") or "").strip():
        raise HTTPException(404, "Employee not found")
    if store.is_own_record(user, employee_id):
        _block_own_pay_change(user, current, body)
    if (
        body.position is not None
        and store.is_human_resources_job(str(current.get("position") or ""))
        and not store.is_human_resources_job(body.position)
        and store.active_human_resources_count() <= 1
    ):
        raise HTTPException(409, store.LAST_HUMAN_RESOURCES_MESSAGE)
    expected = dict(current)
    if body.per_day_fee is not None:
        expected["per_day_fee"] = body.per_day_fee
    if body.work_days is not None:
        expected["work_days"] = sorted(set(body.work_days))
    if body.position is not None:
        expected["position"] = body.position.strip()
    if body.department is not None:
        expected["department"] = body.department.strip()
    updated = store.update_employee(
        employee_id,
        per_day_fee=body.per_day_fee,
        work_days=body.work_days,
        position=body.position,
        department=body.department,
        audit=audit.employee_update_rows(user, current, expected),
    )
    if updated is None:
        raise HTTPException(404, "Employee not found")
    try:
        _email_job_changes(current, updated)
    except Exception:
        logger.exception("Job change email was not sent for %s", employee_id)
    return updated


def _block_own_pay_change(user: dict, current: dict, body: EmployeeUpdate) -> None:
    before: dict = {}
    attempted: dict = {}
    old_fee = round(float(current.get("per_day_fee") or 0), 2)
    if body.per_day_fee is not None and round(float(body.per_day_fee), 2) != old_fee:
        before["per_day_fee"] = old_fee
        attempted["per_day_fee"] = round(float(body.per_day_fee), 2)
    old_days = sorted({int(day) for day in current.get("work_days") or []})
    if body.work_days is not None and sorted(set(body.work_days)) != old_days:
        before["work_days"] = old_days
        attempted["work_days"] = sorted(set(body.work_days))
    if not attempted:
        return
    audit.own_salary_blocked(user, current, before, attempted)
    raise HTTPException(403, store.OWN_SALARY_LOCKED)


def _email_job_changes(before: dict, after: dict) -> None:
    old_title = str(before.get("position") or "").strip() or "—"
    new_title = str(after.get("position") or "").strip() or "—"
    old_fee = float(before.get("per_day_fee") or 0)
    new_fee = float(after.get("per_day_fee") or 0)
    if old_title == new_title and round(old_fee, 2) == round(new_fee, 2):
        return
    email = str(after.get("email") or "").strip()
    if not email:
        return
    mail.send_job_change(
        name=str(after.get("name") or ""),
        email=email,
        old_position=old_title,
        old_fee=f"₱{old_fee:,.2f}",
        new_position=new_title,
        new_fee=f"₱{new_fee:,.2f}",
        company_name=str(store.get_settings().get("company_name") or "FSudoLab"),
    )


def _clock(value: str) -> str:
    parts = value.strip().split(":")
    if len(parts) < 2:
        raise HTTPException(422, "Times must look like HH:MM")
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError:
        raise HTTPException(422, "Times must look like HH:MM") from None
    if hour < 0 or hour > 23 or minute < 0 or minute > 59:
        raise HTTPException(422, "Times must look like HH:MM")
    return f"{hour:02d}:{minute:02d}"


def _request_days(start: date, end: date, limit_message: str) -> list[str]:
    expected: list[str] = []
    cursor = start
    while cursor <= end:
        expected.append(cursor.isoformat())
        cursor += timedelta(days=1)
        if len(expected) > 31:
            raise HTTPException(422, limit_message)
    return expected


def _overtime_schedule(request_type: str, start: date, end: date, items: list, employee: dict | None = None) -> list[dict]:
    if request_type == "half-day":
        return _half_day_schedule(start, end, items)
    if request_type != "overtime":
        return []
    expected = _request_days(start, end, "Overtime can cover at most 31 days")
    work_days = {int(d) for d in ((employee or {}).get("work_days") or [])}
    shift_end = shift_end_minutes(employee)
    holidays = store.holiday_dates()
    by_day: dict[str, dict] = {}
    for item in items:
        try:
            day_obj = date.fromisoformat(item.work_date)
            day = day_obj.isoformat()
        except ValueError:
            raise HTTPException(422, "Overtime dates must look like YYYY-MM-DD") from None
        rest_day = day_obj in holidays or (bool(work_days) and day_obj.weekday() not in work_days)
        checked = validate_overtime_times(item.time_from, item.time_to, rest_day=rest_day, shift_end_min=shift_end)
        if isinstance(checked, str):
            raise HTTPException(422, checked)
        start_time, end_time = checked
        by_day[day] = {"work_date": day, "time_from": start_time, "time_to": end_time, "period": ""}
    if set(by_day) != set(expected):
        raise HTTPException(422, "Enter a start and end time for each overtime day")
    return [by_day[day] for day in expected]


def _half_day_schedule(start: date, end: date, items: list) -> list[dict]:
    expected = _request_days(start, end, "Half day can cover at most 31 days")
    by_day: dict[str, dict] = {}
    for item in items:
        try:
            day = date.fromisoformat(item.work_date).isoformat()
        except ValueError:
            raise HTTPException(422, "Half day dates must look like YYYY-MM-DD") from None
        period = str(item.period or "").strip().lower()
        if period not in {"morning", "afternoon"}:
            raise HTTPException(422, "Choose morning or afternoon for each half day")
        by_day[day] = {"work_date": day, "time_from": "", "time_to": "", "period": period}
    if set(by_day) != set(expected):
        raise HTTPException(422, "Choose morning or afternoon for each half day")
    return [by_day[day] for day in expected]


def _dates_between(start: date, end: date) -> list[str]:
    days: list[str] = []
    cursor = start
    while cursor <= end:
        days.append(cursor.isoformat())
        cursor += timedelta(days=1)
    return days


def _conflict_day(employee_id: str, start: date, end: date) -> str | None:
    """First day in the range that already has a pending or approved request."""
    wanted = set(_dates_between(start, end))
    for row in store.list_employee_requests(employee_id):
        if str(row.get("status") or "") not in {"pending", "approved"}:
            continue
        row_start = date.fromisoformat(str(row.get("start_date") or "")[:10])
        row_end = date.fromisoformat(str(row.get("end_date") or row.get("start_date") or "")[:10])
        for day in _dates_between(row_start, row_end):
            if day in wanted:
                return day
    for row in store.list_hr_overtime(employee_id):
        if str(row.get("status") or "") not in {"pending", "accepted"}:
            continue
        work_date = str(row.get("work_date") or "")[:10]
        if work_date in wanted:
            return work_date
    return None


def _leave_dates(start: str, end: str) -> tuple[date, date]:
    try:
        start_date = date.fromisoformat(start)
        end_date = date.fromisoformat(end)
    except ValueError:
        raise HTTPException(422, "Leave dates must look like YYYY-MM-DD")
    if end_date < start_date:
        raise HTTPException(422, "The end date cannot be before the start date")
    return start_date, end_date


def _ready(call):
    try:
        return call()
    except store.RequestsNotReady as exc:
        raise HTTPException(503, str(exc)) from exc


OWN_OVERTIME_BLOCKED = "You can't send overtime to yourself. Ask another HR user to send it."


def _overtime_recipient_id(user: dict) -> str:
    """Overtime that HR sent can be answered by any account with an employee record, HR included."""
    if not user.get("employee_id"):
        raise HTTPException(403, "This account has no employee record")
    return str(user["employee_id"])


def _employee_id(user: dict) -> str:
    if user.get("role") != "employee" or not user.get("employee_id"):
        raise HTTPException(403, "This account has no employee record")
    return user["employee_id"]


@router.get("/me/requests", response_model=list[EmployeeRequestOut])
def my_requests(user: dict = Depends(auth.current_user)) -> list[dict]:
    return _ready(lambda: store.list_employee_requests(_employee_id(user)))


@router.post("/me/requests", response_model=EmployeeRequestOut, status_code=201)
def create_my_request(body: EmployeeRequestCreate, user: dict = Depends(auth.current_user)) -> dict:
    if body.type not in REQUEST_TYPES:
        raise HTTPException(422, "Request type must be leave, overtime, or half-day")
    start_date, end_date = _leave_dates(body.start_date, body.end_date)
    employee_id = _employee_id(user)
    employee = store.get_employee(employee_id) if body.type == "overtime" else None
    schedule = _overtime_schedule(body.type, start_date, end_date, body.schedule, employee)
    conflict = _ready(lambda: _conflict_day(employee_id, start_date, end_date))
    if conflict:
        raise HTTPException(409, f"You already have a request on {conflict}.")
    created = _ready(lambda: store.add_employee_request(
        employee_id=employee_id,
        request_type=body.type,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        reason=body.reason.strip(),
        attachment_name=body.attachment_name.strip(),
        attachment_data=body.attachment_data,
        schedule=schedule,
    ))
    if created is None:
        raise HTTPException(404, "Employee not found")
    audit.request_filed(user, created)
    return created


@router.delete("/me/requests/{request_id}", status_code=204)
def cancel_my_request(request_id: str, user: dict = Depends(auth.current_user)) -> None:
    employee_id = _employee_id(user)
    current = next((row for row in _ready(lambda: store.list_employee_requests(employee_id)) if row["id"] == request_id), None)
    result = _ready(lambda: store.cancel_employee_request(request_id, employee_id))
    if result is None:
        raise HTTPException(404, "Request not found")
    if result is False:
        raise HTTPException(409, "Only a pending request can be cancelled")
    if current is not None:
        audit.request_cancelled(user, current)


@router.get("/requests", response_model=list[EmployeeRequestOut])
def list_requests(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return _ready(store.list_employee_requests)


@router.patch("/requests/{request_id}", response_model=EmployeeRequestOut)
def update_request(request_id: str, body: EmployeeRequestStatusUpdate, user: dict = Depends(auth.require_admin)) -> dict:
    if body.status not in REQUEST_STATUSES:
        raise HTTPException(422, "Status must be approved or rejected")
    if body.status == "rejected" and not body.decision_note.strip():
        raise HTTPException(422, "A reason is required when rejecting a request")
    updated = _ready(lambda: store.set_employee_request_status(request_id, body.status, body.decision_note))
    if updated is None:
        raise HTTPException(404, "Request not found")
    if updated is False:
        raise HTTPException(409, "This request has already been decided")
    audit.request_decided(user, updated)
    return updated


def _with_holiday(rows: list[dict]) -> list[dict]:
    """Mark overtime that falls on a company holiday, so both sides see it pays double."""
    holidays = {day.isoformat() for day in store.holiday_dates()}
    return [{**row, "holiday": str(row.get("work_date") or "")[:10] in holidays} for row in rows]


@router.get("/overtime-requests", response_model=list[HrOvertimeOut])
def list_overtime_requests(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return _with_holiday(_ready(store.list_hr_overtime))


@router.post("/overtime-requests", response_model=HrOvertimeBatch, status_code=201)
def create_overtime_requests(body: HrOvertimeCreate, user: dict = Depends(auth.require_admin)) -> dict:
    try:
        work_date = date.fromisoformat(body.work_date)
    except ValueError:
        raise HTTPException(422, "The work day must look like YYYY-MM-DD")
    if work_date < today_manila():
        raise HTTPException(422, "Choose today or a later day.")
    time_from = body.time_from.strip()
    time_to = body.time_to.strip()
    if not time_from or not time_to:
        raise HTTPException(422, "Choose both a From time and a To time.")
    unique_ids = list(dict.fromkeys(body.employee_ids))
    if user.get("employee_id") and str(user["employee_id"]) in unique_ids:
        raise HTTPException(403, OWN_OVERTIME_BLOCKED)
    employees = [store.get_employee(emp_id) for emp_id in unique_ids]
    if any(emp is None for emp in employees):
        raise HTTPException(404, "Employee not found")
    holidays = store.holiday_dates()
    is_holiday = work_date in holidays
    workday_ends: list[int] = []
    if not is_holiday:
        for emp in employees:
            work_days = {int(d) for d in (emp.get("work_days") or [])}
            if not work_days or work_date.weekday() in work_days:
                workday_ends.append(shift_end_minutes(emp))
    if is_holiday or not workday_ends:
        checked = validate_overtime_times(time_from, time_to, rest_day=True)
    else:
        checked = validate_overtime_times(
            time_from,
            time_to,
            rest_day=False,
            shift_end_min=max(workday_ends),
        )
    if isinstance(checked, str):
        raise HTTPException(422, checked)
    norm_from, norm_to = checked
    blocked = [
        emp_id for emp_id in unique_ids
        if _ready(lambda emp_id=emp_id: _conflict_day(emp_id, work_date, work_date))
    ]
    open_ids = [emp_id for emp_id in unique_ids if emp_id not in blocked]
    if not open_ids:
        raise HTTPException(409, "This employee already has a request on that day.")
    result = _ready(lambda: store.add_hr_overtime(
        employee_ids=open_ids,
        work_date=work_date.isoformat(),
        day_length="",
        time_from=norm_from,
        time_to=norm_to,
        reason=body.reason.strip(),
    ))
    result["skipped"] = list(dict.fromkeys([*blocked, *result["skipped"]]))
    if result["missing"]:
        raise HTTPException(404, "Employee not found")
    if not result["created"]:
        raise HTTPException(409, "You already sent a request for this day.")
    for item in result["created"]:
        audit.overtime_sent(user, item)
    return {**result, "created": _with_holiday(result["created"])}


@router.get("/me/overtime-requests", response_model=list[HrOvertimeOut])
def my_overtime_requests(user: dict = Depends(auth.current_user)) -> list[dict]:
    return _with_holiday(_ready(lambda: store.list_hr_overtime(_overtime_recipient_id(user))))


@router.patch("/me/overtime-requests/{request_id}", response_model=HrOvertimeOut)
def decide_my_overtime(request_id: str, body: HrOvertimeStatusUpdate, user: dict = Depends(auth.current_user)) -> dict:
    if body.status not in {"accepted", "rejected"}:
        raise HTTPException(422, "Status must be accepted or rejected")
    if body.status == "rejected" and not body.decision_note.strip():
        raise HTTPException(422, "A reason is required when rejecting a request")
    updated = _ready(lambda: store.set_hr_overtime_status(
        request_id,
        _overtime_recipient_id(user),
        body.status,
        body.decision_note,
    ))
    if updated is None:
        raise HTTPException(404, "Request not found")
    if updated is False:
        raise HTTPException(409, "This request has already been decided")
    audit.overtime_decided(user, updated)
    return _with_holiday([updated])[0]


@router.get("/settings", response_model=SettingsOut)
def get_settings(_: dict = Depends(auth.current_user)) -> dict:
    return store.get_settings()


@router.patch("/settings", response_model=SettingsOut)
def update_settings(body: SettingsUpdate, user: dict = Depends(auth.require_admin)) -> dict:
    if (
        body.ot_hourly_rate is None
        and body.holidays is None
        and body.company_name is None
        and body.payday_frequency is None
    ):
        raise HTTPException(422, "Nothing to update")
    if body.holidays is not None:
        for day in body.holidays:
            try:
                date.fromisoformat(day)
            except ValueError:
                raise HTTPException(422, "Holiday dates must look like YYYY-MM-DD")
    payday_frequency: str | None = None
    payday_effective_from: str | None = None
    payday_history: list[dict] | None = None
    before = store.get_settings()
    if body.payday_frequency is not None:
        freq = body.payday_frequency.strip()
        if freq not in pay_periods.PAYDAY_FREQUENCIES:
            raise HTTPException(422, "Payday frequency must be 15 or 30 days.")
        payday_frequency = freq
        payday_history, eff = pay_periods.record_schedule_change(
            before.get("payday_history"),
            freq,
            today=today_manila(),
        )
        payday_effective_from = eff.isoformat()
    expected = dict(before)
    if body.ot_hourly_rate is not None:
        expected["ot_hourly_rate"] = body.ot_hourly_rate
    if body.holidays is not None:
        expected["holidays"] = sorted({date.fromisoformat(day).isoformat() for day in body.holidays})
    if body.company_name is not None:
        expected["company_name"] = body.company_name.strip()
    if payday_frequency is not None:
        expected["payday_frequency"] = payday_frequency
        expected["payday_effective_from"] = payday_effective_from
        expected["payday_history"] = payday_history
    return store.save_rates(
        hourly=body.ot_hourly_rate,
        holidays=body.holidays,
        company_name=body.company_name,
        payday_frequency=payday_frequency,
        payday_effective_from=payday_effective_from,
        payday_history=payday_history,
        audit=audit.settings_rows(user, before, expected),
    )


@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_notifications()


@router.patch("/notifications/{notification_id}/read", response_model=NotificationOut)
def read_notification(notification_id: str, _: dict = Depends(auth.require_admin)) -> dict:
    updated = store.mark_notification_read(notification_id)
    if updated is None:
        raise HTTPException(404, "Notification not found")
    return updated


@router.post("/notifications/read-all")
def read_all_notifications(_: dict = Depends(auth.require_admin)) -> dict:
    return {"updated": store.mark_all_notifications_read()}


@router.get("/audit", response_model=list[AuditOut])
def list_audit(
    person: str = Query(default=""),
    actor_role: str = Query(default=""),
    action: str = Query(default=""),
    day: str = Query(default="", alias="date"),
    _: dict = Depends(auth.require_admin),
) -> list[dict]:
    role = actor_role.strip().lower()
    if role == "hr":
        role = "admin"
    if role and role not in {"admin", "employee"}:
        raise HTTPException(422, "Filter by HR or employee.")
    chosen = action.strip()
    if chosen and chosen not in audit.AUDIT_ACTIONS:
        raise HTTPException(422, "Unknown action.")
    on_date = day.strip()
    if on_date:
        try:
            date.fromisoformat(on_date)
        except ValueError:
            raise HTTPException(422, "Date must look like YYYY-MM-DD")
    try:
        return store.list_audit(person=person.strip(), actor_role=role, action=chosen, on_date=on_date)
    except store.AuditNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
