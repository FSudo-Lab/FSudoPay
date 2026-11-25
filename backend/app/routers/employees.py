from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from .. import auth, store
from ..schemas import EmployeeCreate, EmployeeOut, EmployeeUpdate, NotificationOut, SettingsOut, SettingsUpdate

router = APIRouter(tags=["employees"])


@router.get("/employees", response_model=list[EmployeeOut])
def list_employees(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_employees()


@router.post("/employees", response_model=EmployeeOut, status_code=201)
def create_employee(body: EmployeeCreate, _: dict = Depends(auth.require_admin)) -> dict:
    email = body.email.strip().lower()
    local, separator, domain = email.partition("@")
    if not local or separator != "@" or domain != "gmail.com" or any(ch.isspace() for ch in local):
        raise HTTPException(422, "Email must end with @gmail.com")
    created = store.add_employee(
        name=body.name,
        position=body.position,
        department=body.department,
        per_day_fee=body.per_day_fee,
        email=body.email,
        password=body.password,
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
