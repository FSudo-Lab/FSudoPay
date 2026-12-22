"""Build audit records after a change is already saved. Passwords never go in."""

from .. import store
from ..clock import format_overtime_window, format_request_overtime_windows

AUDIT_ACTIONS = {
    "employee.added",
    "employee.updated",
    "employee.deleted",
    "employee.restored",
    "employee.role_changed",
    "payroll.paid",
    "payroll.unpaid",
    "payroll.total_changed",
    "attendance.time_out_corrected",
    "attendance.time_out_reviewed",
    "salary.self_change_blocked",
    "settings.updated",
    "request.filed",
    "request.cancelled",
    "request.approved",
    "request.rejected",
    "overtime.sent",
    "overtime.accepted",
    "overtime.rejected",
}

_EMPLOYEE_FIELDS = ("position", "department", "email", "per_day_fee", "work_days")
_MONEY = {"per_day_fee", "ot_hourly_rate", "total_salary"}


def employee_added(user: dict, employee: dict) -> None:
    facts = _employee(employee)
    _write(
        user,
        action="employee.added",
        summary=f"Added {facts['name']}.",
        target_type="employee",
        target_id=str(employee.get("id") or ""),
        target_label=facts["name"],
        subject_employee_id=str(employee.get("id") or ""),
        subject_name=facts["name"],
        after=facts,
    )


def employee_updated(user: dict, before: dict, after: dict) -> None:
    for fields in _employee_update_fields(before, after):
        _write(user, **fields)


def employee_update_rows(user: dict, before: dict, after: dict) -> list[dict]:
    """Audit rows for an employee edit, built before saving so they save in the same write."""
    return [_row(user, **fields) for fields in _employee_update_fields(before, after)]


def _employee_update_fields(before: dict, after: dict) -> list[dict]:
    old = _employee(before)
    new = _employee(after)
    if not old["email"]:
        old["email"] = new["email"]
    if not new["email"]:
        new["email"] = old["email"]
    changed = _changed(old, new, _EMPLOYEE_FIELDS)
    employee_id = str(after.get("id") or before.get("id") or "")
    name = new["name"] or old["name"]
    rows: list[dict] = []
    if changed is not None:
        rows.append(
            {
                "action": "employee.updated",
                "summary": f"Updated {name}.",
                "target_type": "employee",
                "target_id": employee_id,
                "target_label": name,
                "subject_employee_id": employee_id,
                "subject_name": name,
                "before": changed[0],
                "after": changed[1],
            }
        )
    if old["role"] != new["role"]:
        rows.append(
            {
                "action": "employee.role_changed",
                "summary": f"Changed {name}'s account role.",
                "target_type": "employee",
                "target_id": employee_id,
                "target_label": name,
                "subject_employee_id": employee_id,
                "subject_name": name,
                "before": {"role": old["role"]},
                "after": {"role": new["role"]},
            }
        )
    return rows


def employees_compared(user: dict, before_rows: list[dict], after_rows: list[dict]) -> None:
    after_by_id = {str(row.get("id") or ""): row for row in after_rows}
    for old in before_rows:
        new = after_by_id.get(str(old.get("id") or ""))
        if new is not None:
            employee_updated(user, old, new)


def employee_inactive(user: dict, employee: dict, reason: str, notes: str) -> None:
    facts = _employee(employee)
    _write(
        user,
        action="employee.deleted",
        summary=f"Set {facts['name']} as inactive.",
        target_type="employee",
        target_id=str(employee.get("id") or ""),
        target_label=facts["name"],
        subject_employee_id=str(employee.get("id") or ""),
        subject_name=facts["name"],
        before=facts,
        after={**facts, "status": "inactive", "inactive_reason": reason, "inactive_notes": notes},
    )


def employee_restored(user: dict, employee: dict) -> None:
    facts = _employee(employee)
    _write(
        user,
        action="employee.restored",
        summary=f"Set {facts['name']} as active.",
        target_type="employee",
        target_id=str(employee.get("id") or ""),
        target_label=facts["name"],
        subject_employee_id=str(employee.get("id") or ""),
        subject_name=facts["name"],
        before={**facts, "status": "inactive"},
        after={**facts, "status": "active"},
    )


def payroll_status_row(
    user: dict,
    employee: dict,
    month: str,
    paid: bool,
    total_salary: float | None = None,
    work_dates: list[str] | None = None,
    period_label: str = "",
) -> dict:
    name = str(employee.get("name") or "")
    label = period_label.strip() or month
    action = "payroll.paid" if paid else "payroll.unpaid"
    summary = f"Marked {name}'s {label} payroll as {'paid' if paid else 'unpaid'}."
    after: dict = {"month": month, "paid": paid}
    if period_label.strip():
        after["period"] = period_label.strip()
    if total_salary is not None:
        summary = f"Paid {name} ₱{total_salary:,.2f} for {label}."
        after["total_salary"] = round(float(total_salary), 2)
    if work_dates:
        after["work_dates"] = list(work_dates)
    return _row(
        user,
        action=action,
        summary=summary,
        target_type="payroll",
        target_id=f"{employee.get('id')}:{month}",
        target_label=f"{name} {label}".strip(),
        subject_employee_id=str(employee.get("id") or ""),
        subject_name=name,
        before={"month": month, "paid": not paid},
        after=after,
    )


def time_out_corrected(user: dict, row: dict, before: str | None) -> None:
    name = str(row.get("name") or "")
    work_date = str(row.get("work_date") or "")
    _write(
        user,
        action="attendance.time_out_corrected",
        summary=f"Corrected {name}'s time out on {work_date}.",
        target_type="attendance",
        target_id=f"{row.get('employee_id')}:{work_date}",
        target_label=f"{name} {work_date}".strip(),
        subject_employee_id=str(row.get("employee_id") or ""),
        subject_name=name,
        before={"work_date": work_date, "time_out": before},
        after={"work_date": work_date, "time_out": row.get("time_out")},
    )


def time_out_reviewed(user: dict, row: dict) -> None:
    name = str(row.get("name") or "")
    work_date = str(row.get("work_date") or "")
    _write(
        user,
        action="attendance.time_out_reviewed",
        summary=f"Marked {name}'s time out on {work_date} as reviewed.",
        target_type="attendance",
        target_id=f"{row.get('employee_id')}:{work_date}",
        target_label=f"{name} {work_date}".strip(),
        subject_employee_id=str(row.get("employee_id") or ""),
        subject_name=name,
        before={"work_date": work_date, "needs_review": True},
        after={"work_date": work_date, "needs_review": False, "time_out": row.get("time_out")},
    )


def payroll_total_row(
    user: dict,
    employee: dict,
    month: str,
    before_total: float | None,
    after_total: float,
    period_label: str = "",
) -> dict:
    name = str(employee.get("name") or "")
    label = period_label.strip() or month
    before = None if before_total is None else {"month": month, "total_salary": round(float(before_total), 2)}
    after: dict = {"month": month, "total_salary": round(float(after_total), 2)}
    if period_label.strip():
        if before is not None:
            before["period"] = period_label.strip()
        after["period"] = period_label.strip()
    return _row(
        user,
        action="payroll.total_changed",
        summary=f"Changed {name}'s {label} payroll total.",
        target_type="payroll",
        target_id=f"{employee.get('id')}:{month}",
        target_label=f"{name} {label}".strip(),
        subject_employee_id=str(employee.get("id") or ""),
        subject_name=name,
        before=before,
        after=after,
    )


def own_salary_blocked(user: dict, employee: dict, before: dict, attempted: dict) -> None:
    name = str(employee.get("name") or user.get("name") or "")
    employee_id = str(employee.get("id") or "")
    _write(
        user,
        action="salary.self_change_blocked",
        summary="Tried to change their own salary. The change was blocked.",
        target_type="employee",
        target_id=employee_id,
        target_label=name,
        subject_employee_id=employee_id,
        subject_name=name,
        before=before,
        after=attempted,
    )


def settings_rows(user: dict, before: dict, after: dict) -> list[dict]:
    changed = _changed(
        before,
        after,
        ("ot_hourly_rate", "holidays", "company_name", "payday_frequency", "payday_effective_from"),
    )
    if changed is None:
        return []
    company = str(after.get("company_name") or before.get("company_name") or "Company")
    return [
        _row(
            user,
            action="settings.updated",
            summary="Updated company settings.",
            target_type="settings",
            target_id="company",
            target_label=company,
            before=changed[0],
            after=changed[1],
        )
    ]


def request_filed(user: dict, item: dict) -> None:
    facts = _request(item)
    name = str(item.get("name") or user.get("name") or "")
    window = format_request_overtime_windows(item.get("schedule")) if facts["type"] == "overtime" else ""
    summary = (
        f"Filed {_article(facts['type'])} {facts['type']} request ({window})."
        if window
        else f"Filed {_article(facts['type'])} {facts['type']} request."
    )
    _write(
        user,
        action="request.filed",
        summary=summary,
        target_type="request",
        target_id=str(item.get("id") or ""),
        target_label=name,
        subject_employee_id=str(item.get("employee_id") or user.get("employee_id") or ""),
        subject_name=name,
        after=facts,
    )


def request_cancelled(user: dict, item: dict) -> None:
    facts = _request(item)
    name = str(item.get("name") or user.get("name") or "")
    _write(
        user,
        action="request.cancelled",
        summary=f"Cancelled {_article(facts['type'])} {facts['type']} request.",
        target_type="request",
        target_id=str(item.get("id") or ""),
        target_label=name,
        subject_employee_id=str(item.get("employee_id") or user.get("employee_id") or ""),
        subject_name=name,
        before=facts,
        after={"status": "cancelled"},
    )


def request_decided(user: dict, item: dict) -> None:
    facts = _request(item)
    approved = facts["status"] == "approved"
    name = str(item.get("name") or "")
    _write(
        user,
        action="request.approved" if approved else "request.rejected",
        summary=f"{'Approved' if approved else 'Rejected'} {name}'s {facts['type']} request.",
        target_type="request",
        target_id=str(item.get("id") or ""),
        target_label=name,
        subject_employee_id=str(item.get("employee_id") or ""),
        subject_name=name,
        before={"status": "pending", "decision_note": ""},
        after={"status": facts["status"], "decision_note": facts["decision_note"], "type": facts["type"]},
    )


def overtime_sent(user: dict, item: dict) -> None:
    name = str(item.get("name") or "")
    facts = _overtime(item)
    window = facts["hours"]
    _write(
        user,
        action="overtime.sent",
        summary=f"Sent overtime to {name or 'an employee'} ({window}).",
        target_type="overtime",
        target_id=str(item.get("id") or ""),
        target_label=name,
        subject_employee_id=str(item.get("employee_id") or ""),
        subject_name=name,
        after=facts,
    )


def overtime_decided(user: dict, item: dict) -> None:
    facts = _overtime(item)
    accepted = facts["status"] == "accepted"
    name = str(item.get("name") or user.get("name") or "")
    window = facts["hours"]
    _write(
        user,
        action="overtime.accepted" if accepted else "overtime.rejected",
        summary=f"{'Accepted' if accepted else 'Rejected'} overtime for {facts['work_date']} ({window}).",
        target_type="overtime",
        target_id=str(item.get("id") or ""),
        target_label=name,
        subject_employee_id=str(item.get("employee_id") or user.get("employee_id") or ""),
        subject_name=name,
        before={"status": "pending"},
        after=facts,
    )


def _write(user: dict, **fields) -> None:
    store.record_audit(user, **fields)


def _row(user: dict, **fields) -> dict:
    return store.audit_row(user, **fields)


def _employee(employee: dict) -> dict:
    position = str(employee.get("position") or "").strip()
    days = employee.get("work_days") or []
    try:
        fee = round(float(employee.get("per_day_fee") or 0), 2)
    except (TypeError, ValueError):
        fee = 0.0
    return {
        "name": str(employee.get("name") or "").strip(),
        "position": position,
        "department": str(employee.get("department") or "").strip(),
        "email": str(employee.get("email") or "").strip(),
        "per_day_fee": fee,
        "work_days": [int(day) for day in days],
        "role": store.role_for_position(position),
    }


def _request(item: dict) -> dict:
    return {
        "type": str(item.get("type") or ""),
        "start_date": str(item.get("start_date") or ""),
        "end_date": str(item.get("end_date") or ""),
        "reason": str(item.get("reason") or ""),
        "status": str(item.get("status") or ""),
        "decision_note": str(item.get("decision_note") or ""),
        "schedule": item.get("schedule") or [],
    }


def _overtime(item: dict) -> dict:
    time_from = str(item.get("time_from") or "")
    time_to = str(item.get("time_to") or "")
    day_length = str(item.get("day_length") or "")
    data: dict = {
        "work_date": str(item.get("work_date") or ""),
        "hours": format_overtime_window(time_from, time_to, day_length),
        "reason": str(item.get("reason") or ""),
        "status": str(item.get("status") or ""),
        "decision_note": str(item.get("decision_note") or ""),
    }
    if time_from and time_to:
        data["time_from"] = time_from
        data["time_to"] = time_to
    elif day_length:
        data["day_length"] = day_length
    return data


def _article(kind: str) -> str:
    return "an" if kind[:1].lower() in {"a", "e", "i", "o", "u"} else "a"


def _changed(old: dict, new: dict, keys: tuple[str, ...]) -> tuple[dict, dict] | None:
    before: dict = {}
    after: dict = {}
    for key in keys:
        left = old.get(key)
        right = new.get(key)
        if key in _MONEY:
            try:
                same = round(float(left or 0), 2) == round(float(right or 0), 2)
            except (TypeError, ValueError):
                same = left == right
        elif key in {"work_days", "holidays"}:
            same = [str(item) for item in (left or [])] == [str(item) for item in (right or [])]
            if key == "holidays":
                left = sorted(str(item) for item in (left or []))
                right = sorted(str(item) for item in (right or []))
                same = left == right
        else:
            same = left == right
        if same:
            continue
        before[key] = left
        after[key] = right
    if not before:
        return None
    return before, after
