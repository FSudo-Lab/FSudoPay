from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from .. import auth, store
from ..schemas import EmployeeCreate, EmployeeOut, EmployeeUpdate, SettingsOut, SettingsUpdate

router = APIRouter(tags=["employees"])


@router.get("/employees", response_model=list[EmployeeOut])
def list_employees(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_employees()


@router.post("/employees", response_model=EmployeeOut, status_code=201)
def create_employee(body: EmployeeCreate, _: dict = Depends(auth.require_admin)) -> dict:
    if "@" not in body.email:
        raise HTTPException(422, "Enter a valid email")
    created = store.add_employee(
        name=body.name,
        position=body.position,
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
    updated = store.update_employee(employee_id, per_day_fee=body.per_day_fee, work_days=body.work_days)
    if updated is None:
        raise HTTPException(404, "Employee not found")
    return updated


@router.get("/settings", response_model=SettingsOut)
def get_settings(_: dict = Depends(auth.current_user)) -> dict:
    return {
        "ot_hourly_rate": store.get_ot_hourly_rate(),
        "holiday_day_rate": store.get_holiday_day_rate(),
        "holidays": store.list_holidays(),
    }


@router.patch("/settings", response_model=SettingsOut)
def update_settings(body: SettingsUpdate, _: dict = Depends(auth.require_admin)) -> dict:
    for day in body.holidays:
        try:
            date.fromisoformat(day)
        except ValueError:
            raise HTTPException(422, "Holiday dates must look like YYYY-MM-DD")
    return store.save_rates(hourly=body.ot_hourly_rate, holidays=body.holidays)
