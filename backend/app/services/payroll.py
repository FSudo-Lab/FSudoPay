"""Salary computation.

Rules (from the project notes):
- Each employee has a customizable work week (default Monday to Friday).
- A regular day pays `per_day_fee * (paid hours / 8)`. A full day is 8 paid hours.
- One unpaid lunch hour is deducted automatically when the shift covers lunch
  or lasts 5 hours or more. Recorded breaks already in that hour are not deducted twice.
- Example: ₱800/day, 9:00 AM–5:00 PM → 8 clock hours − 1 lunch = 7 paid hours → ₱700.
- Example: ₱800/day, 1 hour on duty → ₱100. A 1-minute punch is a fraction of that, not a full day.
- A rest day pays `ot_hourly_rate` per paid hour, but only for the time inside an approved
  overtime request for that day (e.g. OT 3:00-5:00 PM, timed in at 1:00 PM -> 2 hours).
  Extra hours after 5:00 PM on a regular workday pay `ot_hourly_rate` per hour, until 10:00 PM,
  also only inside an approved overtime request. Unapproved hours are not paid.
- A worked holiday pays the same hour fraction at `per_day_fee * holiday_day_rate`.
- A day counts for pay only when the employee timed in and timed out
  (auto time-out at 5:00 PM, or at the end of an approved overtime request, still counts).
  An auto time-out is flagged `needs_review` until HR corrects it. Until then, nothing after
  5:00 PM is paid that day, because the time out may be wrong.
- Monthly salary = regular pay + OT pay + holiday pay.
- A month can be paid more than once. Each Mark Paid saves a payout: the finished days not paid yet,
  their frozen breakdown and the paid date. Work after a payout is the month's new unpaid balance.
  A month marked paid before payouts existed counts as one older payout with no date.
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
    rest_day_hours,
    today_manila,
)

OT_HOURS_PER_DAY = 8


def _month_total(override: float | None, regular_pay: float, ot_pay: float, holiday_pay: float) -> float:
    computed = round(regular_pay + ot_pay + holiday_pay, 2)
    if override is None:
        return computed
    return round(float(override), 2)


def _breakdown(employee: dict, month: str, context: dict, only: set[date] | None, override: float | None) -> dict:
    """Pay for the employee's finished days in the month, limited to `only` when given."""
    worked = context["days"].get(employee["id"], [])
    holidays = context["holidays"]
    hourly = context["hourly"]
    holiday_rate = context["holiday_rate"]
    punches = (context.get("punches") or {}).get(employee["id"], {})
    work_days = set(employee["work_days"])
    overtime = (context.get("overtime") or {}).get(employee["id"], [])

    def _ot_windows(day: date) -> list:
        return approved_overtime_windows(day, overtime)

    def _punch_for(day: date) -> dict | None:
        row = punches.get(day) or punches.get(day.isoformat())
        return row if isinstance(row, dict) else None

    worked = [d for d in worked if punch_complete(_punch_for(d))]
    if only is not None:
        worked = [d for d in worked if d in only]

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
    rest_hours = round(sum(rest_day_hours(_punch_for(day), day, _ot_windows(day)) for day in ot_dates), 2)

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
        "total_salary": _month_total(override, regular_pay, ot_pay, holiday_pay) if worked else 0.0,
        "regular_dates": [d.isoformat() for d in regular_dates],
        "ot_dates": [d.isoformat() for d in ot_dates],
        "holiday_dates": [d.isoformat() for d in holiday_worked],
        "shift_end": shift_end_hhmm(employee),
        "days": days,
        "override_dropped": False,
    }
    return row


def _resolve_period_override(
    employee_id: str,
    period_key: str,
    unpaid_finished: set[date],
    context: dict,
    legacy_override: float | None,
) -> tuple[float | None, bool]:
    """Return (override_amount, override_dropped) for one pay period."""
    entry = ((context.get("period_totals") or {}).get(employee_id) or {}).get(period_key)
    if isinstance(entry, dict) and entry.get("total_override") is not None:
        saved_dates = {str(d)[:10] for d in (entry.get("work_dates") or [])}
        current_dates = {d.isoformat() for d in unpaid_finished}
        if current_dates - saved_dates:
            return None, True
        return float(entry["total_override"]), False
    if legacy_override is not None:
        return float(legacy_override), False
    return None, False


def _payout_in_period(item: dict, period: dict) -> bool:
    pkey = str(item.get("period_key") or (item.get("snapshot") or {}).get("period_key") or "").strip()
    if pkey:
        return pkey == period["key"]
    start = period["start_date"]
    end = period["end_date"]
    dates = [str(d)[:10] for d in (item.get("work_dates") or [])]
    if dates:
        return any(start <= d <= end for d in dates)
    return True


def _collect_month_payouts(employee: dict, month: str, context: dict, review_now: dict[str, bool]) -> tuple[list[dict], set[date], float | None]:
    """Return (all_month_payouts, all_covered_dates, remaining_legacy_override)."""
    employee_id = employee["id"]
    override = (context.get("totals") or {}).get(employee_id)
    payouts: list[dict] = []
    covered: set[date] = set()
    if context["paid"].get(employee_id):
        snap = (context.get("snapshots") or {}).get(employee_id)
        if isinstance(snap, dict):
            legacy = {key: snap[key] for key in SNAPSHOT_FIELDS if key in snap}
            if "work_days" in snap:
                legacy["work_days"] = [int(day) for day in snap["work_days"]]
            legacy_dates = store.snapshot_dates(snap)
        else:
            legacy_dates = None
        if legacy_dates is None:
            legacy = _breakdown(employee, month, context, None, override)
            legacy_dates = {date.fromisoformat(day["work_date"]) for day in legacy["days"]}
        covered |= legacy_dates
        payouts.append(
            _payout_out(
                {
                    "id": f"paid-{employee_id}-{month}",
                    "paid_at": None,
                    "work_dates": sorted(d.isoformat() for d in legacy_dates),
                },
                legacy,
                review_now,
            )
        )
        override = None
    for item in sorted((context.get("payouts") or {}).get(employee_id, []), key=lambda p: str(p.get("paid_at") or "")):
        covered |= {date.fromisoformat(str(day)[:10]) for day in item.get("work_dates") or []}
        payouts.append(_payout_out(item, item.get("snapshot") or {}, review_now))
    return payouts, covered, override


def compute_period(employee: dict, month: str, context: dict | None, period: dict) -> dict:
    """Pay for one employee within a single pay period `[period.start_date, period.end_date]`."""
    if context is None:
        context = store.month_context(month)
    employee_id = employee["id"]
    review_now = _review_flags(employee, month, context)
    all_payouts, covered, legacy_override = _collect_month_payouts(employee, month, context, review_now)
    start = date.fromisoformat(period["start_date"])
    end = date.fromisoformat(period["end_date"])
    period_payouts = [p for p in all_payouts if _payout_in_period(p, period)]

    punches = (context.get("punches") or {}).get(employee_id, {})

    def _finished(day: date) -> bool:
        row = punches.get(day) or punches.get(day.isoformat())
        return punch_complete(row if isinstance(row, dict) else None)

    worked_in_period = {d for d in context["days"].get(employee_id, []) if start <= d <= end and _finished(d)}
    unpaid_days = {d for d in worked_in_period if d not in covered}
    use_legacy = legacy_override if period["key"] == month else None
    override, override_dropped = _resolve_period_override(employee_id, period["key"], unpaid_days, context, use_legacy)
    balance = _breakdown(employee, month, context, unpaid_days, override)
    balance["override_dropped"] = override_dropped
    row = _combine(balance, period_payouts)
    row["balance"] = balance
    row["payouts"] = period_payouts
    row["paid_total"] = round(sum(float(p["total_salary"]) for p in period_payouts), 2)
    row["unpaid_total"] = round(float(balance["total_salary"]), 2) if balance["days_worked"] else 0.0
    row["paid"] = bool(period_payouts) and not balance["days_worked"]
    dated = [str(p["paid_at"]) for p in period_payouts if p.get("paid_at")]
    row["last_paid_at"] = max(dated) if dated else None
    return row


def compute_month(employee: dict, month: str, context: dict | None = None) -> dict:
    """The whole month (paid and unpaid), plus `balance` (still unpaid) and `payouts` (already paid)."""
    if context is None:
        context = store.month_context(month)
    employee_id = employee["id"]
    review_now = _review_flags(employee, month, context)
    payouts, covered, legacy_override = _collect_month_payouts(employee, month, context, review_now)

    worked = {d for d in context["days"].get(employee_id, [])}
    unpaid_days = {d for d in worked if d not in covered}
    emp_period_totals = (context.get("period_totals") or {}).get(employee_id) or {}
    if emp_period_totals:
        from . import pay_periods

        settings = store.get_settings()
        month_periods = pay_periods.periods_for_month(month, settings.get("payday_history"))
        period_balances = []
        any_dropped = False
        for p in month_periods:
            p_start = date.fromisoformat(p["start_date"])
            p_end = date.fromisoformat(p["end_date"])
            p_unpaid = {d for d in unpaid_days if p_start <= d <= p_end}
            if not p_unpaid:
                continue
            ov, dropped = _resolve_period_override(
                employee_id, p["key"], p_unpaid, context, legacy_override if p["key"] == month else None
            )
            any_dropped = any_dropped or dropped
            period_balances.append(_breakdown(employee, month, context, p_unpaid, ov))
        if period_balances:
            balance = _combine(period_balances[0], period_balances[1:]) if len(period_balances) > 1 else period_balances[0]
            balance["override_dropped"] = any_dropped
        else:
            balance = _breakdown(employee, month, context, set(), None)
    else:
        balance = _breakdown(employee, month, context, unpaid_days, legacy_override)
    row = _combine(balance, payouts)
    row["balance"] = balance
    row["payouts"] = payouts
    row["paid_total"] = round(sum(float(p["total_salary"]) for p in payouts), 2)
    row["unpaid_total"] = round(float(balance["total_salary"]), 2) if balance["days_worked"] else 0.0
    row["paid"] = bool(payouts) and not balance["days_worked"]
    dated = [str(p["paid_at"]) for p in payouts if p.get("paid_at")]
    row["last_paid_at"] = max(dated) if dated else None
    return row


_SUM_INT = ("regular_days", "ot_days", "holiday_days", "days_worked")
_SUM_FLOAT = (
    "regular_hours",
    "worked_hours",
    "regular_pay",
    "ot_pay",
    "extra_ot_hours",
    "extra_ot_pay",
    "holiday_pay",
    "total_salary",
)
_DATE_LISTS = ("regular_dates", "ot_dates", "holiday_dates")


def _combine(balance: dict, payouts: list[dict]) -> dict:
    """Add the payouts and the unpaid balance into one month row."""
    parts = list(payouts) + ([balance] if balance["days_worked"] else [])
    row = dict(balance)
    if not parts:
        return row
    for key in _SUM_INT:
        row[key] = sum(int(part.get(key) or 0) for part in parts)
    for key in _SUM_FLOAT:
        row[key] = round(sum(float(part.get(key) or 0) for part in parts), 2)
    for key in _DATE_LISTS:
        row[key] = sorted({str(day) for part in parts for day in part.get(key) or []})
    row["days"] = sorted(
        (day for part in parts for day in part.get("days") or [] if isinstance(day, dict)),
        key=lambda day: str(day.get("work_date")),
    )
    if not balance["days_worked"]:
        latest = payouts[-1]
        for key in ("per_day_fee", "ot_hourly_rate"):
            if latest.get(key) is not None:
                row[key] = latest[key]
        if latest.get("work_days") is not None:
            row["work_days"] = latest["work_days"]
    return row


def _review_flags(employee: dict, month: str, context: dict) -> dict[str, bool]:
    """Today's Needs review flag per day. It is not pay, so a paid day still loses its badge once reviewed."""
    punches = (context.get("punches") or {}).get(employee["id"], {})
    flags = {}
    for day, punch in punches.items():
        key = day.isoformat() if isinstance(day, date) else str(day)[:10]
        flags[key] = bool((punch or {}).get("needs_review")) if isinstance(punch, dict) else False
    return flags


def _payout_out(item: dict, breakdown: dict, review_now: dict[str, bool]) -> dict:
    out = {key: breakdown[key] for key in SNAPSHOT_FIELDS if key in breakdown}
    out.setdefault("days", [])
    out["days"] = [
        {**day, "needs_review": review_now.get(str(day.get("work_date")), False)} if isinstance(day, dict) else day
        for day in out["days"]
    ]
    for key in _SUM_INT:
        out[key] = int(out.get(key) or 0)
    for key in _SUM_FLOAT:
        out[key] = round(float(out.get(key) or 0), 2)
    for key in _DATE_LISTS:
        out[key] = [str(day) for day in out.get(key) or []]
    if "work_days" in breakdown:
        out["work_days"] = [int(day) for day in breakdown["work_days"]]
    out["id"] = str(item.get("id") or "")
    out["paid_at"] = str(item["paid_at"]) if item.get("paid_at") else None
    out["period_key"] = str(item.get("period_key") or breakdown.get("period_key") or "")
    out["period_label"] = str(item.get("period_label") or breakdown.get("period_label") or "")
    out["period_start"] = item.get("period_start") or breakdown.get("period_start")
    out["period_end"] = item.get("period_end") or breakdown.get("period_end")
    if item.get("work_dates"):
        out["work_dates"] = [str(d)[:10] for d in item["work_dates"]]
    if item.get("total_salary") is not None:
        out["total_salary"] = round(float(item["total_salary"]), 2)
    return out


# Saved with each payout when HR marks pay as paid.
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


def default_month() -> str:
    today = today_manila()
    return f"{today.year:04d}-{today.month:02d}"
