"""Local JSON database.

The only module that reads or writes data. Records live in
`backend/data/fsudopay.json` (override with FSUDOPAY_DATA). Accounts in that
file are what login checks. To move to Supabase later, replace the bodies of
these functions and keep the signatures.
"""

from __future__ import annotations

import json
import os
import threading
from copy import deepcopy
from datetime import date
from pathlib import Path

from . import seed

_lock = threading.Lock()
_state: dict


def data_path() -> Path:
    override = os.environ.get("FSUDOPAY_DATA")
    if override:
        return Path(override)
    return Path(__file__).resolve().parents[1] / "data" / "fsudopay.json"


def _month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def _apply(doc: dict) -> None:
    global _state
    try:
        employees = {
            emp["id"]: {
                "id": emp["id"],
                "name": emp["name"],
                "position": emp["position"],
                "per_day_fee": float(emp["per_day_fee"]),
                "work_days": [int(day) for day in emp["work_days"]],
            }
            for emp in doc["employees"]
        }
        attendance = {
            employee_id: {date.fromisoformat(day) for day in days}
            for employee_id, days in doc["attendance"].items()
        }
        payments = {
            (employee_id, month): bool(paid)
            for employee_id, months in doc["payments"].items()
            for month, paid in months.items()
        }
        settings = {
            "ot_hourly_rate": float(doc["settings"]["ot_hourly_rate"]),
            "holiday_day_rate": float(doc["settings"]["holiday_day_rate"]),
            "holidays": {date.fromisoformat(day) for day in doc["settings"].get("holidays", [])},
        }
        users = deepcopy(doc["users"])
    except (KeyError, TypeError, ValueError) as exc:
        raise RuntimeError(f"Invalid database file: {data_path()}") from exc
    _state = {
        "note": doc.get("note", ""),
        "users": users,
        "employees": employees,
        "attendance": attendance,
        "payments": payments,
        "settings": settings,
    }


def _document() -> dict:
    payments: dict[str, dict[str, bool]] = {}
    for (employee_id, month), paid in sorted(_state["payments"].items()):
        payments.setdefault(employee_id, {})[month] = paid
    return {
        "note": _state["note"],
        "settings": {
            "ot_hourly_rate": _state["settings"]["ot_hourly_rate"],
            "holiday_day_rate": _state["settings"]["holiday_day_rate"],
            "holidays": sorted(day.isoformat() for day in _state["settings"]["holidays"]),
        },
        "users": _state["users"],
        "employees": list(_state["employees"].values()),
        "attendance": {
            employee_id: sorted(day.isoformat() for day in days)
            for employee_id, days in _state["attendance"].items()
        },
        "payments": payments,
    }


def _save() -> None:
    path = data_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(_document(), indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def load() -> None:
    """Read the JSON database, creating the sample file if it is missing."""
    path = data_path()
    if not path.exists():
        seed.write_sample(path)
    with path.open(encoding="utf-8") as handle:
        doc = json.load(handle)
    _apply(doc)


# ---- users ---------------------------------------------------------------
def find_user_by_email(email: str) -> dict | None:
    email = email.strip().lower()
    with _lock:
        user = next((u for u in _state["users"] if u["email"].lower() == email), None)
        return deepcopy(user) if user else None


def find_user_by_id(user_id: str) -> dict | None:
    with _lock:
        user = next((u for u in _state["users"] if u["id"] == user_id), None)
        return deepcopy(user) if user else None


# ---- employees -----------------------------------------------------------
def list_employees() -> list[dict]:
    with _lock:
        return [deepcopy(emp) for emp in _state["employees"].values()]


def get_employee(employee_id: str) -> dict | None:
    with _lock:
        emp = _state["employees"].get(employee_id)
        return deepcopy(emp) if emp else None


def add_employee(*, name: str, position: str, per_day_fee: float, email: str, password: str) -> dict | None:
    """Create an employee and a login. Returns None when the email is already used."""
    with _lock:
        email = email.strip().lower()
        if any(user["email"].lower() == email for user in _state["users"]):
            return None
        numbers = [int(emp_id[2:]) for emp_id in _state["employees"] if emp_id.startswith("e-") and emp_id[2:].isdigit()]
        employee_id = f"e-{(max(numbers) if numbers else 0) + 1}"
        user_numbers = [
            int(user["id"].removeprefix("u-emp-"))
            for user in _state["users"]
            if user["id"].startswith("u-emp-") and user["id"].removeprefix("u-emp-").isdigit()
        ]
        employee = {
            "id": employee_id,
            "name": name.strip(),
            "position": position.strip(),
            "per_day_fee": per_day_fee,
            "work_days": [0, 1, 2, 3, 4],
        }
        _state["employees"][employee_id] = employee
        _state["attendance"][employee_id] = set()
        _state["users"].append(
            {
                "id": f"u-emp-{(max(user_numbers) if user_numbers else 0) + 1}",
                "email": email,
                "password": password,
                "name": name.strip(),
                "role": "employee",
                "employee_id": employee_id,
            }
        )
        _save()
        return deepcopy(employee)


def remove_employee(employee_id: str) -> bool:
    with _lock:
        if employee_id not in _state["employees"]:
            return False
        del _state["employees"][employee_id]
        _state["attendance"].pop(employee_id, None)
        _state["payments"] = {key: paid for key, paid in _state["payments"].items() if key[0] != employee_id}
        _state["users"] = [
            user
            for user in _state["users"]
            if not (user.get("role") == "employee" and user.get("employee_id") == employee_id)
        ]
        _save()
        return True


def update_employee(employee_id: str, *, per_day_fee: float | None, work_days: list[int] | None) -> dict | None:
    with _lock:
        emp = _state["employees"].get(employee_id)
        if emp is None:
            return None
        if per_day_fee is not None:
            emp["per_day_fee"] = per_day_fee
        if work_days is not None:
            emp["work_days"] = sorted(set(work_days))
        saved = deepcopy(emp)
        _save()
        return saved


# ---- attendance ----------------------------------------------------------
def get_days_worked(employee_id: str, month: str) -> list[date]:
    """Dates worked by the employee in 'YYYY-MM', sorted."""
    with _lock:
        days = _state["attendance"].get(employee_id, set())
        return sorted(day for day in days if _month_key(day) == month)


def available_months() -> list[str]:
    with _lock:
        months = {_month_key(day) for days in _state["attendance"].values() for day in days}
        return sorted(months, reverse=True)


# ---- payment status ------------------------------------------------------
def is_paid(employee_id: str, month: str) -> bool:
    with _lock:
        return _state["payments"].get((employee_id, month), False)


def set_paid(employee_id: str, month: str, paid: bool) -> None:
    with _lock:
        _state["payments"][(employee_id, month)] = paid
        _save()


# ---- settings ------------------------------------------------------------
def get_ot_hourly_rate() -> float:
    with _lock:
        return _state["settings"]["ot_hourly_rate"]


def get_holiday_day_rate() -> float:
    return 2.0


def holiday_dates() -> set[date]:
    with _lock:
        return set(_state["settings"]["holidays"])


def list_holidays() -> list[str]:
    with _lock:
        return sorted(day.isoformat() for day in _state["settings"]["holidays"])


def save_rates(*, hourly: float, holidays: list[str]) -> dict:
    with _lock:
        _state["settings"]["ot_hourly_rate"] = hourly
        _state["settings"]["holiday_day_rate"] = 2.0
        _state["settings"]["holidays"] = {date.fromisoformat(day) for day in holidays}
        _save()
        return {
            "ot_hourly_rate": hourly,
            "holiday_day_rate": 2.0,
            "holidays": sorted(day.isoformat() for day in _state["settings"]["holidays"]),
        }


load()
