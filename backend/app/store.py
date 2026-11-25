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
        settings = {"ot_multiplier": float(doc["settings"]["ot_multiplier"])}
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
        "settings": {"ot_multiplier": _state["settings"]["ot_multiplier"]},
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
def get_ot_multiplier() -> float:
    with _lock:
        return _state["settings"]["ot_multiplier"]


def set_ot_multiplier(value: float) -> float:
    with _lock:
        _state["settings"]["ot_multiplier"] = value
        _save()
        return value


load()
