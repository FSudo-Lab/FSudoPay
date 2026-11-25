from fastapi import APIRouter, Depends, HTTPException

from .. import auth, store
from ..schemas import EmployeeOut, EmployeeUpdate, SettingsOut, SettingsUpdate

router = APIRouter(tags=["employees"])


@router.get("/employees", response_model=list[EmployeeOut])
def list_employees(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_employees()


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
    return {"ot_multiplier": store.get_ot_multiplier()}


@router.patch("/settings", response_model=SettingsOut)
def update_settings(body: SettingsUpdate, _: dict = Depends(auth.require_admin)) -> dict:
    return {"ot_multiplier": store.set_ot_multiplier(body.ot_multiplier)}
