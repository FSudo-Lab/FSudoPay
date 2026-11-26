import re

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import auth, store
from ..schemas import PaidUpdate, PayrollDetail, PayrollEmployeeDetail, PayrollSummary, ReportOut
from ..services import payroll as payroll_service

router = APIRouter(tags=["payroll"])

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _valid_month(month: str | None) -> str:
    month = month or payroll_service.default_month()
    if not _MONTH_RE.match(month):
        raise HTTPException(422, "month must look like YYYY-MM")
    return month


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
    rows = [payroll_service.compute_month(e, month, context) for e in store.list_employees()]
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
    employee = next((row for row in store.list_employees() if row["id"] == employee_id), None)
    if employee is None:
        raise HTTPException(404, "Employee not found")
    row = payroll_service.compute_month(employee, month, store.month_context(month))
    row["work_days"] = employee["work_days"]
    row["department"] = employee.get("department", "")
    row["email"] = employee.get("email", "")
    return row


@router.get("/reports", response_model=list[ReportOut])
def reports(_: dict = Depends(auth.require_admin)) -> list[dict]:
    return store.list_reports()


@router.patch("/payroll/{employee_id}/{month}/paid")
def set_paid(
    employee_id: str,
    month: str,
    body: PaidUpdate,
    _: dict = Depends(auth.require_admin),
) -> dict:
    month = _valid_month(month)
    employee = store.get_employee(employee_id)
    if employee is None:
        raise HTTPException(404, "Employee not found")
    store.set_paid(employee_id, month, body.paid)
    return {"employee_id": employee_id, "month": month, "paid": body.paid}


# ---- employee (own salary only) -------------------------------------------
@router.get("/me/salary", response_model=PayrollDetail)
def my_salary(
    month: str | None = Query(default=None),
    user: dict = Depends(auth.current_user),
) -> dict:
    if user["employee_id"] is None:
        raise HTTPException(403, "This account has no employee record")
    employee = store.get_employee(user["employee_id"])
    if employee is None:
        raise HTTPException(404, "Employee not found")
    month = _valid_month(month)
    row = payroll_service.compute_month(employee, month)
    row["work_days"] = employee["work_days"]
    return row
