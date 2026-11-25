"""Salary computation.

Rules (from the project notes):
- Each employee has a customizable work week (default Monday to Friday).
- A day worked on a work-week day is a regular day: pays `per_day_fee`.
- A day worked outside the work week (default Saturday and Sunday) is OT:
  pays `per_day_fee * ot_multiplier`.
- Monthly salary = regular pay + OT pay.
"""

from __future__ import annotations

from datetime import date

from .. import store


def compute_month(employee: dict, month: str) -> dict:
    worked = store.get_days_worked(employee["id"], month)
    work_days = set(employee["work_days"])

    regular_dates = [d for d in worked if d.weekday() in work_days]
    ot_dates = [d for d in worked if d.weekday() not in work_days]

    fee = float(employee["per_day_fee"])
    multiplier = store.get_ot_multiplier()

    regular_pay = round(len(regular_dates) * fee, 2)
    ot_pay = round(len(ot_dates) * fee * multiplier, 2)

    return {
        "employee_id": employee["id"],
        "name": employee["name"],
        "position": employee["position"],
        "month": month,
        "per_day_fee": fee,
        "ot_multiplier": multiplier,
        "regular_days": len(regular_dates),
        "ot_days": len(ot_dates),
        "days_worked": len(worked),
        "regular_pay": regular_pay,
        "ot_pay": ot_pay,
        "total_salary": round(regular_pay + ot_pay, 2),
        "paid": store.is_paid(employee["id"], month),
        "regular_dates": [d.isoformat() for d in regular_dates],
        "ot_dates": [d.isoformat() for d in ot_dates],
    }


def default_month() -> str:
    today = date.today()
    return f"{today.year:04d}-{today.month:02d}"
