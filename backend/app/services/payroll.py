"""Salary computation.

Rules (from the project notes):
- Each employee has a customizable work week (default Monday to Friday).
- A regular day pays `per_day_fee * (paid hours / 8)`. A full day is 8 paid hours.
- One unpaid lunch hour is deducted automatically when the shift covers lunch
  or lasts 5 hours or more. Recorded breaks already in that hour are not deducted twice.
- Example: ₱800/day, 9:00 AM–5:00 PM → 8 clock hours − 1 lunch = 7 paid hours → ₱700.
- Example: ₱800/day, 1 hour on duty → ₱100. A 1-minute punch is a fraction of that, not a full day.
- A rest day pays `ot_hourly_rate` per paid hour. Extra hours after 5:00 PM on a
  regular workday pay `ot_hourly_rate` per hour, until 10:00 PM, but only
  inside an approved overtime request for that day. Unapproved late hours are not paid.
- A worked holiday pays the same hour fraction at `per_day_fee * holiday_day_rate`.
- A day counts for pay only when the employee timed in and timed out
  (auto time-out at 5:00 PM, or at the end of an approved overtime request, still counts).
  An auto time-out is flagged `needs_review` until HR corrects it.
- Monthly salary = regular pay + OT pay + holiday pay.
"""

from __future__ import annotations

from datetime import date

from .. import store
from ..clock import (
    FULL_DAY_HOURS,
    approved_overtime_windows,
    day_earnings,
    extra_ot_hours,
    punch_complete,
    shift_end_hhmm,
    punch_day_fee,
    regular_work_hours,
    shift_hours,
    today_manila,
)

OT_HOURS_PER_DAY = 8


def _month_total(employee_id: str, context: dict, regular_pay: float, ot_pay: float, holiday_pay: float) -> float:
    computed = round(regular_pay + ot_pay + holiday_pay, 2)
    override = (context.get("totals") or {}).get(employee_id)
    if override is None:
        return computed
    return round(float(override), 2)


def compute_month(employee: dict, month: str, context: dict | None = None) -> dict:
    if context is None:
        context = store.month_context(month)
    worked = context["days"].get(employee["id"], [])
    holidays = context["holidays"]
    hourly = context["hourly"]
    holiday_rate = context["holiday_rate"]
    paid = bool(context["paid"].get(employee["id"], False))
    punches = (context.get("punches") or {}).get(employee["id"], {})
    work_days = set(employee["work_days"])
    overtime = (context.get("overtime") or {}).get(employee["id"], [])

    def _ot_windows(day: date) -> list:
        return approved_overtime_windows(day, overtime)

    def _punch_for(day: date) -> dict | None:
        row = punches.get(day) or punches.get(day.isoformat())
        return row if isinstance(row, dict) else None

    worked = [d for d in worked if punch_complete(_punch_for(d))]

    holiday_worked = [d for d in worked if d in holidays]
    regular_dates = [d for d in worked if d not in holidays and d.weekday() in work_days]
    ot_dates = [d for d in worked if d not in holidays and d.weekday() not in work_days]

    extra_hours = 0.0
    regular_hours = 0.0
    regular_pay = 0.0
    current_fee = float(employee["per_day_fee"])
    for day in regular_dates:
        punch = _punch_for(day)
        extra_hours += extra_ot_hours(punch, day, _ot_windows(day))
        hours = regular_work_hours(punch, day)
        regular_hours += hours
        regular_pay += hours / FULL_DAY_HOURS * punch_day_fee(punch, current_fee)
    extra_hours = round(extra_hours, 2)
    regular_hours = round(regular_hours, 2)
    rest_hours = round(sum(shift_hours(_punch_for(day), day) for day in ot_dates), 2)

    rest_ot_pay = round(rest_hours * hourly, 2)
    extra_ot_pay = round(extra_hours * hourly, 2)
    ot_pay = round(rest_ot_pay + extra_ot_pay, 2)
    holiday_pay = round(
        sum(
            regular_work_hours(_punch_for(day), day)
            / FULL_DAY_HOURS
            * punch_day_fee(_punch_for(day), current_fee)
            * holiday_rate
            for day in holiday_worked
        ),
        2,
    )
    regular_pay = round(regular_pay, 2)

    days = []
    for day in sorted(worked):
        punch = _punch_for(day)
        holiday = day in holidays
        rest_day = day.weekday() not in work_days
        if holiday:
            kind = "holiday"
        elif rest_day:
            kind = "overtime"
        else:
            kind = "regular"
        days.append(
            {
                "work_date": day.isoformat(),
                "kind": kind,
                "time_in": (punch or {}).get("time_in"),
                "time_out": (punch or {}).get("time_out"),
                "breaks": (punch or {}).get("breaks") or [],
                "earnings": day_earnings(
                    punch,
                    day,
                    per_day_fee=punch_day_fee(punch, current_fee),
                    ot_hourly_rate=hourly,
                    rest_day=rest_day and not holiday,
                    holiday=holiday,
                    holiday_rate=holiday_rate,
                    ot_windows=_ot_windows(day),
                ),
                "needs_review": bool((punch or {}).get("needs_review")),
            }
        )

    row = {
        "employee_id": employee["id"],
        "name": employee["name"],
        "position": employee["position"],
        "month": month,
        "per_day_fee": current_fee,
        "ot_hourly_rate": hourly,
        "ot_hours": OT_HOURS_PER_DAY,
        "holiday_day_rate": holiday_rate,
        "regular_days": len(regular_dates),
        "regular_hours": regular_hours,
        "worked_hours": round(regular_hours + rest_hours + extra_hours, 2),
        "ot_days": len(ot_dates),
        "holiday_days": len(holiday_worked),
        "days_worked": len(worked),
        "regular_pay": regular_pay,
        "ot_pay": ot_pay,
        "extra_ot_hours": extra_hours,
        "extra_ot_pay": extra_ot_pay,
        "holiday_pay": holiday_pay,
        "total_salary": _month_total(employee["id"], context, regular_pay, ot_pay, holiday_pay),
        "paid": paid,
        "regular_dates": [d.isoformat() for d in regular_dates],
        "ot_dates": [d.isoformat() for d in ot_dates],
        "holiday_dates": [d.isoformat() for d in holiday_worked],
        "shift_end": shift_end_hhmm(employee),
        "days": days,
    }
    return _apply_paid_snapshot(row, context, employee["id"])


# Saved on the payment row when HR marks the month paid.
SNAPSHOT_FIELDS = (
    "per_day_fee",
    "ot_hourly_rate",
    "ot_hours",
    "holiday_day_rate",
    "regular_days",
    "regular_hours",
    "worked_hours",
    "ot_days",
    "holiday_days",
    "days_worked",
    "regular_pay",
    "ot_pay",
    "extra_ot_hours",
    "extra_ot_pay",
    "holiday_pay",
    "total_salary",
    "regular_dates",
    "ot_dates",
    "holiday_dates",
    "days",
)


def paid_snapshot(row: dict, work_days: list[int]) -> dict:
    """The amount and breakdown to keep after this payroll is marked paid."""
    snap = {key: row[key] for key in SNAPSHOT_FIELDS if key in row}
    snap["work_days"] = [int(day) for day in work_days]
    return snap


def backfill_paid_snapshots(*, apply: bool) -> list[dict]:
    """Paid months with no snapshot, and the amount each would be frozen at (today's rates).

    With apply=True the snapshot is saved, so later rate or schedule changes no longer move it.
    The paid status is not touched and no notification or email is sent.
    """
    employees = {row["id"]: row for row in store.list_employees(include_deleted=True)}
    contexts: dict[str, dict] = {}
    results = []
    for employee_id, month in store.paid_without_snapshot():
        employee = employees.get(employee_id)
        if employee is None:
            results.append({"employee_id": employee_id, "month": month, "name": "", "total_salary": None})
            continue
        context = contexts.setdefault(month, store.month_context(month))
        row = compute_month(employee, month, context)
        if apply:
            store.save_paid_snapshot(employee_id, month, paid_snapshot(row, employee.get("work_days") or []))
        results.append(
            {"employee_id": employee_id, "month": month, "name": employee["name"], "total_salary": row["total_salary"]}
        )
    return results


def _apply_paid_snapshot(row: dict, context: dict, employee_id: str) -> dict:
    snap = (context.get("snapshots") or {}).get(employee_id)
    if not row.get("paid") or not isinstance(snap, dict):
        return row
    # The review flag is not pay: show today's flag, so a day HR marked reviewed after payment loses its badge.
    reviewed_now = {str(day.get("work_date")): bool(day.get("needs_review")) for day in row.get("days") or []}
    for key in SNAPSHOT_FIELDS:
        if key in snap:
            row[key] = snap[key]
    if isinstance(row.get("days"), list):
        row["days"] = [
            {**day, "needs_review": reviewed_now.get(str(day.get("work_date")), False)} if isinstance(day, dict) else day
            for day in row["days"]
        ]
    if "work_days" in snap:
        row["work_days"] = [int(day) for day in snap["work_days"]]
    row["paid"] = True
    return row


def default_month() -> str:
    today = today_manila()
    return f"{today.year:04d}-{today.month:02d}"
