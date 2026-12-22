import logging
import re

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import auth, store
from ..clock import today_manila
from ..schemas import NextPaydayOut, PaidUpdate, PayPeriodOut, PayrollDetail, PayrollEmployeeDetail, PayrollSummary, TotalUpdate
from ..services import audit, mail, pay_periods
from ..services import payroll as payroll_service

router = APIRouter(tags=["payroll"])
logger = logging.getLogger(__name__)

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
NEEDS_REVIEW_MESSAGE = "Review the automatic time-outs on the Attendance page before marking this paid."


def _valid_month(month: str | None) -> str:
    month = month or payroll_service.default_month()
    if not _MONTH_RE.match(month):
        raise HTTPException(422, "month must look like YYYY-MM")
    return month


def _payroll_employees(context: dict) -> list[dict]:
    in_month = (
        set(context.get("days") or {})
        | set(context.get("punches") or {})
        | set(context.get("paid") or {})
        | set(context.get("totals") or {})
        | set(context.get("payouts") or {})
    )
    return [
        employee
        for employee in store.list_employees(include_deleted=True)
        if not str(employee.get("deleted_at") or "").strip() or employee["id"] in in_month
    ]


def _resolve_requested_period(month: str, period: str | None) -> tuple[dict, list[dict]]:
    settings = store.get_settings()
    history = settings.get("payday_history")
    today = today_manila()
    month_periods = pay_periods.periods_for_month(month, history, today)
    if not period:
        return month_periods[0], month_periods
    resolved = pay_periods.resolve_period(period, history, today)
    if resolved is None or resolved["month"] != month:
        raise HTTPException(422, "Invalid pay period for this month.")
    return resolved, month_periods


def _older_unpaid_periods(current_start: str, history: list[dict] | None) -> list[dict]:
    """Earlier periods (before `current_start`) that still have finished unpaid days."""
    today = today_manila()
    employees = store.list_employees(include_deleted=True)
    older: list[dict] = []
    for month in sorted(store.available_months()):
        month_periods = pay_periods.periods_for_month(month, history, today)
        earlier = [p for p in month_periods if p["start_date"] < current_start]
        if not earlier:
            continue
        context = store.month_context(month)
        month_emps = _payroll_employees(context)
        for p in earlier:
            unpaid_count = 0
            unpaid_total = 0.0
            for emp in month_emps:
                row = payroll_service.compute_period(emp, month, context, p)
                if row["balance"]["days_worked"] > 0:
                    unpaid_count += 1
                    unpaid_total += float(row["unpaid_total"])
            if unpaid_count > 0:
                older.append(
                    {
                        "period_key": p["key"],
                        "month": month,
                        "label": p["label"],
                        "start_date": p["start_date"],
                        "end_date": p["end_date"],
                        "payday": p["payday"],
                        "due_status": p["due_status"],
                        "unpaid_count": unpaid_count,
                        "unpaid_total": round(unpaid_total, 2),
                    }
                )
    return older


@router.get("/months", response_model=list[str])
def months(_: dict = Depends(auth.current_user)) -> list[str]:
    return store.available_months()


@router.get("/payroll/periods", response_model=list[PayPeriodOut])
def list_payroll_periods(
    month: str | None = Query(default=None),
    _: dict = Depends(auth.require_admin),
) -> list[dict]:
    month = _valid_month(month)
    settings = store.get_settings()
    return pay_periods.periods_for_month(month, settings.get("payday_history"), today_manila())


# ---- admin ---------------------------------------------------------------
@router.get("/payroll", response_model=PayrollSummary)
def payroll_summary(
    month: str | None = Query(default=None),
    period: str | None = Query(default=None),
    _: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    context = store.month_context(month)
    settings = store.get_settings()
    history = settings.get("payday_history")
    today = today_manila()
    month_periods = pay_periods.periods_for_month(month, history, today)

    if period:
        active_period = pay_periods.resolve_period(period, history, today)
        if active_period is None or active_period["month"] != month:
            raise HTTPException(422, "Invalid pay period for this month.")
        rows = [payroll_service.compute_period(e, month, context, active_period) for e in _payroll_employees(context)]
        older = _older_unpaid_periods(active_period["start_date"], history)
    else:
        active_period = month_periods[0]
        rows = [payroll_service.compute_month(e, month, context) for e in _payroll_employees(context)]
        older = _older_unpaid_periods(f"{month}-01", history)

    rows = [row for row in rows if int(row["days_worked"]) > 0]
    total = round(sum(r["total_salary"] for r in rows), 2)
    paid = round(sum(r["paid_total"] for r in rows), 2)
    return {
        "month": month,
        "total_payroll": total,
        "total_paid": paid,
        "total_unpaid": round(sum(r["unpaid_total"] for r in rows), 2),
        "employee_count": len(rows),
        "paid_count": sum(1 for r in rows if r["paid"]),
        "rows": rows,
        "period_key": active_period["key"] if period or len(month_periods) == 1 else month,
        "period_label": active_period["label"] if period or len(month_periods) == 1 else "",
        "period_start": active_period["start_date"] if period or len(month_periods) == 1 else None,
        "period_end": active_period["end_date"] if period or len(month_periods) == 1 else None,
        "payday": active_period["payday"] if period or len(month_periods) == 1 else None,
        "due_status": active_period["due_status"] if period or len(month_periods) == 1 else "",
        "period_started": active_period["started"] if period or len(month_periods) == 1 else True,
        "period_ended": active_period["ended"] if period or len(month_periods) == 1 else True,
        "periods": month_periods,
        "older_unpaid": older,
    }


@router.get("/payroll/{employee_id}", response_model=PayrollEmployeeDetail)
def payroll_employee(
    employee_id: str,
    month: str | None = Query(default=None),
    period: str | None = Query(default=None),
    _: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    employee = next((row for row in store.list_employees(include_deleted=True) if row["id"] == employee_id), None)
    if employee is None:
        raise HTTPException(404, "Employee not found")
    context = store.month_context(month)
    if period:
        active_period, _ = _resolve_requested_period(month, period)
        row = payroll_service.compute_period(employee, month, context, active_period)
    else:
        row = payroll_service.compute_month(employee, month, context)
    if "work_days" not in row:
        row["work_days"] = employee["work_days"]
    row["department"] = employee.get("department", "")
    row["email"] = employee.get("email", "")
    return row


@router.patch("/payroll/{employee_id}/{month}/paid")
def set_paid(
    employee_id: str,
    month: str,
    body: PaidUpdate,
    user: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    employee = store.get_employee(employee_id)
    if employee is None:
        raise HTTPException(404, "Employee not found")
    listed = next(
        (row for row in store.list_employees(include_deleted=True) if row["id"] == employee_id),
        employee,
    )
    context = store.month_context(month)
    active_period, month_periods = _resolve_requested_period(month, body.period)
    use_period = bool(body.period) or len(month_periods) == 1
    fresh = (
        payroll_service.compute_period(listed, month, context, active_period)
        if use_period
        else payroll_service.compute_month(listed, month, context)
    )
    if not body.paid:
        if fresh["payouts"]:
            raise HTTPException(409, "Paid payroll cannot be marked unpaid.")
        return {"employee_id": employee_id, "month": month, "paid": False}
    if (bool(body.period) or active_period.get("frequency")) and not active_period["started"]:
        raise HTTPException(422, "This pay period hasn't started yet.")
    balance = fresh["balance"]
    if not balance["days_worked"]:
        raise HTTPException(409, "Nothing to pay. Every finished day in this period is already paid.")
    to_review = [str(day["work_date"]) for day in balance["days"] if day.get("needs_review")]
    if to_review:
        raise HTTPException(409, f"{NEEDS_REVIEW_MESSAGE} ({', '.join(to_review)})")
    work_dates = [str(day["work_date"]) for day in balance["days"]]
    amount = round(float(balance["total_salary"]), 2)
    period_key = active_period["key"] if use_period else month
    period_label = active_period["label"] if (use_period and active_period.get("frequency")) else ""
    rows = [audit.payroll_status_row(user, employee, month, True, amount, work_dates, period_label=period_label)]
    payout = store.record_payout(
        employee_id,
        month,
        work_dates,
        amount,
        payroll_service.paid_snapshot(balance, listed.get("work_days") or []),
        audit=rows,
        period_key=period_key,
        period_start=active_period["start_date"] if use_period else None,
        period_end=active_period["end_date"] if use_period else None,
        period_label=period_label,
    )
    if isinstance(payout, str):
        raise HTTPException(409, payout)
    try:
        _send_paid_email(employee, month, balance, period_label=period_label)
    except Exception:
        logger.exception("Paid email was not sent for %s %s", employee_id, month)
    return {
        "employee_id": employee_id,
        "month": month,
        "period": period_key,
        "paid": True,
        "payout_id": payout["id"],
        "paid_at": payout.get("paid_at"),
        "total_salary": amount,
    }


def _send_paid_email(employee: dict, month: str, fresh: dict | None, *, period_label: str = "") -> None:
    """Runs after the payment is saved. A failure here must not turn a saved payment into an error."""
    listed = next(
        (row for row in store.list_employees(include_deleted=True) if row["id"] == employee["id"]),
        employee,
    )
    email = str(listed.get("email") or "").strip()
    if not email:
        return
    row = fresh or payroll_service.compute_month(listed, month, store.month_context(month))
    mail.send_paid(
        name=str(listed.get("name") or ""),
        email=email,
        month=month,
        total_salary=float(row["total_salary"]),
        days_worked=int(row["days_worked"]),
        worked_hours=float(row["worked_hours"]),
        company_name=str(store.get_settings().get("company_name") or "FSudoLab"),
        period_label=period_label,
    )


@router.patch("/payroll/{employee_id}/{month}/total")
def set_month_total(
    employee_id: str,
    month: str,
    body: TotalUpdate,
    user: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    employee = store.get_employee(employee_id)
    active_period, month_periods = _resolve_requested_period(month, body.period)
    use_period = bool(body.period) or len(month_periods) == 1
    period_key = active_period["key"] if use_period else month
    period_label = active_period["label"] if (use_period and active_period.get("frequency")) else ""
    previous = None
    unpaid_work_dates: list[str] = []
    if employee is not None:
        context = store.month_context(month)
        computed = (
            payroll_service.compute_period(employee, month, context, active_period)
            if use_period
            else payroll_service.compute_month(employee, month, context)
        )
        balance = computed["balance"]
        if not balance["days_worked"] and not store.is_own_record(user, employee_id):
            raise HTTPException(409, "Nothing is unpaid in this period, so there is no total to change.")
        previous = float(balance["total_salary"])
        unpaid_work_dates = [str(day["work_date"]) for day in balance["days"]]
    if employee is not None and store.is_own_record(user, employee_id):
        audit.own_salary_blocked(
            user,
            employee,
            {"month": month, "total_salary": None if previous is None else round(previous, 2)},
            {"month": month, "total_salary": round(float(body.total_salary), 2)},
        )
        raise HTTPException(403, store.OWN_SALARY_LOCKED)
    amount = round(float(body.total_salary), 2)
    rows = []
    if employee is not None and (previous is None or round(previous, 2) != amount):
        rows = [audit.payroll_total_row(user, employee, month, previous, amount, period_label=period_label)]
    if use_period:
        saved = store.set_period_total(
            employee_id,
            month,
            period_key,
            body.total_salary,
            unpaid_work_dates,
            period_label=period_label,
            audit=rows,
        )
    else:
        saved = store.set_month_total(employee_id, month, body.total_salary, audit=rows)
    if saved is None:
        raise HTTPException(404, "Employee not found")
    if saved.get("locked"):
        raise HTTPException(409, "This payroll is already paid. The amount cannot be changed.")
    return saved


# ---- employee (own salary only) -------------------------------------------
@router.get("/me/next-payday", response_model=NextPaydayOut)
def my_next_payday(user: dict = Depends(auth.current_user)) -> dict:
    employee = _own_employee(user)
    settings = store.get_settings()
    history = settings.get("payday_history")
    today = today_manila()
    period = pay_periods.period_for_date(today, history, today)
    context = store.month_context(period["month"])
    row = payroll_service.compute_period(employee, period["month"], context, period)
    return {
        "configured": period["frequency"] in pay_periods.PAYDAY_FREQUENCIES,
        "frequency": period["frequency"],
        "effective_from": settings.get("payday_effective_from"),
        "period_key": period["key"],
        "period_label": period["label"],
        "start_date": period["start_date"],
        "end_date": period["end_date"],
        "payday": period["payday"],
        "payday_label": period["payday_label"],
        "due_status": period["due_status"],
        "unpaid_total": float(row["unpaid_total"]),
        "unpaid_days": int(row["balance"]["days_worked"]),
    }
@router.get("/me/salary", response_model=PayrollDetail)
def my_salary(
    month: str | None = Query(default=None),
    user: dict = Depends(auth.current_user),
) -> dict:
    employee = _own_employee(user)
    month = _valid_month(month)
    return _employee_salary(employee, month)


@router.get("/me/salaries", response_model=list[PayrollDetail])
def my_salaries(user: dict = Depends(auth.current_user)) -> list[dict]:
    """Every month in one response, loaded with a single read of this employee's history."""
    employee = _own_employee(user)
    history = store.employee_history(employee["id"])
    by_month: dict[str, list] = {}
    punches_by_month: dict[str, dict] = {}
    for day in history["days"]:
        by_month.setdefault(f"{day.year:04d}-{day.month:02d}", []).append(day)
    for day, punch in (history.get("punches") or {}).items():
        key = day if hasattr(day, "year") else None
        if key is None:
            continue
        punches_by_month.setdefault(f"{key.year:04d}-{key.month:02d}", {})[key] = punch
    rows = []
    for month in store.available_months():
        totals: dict[str, float] = {}
        if month in (history.get("totals") or {}):
            totals[employee["id"]] = history["totals"][month]
        snap = (history.get("snapshots") or {}).get(month)
        context = {
            "days": {employee["id"]: by_month.get(month, [])},
            "paid": {employee["id"]: bool(history["paid"].get(month, False))},
            "holidays": history["holidays"],
            "hourly": history["hourly"],
            "holiday_rate": history["holiday_rate"],
            "punches": {employee["id"]: punches_by_month.get(month, {})},
            "snapshots": {employee["id"]: snap} if isinstance(snap, dict) else {},
            "totals": totals,
            "period_totals": {employee["id"]: history.get("period_totals") or {}},
            "payouts": {employee["id"]: (history.get("payouts") or {}).get(month, [])},
        }
        row = payroll_service.compute_month(employee, month, context)
        if "work_days" not in row:
            row["work_days"] = employee["work_days"]
        rows.append(row)
    return rows


def _own_employee(user: dict) -> dict:
    if user["employee_id"] is None:
        raise HTTPException(403, "This account has no employee record")
    employee = store.get_employee(user["employee_id"])
    if employee is None:
        raise HTTPException(404, "Employee not found")
    return employee


def _employee_salary(employee: dict, month: str) -> dict:
    row = payroll_service.compute_month(employee, month, store.month_context(month))
    if "work_days" not in row:
        row["work_days"] = employee["work_days"]
    return row
