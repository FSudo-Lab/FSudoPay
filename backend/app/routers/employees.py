from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import auth, store
from ..schemas import (
    EmployeeCreate,
    EmployeeOut,
    EmployeeUpdate,
    LeaveCreate,
    LeaveOut,
    AttendanceRow,
    LeaveStatusUpdate,
    NotificationOut,
    SettingsOut,
    SettingsUpdate,
    TimeLog,
    TimePunch,
)

LEAVE_TYPES = {"vacation", "sick", "emergency"}
LEAVE_STATUSES = {"approved", "rejected"}

router = APIRouter(tags=["employees"])


def _saved_punch(punch: dict | None | bool | str) -> dict:
    if punch is None:
        raise HTTPException(404, "Employee not found")
    if punch is False:
        raise HTTPException(409, "Time in first")
    if isinstance(punch, str):
        raise HTTPException(409, punch)
    return punch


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
    return punch


@router.post("/me/time-in", response_model=TimePunch)
def clock_in(user: dict = Depends(auth.current_user)) -> dict:
    return _saved_punch(_track(user, store.time_in, store.staff_time_in))


@router.post("/me/break", response_model=TimePunch)
def clock_break(user: dict = Depends(auth.current_user)) -> dict:
    return _saved_punch(_track(user, store.start_break, store.staff_start_break))


@router.post("/me/back", response_model=TimePunch)
def clock_back(user: dict = Depends(auth.current_user)) -> dict:
    return _saved_punch(_track(user, store.end_break, store.staff_end_break))


@router.post("/me/time-out", response_model=TimePunch)
def clock_out(user: dict = Depends(auth.current_user)) -> dict:
    return _saved_punch(_track(user, store.time_out, store.staff_time_out))


@router.get("/employees", response_model=list[EmployeeOut])
def list_employees(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_employees()


@router.post("/employees", response_model=EmployeeOut, status_code=201)
def create_employee(body: EmployeeCreate, _: dict = Depends(auth.require_admin)) -> dict:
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
    return created


@router.delete("/employees/{employee_id}", status_code=204)
def delete_employee(employee_id: str, _: dict = Depends(auth.require_admin)) -> None:
    if not store.remove_employee(employee_id):
        raise HTTPException(404, "Employee not found")


@router.patch("/employees/{employee_id}", response_model=EmployeeOut)
def update_employee(
    employee_id: str,
    body: EmployeeUpdate,
    _: dict = Depends(auth.require_admin),
) -> dict:
    if body.work_days is not None:
        if not body.work_days or any(d < 0 or d > 6 for d in body.work_days):
            raise HTTPException(422, "work_days must contain values from 0 (Mon) to 6 (Sun)")
    updated = store.update_employee(
        employee_id,
        per_day_fee=body.per_day_fee,
        work_days=body.work_days,
        position=body.position,
        department=body.department,
    )
    if updated is None:
        raise HTTPException(404, "Employee not found")
    return updated


def _leave_dates(start: str, end: str) -> tuple[date, date]:
    try:
        start_date = date.fromisoformat(start)
        end_date = date.fromisoformat(end)
    except ValueError:
        raise HTTPException(422, "Leave dates must look like YYYY-MM-DD")
    if end_date < start_date:
        raise HTTPException(422, "The end date cannot be before the start date")
    return start_date, end_date


@router.get("/leaves", response_model=list[LeaveOut])
def list_leaves(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_leaves()


@router.post("/leaves", response_model=LeaveOut, status_code=201)
def create_leave(body: LeaveCreate, _: dict = Depends(auth.require_admin)) -> dict:
    if body.type not in LEAVE_TYPES:
        raise HTTPException(422, "Leave type must be vacation, sick, or emergency")
    start_date, end_date = _leave_dates(body.start_date, body.end_date)
    created = store.add_leave(
        employee_id=body.employee_id,
        leave_type=body.type,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        note=body.note,
    )
    if created is None:
        raise HTTPException(404, "Employee not found")
    return created


@router.patch("/leaves/{leave_id}", response_model=LeaveOut)
def update_leave(leave_id: str, body: LeaveStatusUpdate, _: dict = Depends(auth.require_admin)) -> dict:
    if body.status not in LEAVE_STATUSES:
        raise HTTPException(422, "Status must be approved or rejected")
    if body.status == "rejected" and not body.decision_note.strip():
        raise HTTPException(422, "A reason is required when rejecting a leave")
    updated = store.set_leave_status(leave_id, body.status, body.decision_note)
    if updated is None:
        raise HTTPException(404, "Leave not found")
    return updated


@router.get("/settings", response_model=SettingsOut)
def get_settings(_: dict = Depends(auth.current_user)) -> dict:
    return store.get_settings()


@router.patch("/settings", response_model=SettingsOut)
def update_settings(body: SettingsUpdate, _: dict = Depends(auth.require_admin)) -> dict:
    if body.ot_hourly_rate is None and body.holidays is None and body.company_name is None:
        raise HTTPException(422, "Nothing to update")
    if body.holidays is not None:
        for day in body.holidays:
            try:
                date.fromisoformat(day)
            except ValueError:
                raise HTTPException(422, "Holiday dates must look like YYYY-MM-DD")
    return store.save_rates(hourly=body.ot_hourly_rate, holidays=body.holidays, company_name=body.company_name)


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
