"""In-memory data layer.

This is the only module that touches data. To move to Supabase later, replace
the bodies of these functions with queries and keep the signatures.
"""

from __future__ import annotations

from copy import deepcopy
from datetime import date

from . import seed

_users: list[dict] = deepcopy(seed.USERS)
_employees: dict[str, dict] = {
    e["id"]: {**e, "work_days": list(seed.DEFAULT_WORK_DAYS)} for e in seed.EMPLOYEES
}
_attendance: dict[str, set[date]] = seed.build_attendance()
_paid: dict[tuple[str, str], bool] = seed.build_paid_status()
_settings: dict[str, float] = {"ot_multiplier": seed.DEFAULT_OT_MULTIPLIER}


# ---- users ---------------------------------------------------------------
def find_user_by_email(email: str) -> dict | None:
    email = email.strip().lower()
    return next((u for u in _users if u["email"].lower() == email), None)


def find_user_by_id(user_id: str) -> dict | None:
    return next((u for u in _users if u["id"] == user_id), None)


# ---- employees -----------------------------------------------------------
def list_employees() -> list[dict]:
    return [deepcopy(e) for e in _employees.values()]


def get_employee(employee_id: str) -> dict | None:
    emp = _employees.get(employee_id)
    return deepcopy(emp) if emp else None


def update_employee(employee_id: str, *, per_day_fee: float | None, work_days: list[int] | None) -> dict | None:
    emp = _employees.get(employee_id)
    if emp is None:
        return None
    if per_day_fee is not None:
        emp["per_day_fee"] = per_day_fee
    if work_days is not None:
        emp["work_days"] = sorted(set(work_days))
    return deepcopy(emp)


# ---- attendance ----------------------------------------------------------
def get_days_worked(employee_id: str, month: str) -> list[date]:
    """Dates worked by the employee in 'YYYY-MM', sorted."""
    return sorted(d for d in _attendance.get(employee_id, set()) if seed.month_key(d) == month)


def available_months() -> list[str]:
    months = {seed.month_key(d) for days in _attendance.values() for d in days}
    return sorted(months, reverse=True)


# ---- payment status ------------------------------------------------------
def is_paid(employee_id: str, month: str) -> bool:
    return _paid.get((employee_id, month), False)


def set_paid(employee_id: str, month: str, paid: bool) -> None:
    _paid[(employee_id, month)] = paid


# ---- settings ------------------------------------------------------------
def get_ot_multiplier() -> float:
    return _settings["ot_multiplier"]


def set_ot_multiplier(value: float) -> float:
    _settings["ot_multiplier"] = value
    return value
