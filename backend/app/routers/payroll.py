import logging
import re

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import auth, store
from ..schemas import PaidUpdate, PayrollDetail, PayrollEmployeeDetail, PayrollSummary, TotalUpdate
from ..services import audit, mail
from ..services import payroll as payroll_service

router = APIRouter(tags=["payroll"])
logger = logging.getLogger(__name__)

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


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
    )
    return [
        employee
        for employee in store.list_employees(include_deleted=True)
        if not str(employee.get("deleted_at") or "").strip() or employee["id"] in in_month
    ]


@router.get("/months", response_model=list[str])
def months(_: dict = Depends(auth.current_user)) -> list[str]:
    return store.available_months()


# ---- admin ---------------------------------------------------------------
@router.get("/payroll", response_model=PayrollSummary)
def payroll_summary(
    month: str | None = Query(default=None),
    _: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    context = store.month_context(month)
    rows = [payroll_service.compute_month(e, month, context) for e in _payroll_employees(context)]
    rows = [row for row in rows if int(row["days_worked"]) > 0]
    total = round(sum(r["total_salary"] for r in rows), 2)
    paid = round(sum(r["total_salary"] for r in rows if r["paid"]), 2)
    return {
        "month": month,
        "total_payroll": total,
        "total_paid": paid,
        "total_unpaid": round(total - paid, 2),
        "employee_count": len(rows),
        "paid_count": sum(1 for r in rows if r["paid"]),
        "rows": rows,
    }


@router.get("/payroll/{employee_id}", response_model=PayrollEmployeeDetail)
def payroll_employee(
    employee_id: str,
    month: str | None = Query(default=None),
    _: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    employee = next((row for row in store.list_employees(include_deleted=True) if row["id"] == employee_id), None)
    if employee is None:
        raise HTTPException(404, "Employee not found")
    row = payroll_service.compute_month(employee, month, store.month_context(month))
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
    was_paid = store.is_paid(employee_id, month)
    if not body.paid and was_paid:
        raise HTTPException(409, "Paid payroll cannot be marked unpaid.")
    rows = [audit.payroll_status_row(user, employee, month, body.paid)] if was_paid != body.paid else []
    fresh = None
    if body.paid and not was_paid:
        listed = next(
            (row for row in store.list_employees(include_deleted=True) if row["id"] == employee_id),
            employee,
        )
        fresh = payroll_service.compute_month(listed, month, store.month_context(month))
        store.set_paid(
            employee_id,
            month,
            True,
            payroll_service.paid_snapshot(fresh, listed.get("work_days") or []),
            audit=rows,
        )
    else:
        store.set_paid(employee_id, month, body.paid, audit=rows)
    if body.paid:
        try:
            _send_paid_email(employee, month, fresh)
        except Exception:
            logger.exception("Paid email was not sent for %s %s", employee_id, month)
    return {"employee_id": employee_id, "month": month, "paid": body.paid}


def _send_paid_email(employee: dict, month: str, fresh: dict | None) -> None:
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
    previous = None
    if employee is not None:
        previous = float(payroll_service.compute_month(employee, month, store.month_context(month))["total_salary"])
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
        rows = [audit.payroll_total_row(user, employee, month, previous, amount)]
    saved = store.set_month_total(employee_id, month, body.total_salary, audit=rows)
    if saved is None:
        raise HTTPException(404, "Employee not found")
    if saved.get("locked"):
        raise HTTPException(409, "This payroll is already paid. The amount cannot be changed.")
    return saved


# ---- employee (own salary only) -------------------------------------------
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
