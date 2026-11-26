"""Salary computation.

Rules (from the project notes):
- Each employee has a customizable work week (default Monday to Friday).
- A day worked on a work-week day is a regular day: pays `per_day_fee`.
- A day worked outside the work week (default Saturday and Sunday) is OT:
  pays `ot_hourly_rate * 8 hours`. It does not use the per day fee.
- A worked holiday pays `per_day_fee * holiday_day_rate`. A rate of 2 is double pay.
- Monthly salary = regular pay + OT pay + holiday pay.
"""

from __future__ import annotations

from datetime import date

from .. import store

OT_HOURS_PER_DAY = 8


def compute_month(employee: dict, month: str, context: dict | None = None) -> dict:
    if context is None:
        worked = store.get_days_worked(employee["id"], month)
        holidays = store.holiday_dates()
        hourly = store.get_ot_hourly_rate()
        holiday_rate = store.get_holiday_day_rate()
        paid = store.is_paid(employee["id"], month)
    else:
        worked = context["days"].get(employee["id"], [])
        holidays = context["holidays"]
        hourly = context["hourly"]
        holiday_rate = context["holiday_rate"]
        paid = bool(context["paid"].get(employee["id"], False))
    work_days = set(employee["work_days"])

    holiday_worked = [d for d in worked if d in holidays]
    regular_dates = [d for d in worked if d not in holidays and d.weekday() in work_days]
    ot_dates = [d for d in worked if d not in holidays and d.weekday() not in work_days]

    fee = float(employee["per_day_fee"])
    regular_pay = round(len(regular_dates) * fee, 2)
    ot_pay = round(len(ot_dates) * hourly * OT_HOURS_PER_DAY, 2)
    holiday_pay = round(len(holiday_worked) * fee * holiday_rate, 2)

    return {
        "employee_id": employee["id"],
        "name": employee["name"],
        "position": employee["position"],
        "month": month,
        "per_day_fee": fee,
        "ot_hourly_rate": hourly,
        "ot_hours": OT_HOURS_PER_DAY,
        "holiday_day_rate": holiday_rate,
        "regular_days": len(regular_dates),
        "ot_days": len(ot_dates),
        "holiday_days": len(holiday_worked),
        "days_worked": len(worked),
        "regular_pay": regular_pay,
        "ot_pay": ot_pay,
        "holiday_pay": holiday_pay,
        "total_salary": round(regular_pay + ot_pay + holiday_pay, 2),
        "paid": paid,
        "regular_dates": [d.isoformat() for d in regular_dates],
        "ot_dates": [d.isoformat() for d in ot_dates],
        "holiday_dates": [d.isoformat() for d in holiday_worked],
    }


def default_month() -> str:
    today = date.today()
    return f"{today.year:04d}-{today.month:02d}"
