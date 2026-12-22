"""Local JSON database.

The only module that reads or writes data. Records live in
`backend/data/fsudopay.json` (override with FSUDOPAY_DATA). Accounts in that
file are what login checks. To move to Supabase later, replace the bodies of
these functions and keep the signatures.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import secrets
import threading
import time
from copy import deepcopy
from datetime import date, datetime
from pathlib import Path

from . import seed
from .clock import (
    MANILA,
    TIME_IN_OPENS,
    TIME_IN_OPENS_MESSAGE,
    TIME_WINDOW_CLOSED_MESSAGE,
    approved_overtime_close,
    approved_overtime_windows,
    close_open_punch,
    format_overtime_window,
    format_request_overtime_windows,
    now_manila_iso,
    parse_punch_time,
    punch_complete,
    shift_end_hhmm,
    time_in_closed,
    time_in_too_early,
    time_window_closed,
    today_manila,
    today_manila_iso,
)

_lock = threading.Lock()
logger = logging.getLogger(__name__)


class TimeTrackingNotReady(Exception):
    """The attendance table has no time in or time out columns yet."""


class ProfileNotReady(Exception):
    """The profiles table has no photo column yet."""


class RequestsNotReady(Exception):
    """The employee request table has not been created yet."""


class RolesNotReady(Exception):
    """The job roles table has not been created yet."""


class EmployeeDeleteNotReady(Exception):
    """The employees table has no deleted_at column yet."""


class AuditNotReady(Exception):
    """The audit log table has not been created yet."""


INACTIVE_REASONS = ("Resigned", "Terminated", "End of Contract", "Retired", "Deceased", "Other")
_state: dict
_cloud_store = None
_cloud_checked = False


def _cloud():
    """The Supabase store, or None when this process is using the JSON file."""
    global _cloud_store, _cloud_checked
    if os.environ.get("FSUDOPAY_DATA"):
        return None
    if not _cloud_checked:
        _cloud_checked = True
        from dotenv import load_dotenv

        root = Path(__file__).resolve().parents[2]
        load_dotenv(root / "backend" / ".env")
        load_dotenv(root / "frontend" / ".env.local")
        url = os.environ.get("SUPABASE_URL", "").strip()
        secret = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
        publishable = (
            os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
            or os.environ.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "").strip()
        )
        if url and secret:
            from .cloud_store import CloudStore

            _cloud_store = CloudStore(url, secret, publishable)
    return _cloud_store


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
                "department": str(emp.get("department") or "").strip(),
                "per_day_fee": float(emp["per_day_fee"]),
                "work_days": [int(day) for day in emp["work_days"]],
                "created_at": str(emp.get("created_at") or ""),
                "deleted_at": str(emp.get("deleted_at") or ""),
                "inactive_reason": str(emp.get("inactive_reason") or ""),
                "inactive_notes": str(emp.get("inactive_notes") or ""),
            }
            for emp in doc["employees"]
        }
        attendance = {
            employee_id: {date.fromisoformat(day) for day in days}
            for employee_id, days in doc["attendance"].items()
        }
        punches: dict[str, dict[str, dict[str, str | None]]] = {}
        for employee_id, days in (doc.get("punches") or {}).items():
            if not isinstance(days, dict):
                continue
            punches[str(employee_id)] = {
                str(day): {
                    "time_in": item.get("time_in") or None,
                    "time_out": item.get("time_out") or None,
                    "breaks": _clean_breaks(item.get("breaks")),
                    **(
                        {"per_day_fee": float(item["per_day_fee"])}
                        if item.get("per_day_fee") not in (None, "")
                        else {}
                    ),
                    **({"needs_review": True} if item.get("needs_review") else {}),
                }
                for day, item in days.items()
                if isinstance(item, dict)
            }
        payments = {
            (employee_id, month): bool(paid)
            for employee_id, months in doc["payments"].items()
            for month, paid in months.items()
        }
        payroll_snapshots: dict[tuple[str, str], dict] = {}
        for employee_id, months in (doc.get("payroll_snapshots") or {}).items():
            if not isinstance(months, dict):
                continue
            for month, snap in months.items():
                if isinstance(snap, dict):
                    payroll_snapshots[(str(employee_id), str(month))] = snap
        salary_overrides: dict[tuple[str, str], float] = {}
        for employee_id, months in (doc.get("salary_overrides") or {}).items():
            if not isinstance(months, dict):
                continue
            for month, amount in months.items():
                try:
                    salary_overrides[(str(employee_id), str(month))] = float(amount)
                except (TypeError, ValueError):
                    continue
        payouts = [dict(item) for item in doc.get("payouts") or [] if isinstance(item, dict) and item.get("id")]
        period_totals: dict[tuple[str, str], dict] = {}
        for employee_id, periods in (doc.get("period_totals") or {}).items():
            if not isinstance(periods, dict):
                continue
            for pkey, entry in periods.items():
                if not isinstance(entry, dict):
                    continue
                try:
                    period_totals[(str(employee_id), str(pkey))] = {
                        "total_override": round(float(entry["total_override"]), 2),
                        "work_dates": sorted(str(d)[:10] for d in (entry.get("work_dates") or [])),
                    }
                except (KeyError, TypeError, ValueError):
                    continue
        raw_settings = doc["settings"]
        raw_freq = raw_settings.get("payday_frequency")
        raw_eff = raw_settings.get("payday_effective_from")
        raw_hist = raw_settings.get("payday_history") if isinstance(raw_settings.get("payday_history"), list) else []
        settings = {
            "ot_hourly_rate": float(raw_settings["ot_hourly_rate"]),
            "holiday_day_rate": float(raw_settings["holiday_day_rate"]),
            "holidays": {date.fromisoformat(day) for day in raw_settings.get("holidays", [])},
            "company_name": str(raw_settings.get("company_name") or "FSudoLab").strip() or "FSudoLab",
            "payday_frequency": str(raw_freq) if raw_freq in ("15", "30") else None,
            "payday_effective_from": str(raw_eff)[:10] if raw_eff else None,
            "payday_history": list(raw_hist),
        }
        notifications = [
            {
                "id": str(item["id"]),
                "title": str(item["title"]),
                "message": str(item["message"]),
                "kind": str(item.get("kind") or "info"),
                "created_at": str(item["created_at"]),
                "read": bool(item.get("read", False)),
            }
            for item in doc.get("notifications", [])
        ]
        employee_requests = [
            {
                "id": str(item["id"]),
                "employee_id": str(item["employee_id"]),
                "type": str(item["type"]),
                "start_date": date.fromisoformat(item["start_date"]).isoformat(),
                "end_date": date.fromisoformat(item["end_date"]).isoformat(),
                "reason": str(item.get("reason") or "").strip(),
                "status": str(item.get("status") or "pending"),
                "decision_note": str(item.get("decision_note") or "").strip(),
                "attachment_name": str(item.get("attachment_name") or ""),
                "attachment_data": str(item.get("attachment_data") or ""),
                "schedule": _saved_schedule(item.get("schedule")),
                "created_at": str(item.get("created_at") or ""),
                "decided_at": str(item.get("decided_at") or ""),
            }
            for item in doc.get("employee_requests", [])
        ]
        hr_overtime_requests = [
            {
                "id": str(item["id"]),
                "employee_id": str(item["employee_id"]),
                "work_date": date.fromisoformat(str(item["work_date"])).isoformat(),
                "day_length": str(item.get("day_length") or ("" if item.get("time_from") and item.get("time_to") else "whole")),
                "time_from": str(item.get("time_from") or ""),
                "time_to": str(item.get("time_to") or ""),
                "reason": str(item.get("reason") or "").strip(),
                "status": str(item.get("status") or "pending"),
                "decision_note": str(item.get("decision_note") or "").strip(),
                "created_at": str(item.get("created_at") or ""),
                "decided_at": str(item.get("decided_at") or ""),
            }
            for item in doc.get("hr_overtime_requests", [])
        ]
        audit_log = _load_audit_rows(doc.get("audit_log"))
        users = []
        for user in doc["users"]:
            row = deepcopy(user)
            row["position"] = str(row.get("position") or "").strip()
            row["location"] = str(row.get("location") or "").strip()
            row["phone"] = str(row.get("phone") or "").strip()
            row["photo"] = str(row.get("photo") or "")
            row["created_at"] = str(row.get("created_at") or "")
            row["must_change_password"] = bool(row.get("must_change_password"))
            row["must_complete_profile"] = bool(row.get("must_complete_profile"))
            users.append(row)
        job_roles = _load_job_roles(doc.get("job_roles"), employees)
    except (KeyError, TypeError, ValueError) as exc:
        raise RuntimeError(f"Invalid database file: {data_path()}") from exc
    _state = {
        "note": doc.get("note", ""),
        "users": users,
        "job_roles": job_roles,
        "employees": employees,
        "attendance": attendance,
        "punches": punches,
        "staff_punches": _load_staff_punches(doc.get("staff_punches")),
        "payments": payments,
        "salary_overrides": salary_overrides,
        "period_totals": period_totals,
        "payroll_snapshots": payroll_snapshots,
        "payouts": payouts,
        "settings": settings,
        "notifications": notifications,
        "employee_requests": employee_requests,
        "hr_overtime_requests": hr_overtime_requests,
        "audit_log": audit_log,
    }


def _document() -> dict:
    payments: dict[str, dict[str, bool]] = {}
    for (employee_id, month), paid in sorted(_state["payments"].items()):
        payments.setdefault(employee_id, {})[month] = paid
    salary_overrides: dict[str, dict[str, float]] = {}
    for (employee_id, month), amount in sorted(_state.get("salary_overrides", {}).items()):
        salary_overrides.setdefault(employee_id, {})[month] = amount
    period_totals: dict[str, dict[str, dict]] = {}
    for (employee_id, pkey), entry in sorted(_state.get("period_totals", {}).items()):
        period_totals.setdefault(employee_id, {})[pkey] = entry
    payroll_snapshots: dict[str, dict[str, dict]] = {}
    for (employee_id, month), snap in sorted(_state.get("payroll_snapshots", {}).items()):
        payroll_snapshots.setdefault(employee_id, {})[month] = snap
    return {
        "note": _state["note"],
        "settings": {
            "ot_hourly_rate": _state["settings"]["ot_hourly_rate"],
            "holiday_day_rate": _state["settings"]["holiday_day_rate"],
            "holidays": sorted(day.isoformat() for day in _state["settings"]["holidays"]),
            "company_name": _state["settings"].get("company_name", "FSudoLab"),
            "payday_frequency": _state["settings"].get("payday_frequency"),
            "payday_effective_from": _state["settings"].get("payday_effective_from"),
            "payday_history": list(_state["settings"].get("payday_history") or []),
        },
        "notifications": list(_state["notifications"]),
        "employee_requests": list(_state["employee_requests"]),
        "hr_overtime_requests": list(_state["hr_overtime_requests"]),
        "audit_log": list(_state.get("audit_log") or []),
        "users": _state["users"],
        "job_roles": list(_state.get("job_roles") or []),
        "employees": list(_state["employees"].values()),
        "attendance": {
            employee_id: sorted(day.isoformat() for day in days)
            for employee_id, days in _state["attendance"].items()
        },
        "punches": _state.get("punches", {}),
        "staff_punches": _state.get("staff_punches", {}),
        "payments": payments,
        "salary_overrides": salary_overrides,
        "period_totals": period_totals,
        "payroll_snapshots": payroll_snapshots,
        "payouts": list(_state.get("payouts") or []),
    }


def _save() -> None:
    path = data_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(_document(), indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def load() -> None:
    """Read the JSON database, creating the sample file if it is missing."""
    if _cloud() is not None:
        return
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


def joined_at(employee_id: str | None) -> str:
    """The day the company hired this employee, or blank when there is no record."""
    if not employee_id:
        return ""
    if (cloud := _cloud()) is not None:
        return cloud.joined_at(employee_id)
    with _lock:
        employee = _state["employees"].get(employee_id)
        return str(employee.get("created_at") or "") if employee else ""


def update_profile(user: dict, *, name: str, email: str, location: str, phone: str | None = None) -> dict | str | None:
    """The updated account, an error message, or None when the account is missing."""
    if (cloud := _cloud()) is not None:
        return cloud.update_profile(user, name=name, email=email, location=location, phone=phone)
    email = email.strip().lower()
    name = name.strip()
    location = location.strip()
    with _lock:
        stored = next((row for row in _state["users"] if row["id"] == user["id"]), None)
        if stored is None:
            return None
        if any(row["email"].lower() == email and row["id"] != stored["id"] for row in _state["users"]):
            return "That email is already used"
        stored["email"] = email
        stored["name"] = name
        stored["location"] = location
        if phone is not None:
            stored["phone"] = phone.strip()
        if stored.get("location") and stored.get("phone"):
            stored["must_complete_profile"] = False
        employee_id = stored.get("employee_id")
        employee = _state["employees"].get(employee_id) if employee_id else None
        if employee is not None:
            employee["name"] = name
        _save()
        return deepcopy(stored)


def set_photo(user: dict, photo: str) -> dict | None:
    """Save a profile photo for this account. None when the account is missing."""
    if (cloud := _cloud()) is not None:
        return cloud.set_photo(user, photo)
    with _lock:
        stored = next((row for row in _state["users"] if row["id"] == user["id"]), None)
        if stored is None:
            return None
        stored["photo"] = photo
        _save()
        return deepcopy(stored)


def change_password(user: dict, current_password: str, new_password: str) -> str | None:
    """None when the password changed. Otherwise a short error message."""
    if (cloud := _cloud()) is not None:
        return cloud.change_password(user, current_password, new_password)
    with _lock:
        stored = next((row for row in _state["users"] if row["id"] == user["id"]), None)
        if stored is None:
            return "Account not found"
        if stored.get("password") != current_password:
            return "Current password is incorrect"
        stored["password"] = new_password
        stored["must_change_password"] = False
        _save()
        return None


_otp_lock = threading.Lock()
_otp_codes: dict[str, dict] = {}
_otp_sends: dict[str, list[float]] = {}
OTP_TTL = 5 * 60
_OTP_SEND_WINDOW = 60 * 60
_OTP_MAX_SENDS = 3


def otp_send_allowed(user_id: str) -> str | None:
    now = time.time()
    with _otp_lock:
        stamps = [stamp for stamp in _otp_sends.get(user_id, []) if now - stamp < _OTP_SEND_WINDOW]
        _otp_sends[user_id] = stamps
        if len(stamps) >= _OTP_MAX_SENDS:
            return "You can resend the code twice per hour. Try again later."
    return None


def issue_password_otp(user_id: str) -> str:
    code = f"{secrets.randbelow(1_000_000):06d}"
    now = time.time()
    with _otp_lock:
        _otp_codes[user_id] = {
            "digest": hashlib.sha256(code.encode()).hexdigest(),
            "exp": now + OTP_TTL,
            "tries": 0,
        }
    return code


def record_otp_send(user_id: str) -> None:
    now = time.time()
    with _otp_lock:
        stamps = [stamp for stamp in _otp_sends.get(user_id, []) if now - stamp < _OTP_SEND_WINDOW]
        stamps.append(now)
        _otp_sends[user_id] = stamps


def check_password_otp(user_id: str, code: str, *, consume: bool = False) -> str | None:
    code = "".join(ch for ch in code if ch.isdigit())
    with _otp_lock:
        row = _otp_codes.get(user_id)
        if row is None:
            return "Send a new code first."
        if row["exp"] < time.time():
            _otp_codes.pop(user_id, None)
            return "That code expired. Send a new one."
        if row["tries"] >= 5:
            _otp_codes.pop(user_id, None)
            return "Too many tries. Send a new code."
        if hashlib.sha256(code.encode()).hexdigest() != row["digest"]:
            row["tries"] += 1
            return "That code is incorrect."
        if consume:
            _otp_codes.pop(user_id, None)
    return None


def clear_password_otp(user_id: str) -> None:
    with _otp_lock:
        _otp_codes.pop(user_id, None)


_reset_lock = threading.Lock()
_reset_tokens: dict[str, dict] = {}
_RESET_TTL = 60 * 60
FORGOT_PASSWORD_MESSAGE = "If an account exists, an email has been sent."


def _reset_redirect() -> str:
    origin = os.environ.get("APP_URL", "").strip() or "http://localhost:3000"
    return origin.rstrip("/") + "/reset-password"


def _account_for_email(email: str) -> dict | None:
    email = email.strip().lower()
    if (cloud := _cloud()) is not None:
        return cloud.find_auth_account(email)
    return find_user_by_email(email)


def request_password_reset(email: str) -> str | None:
    """Send an OTP only when the account exists. None means the public flow can continue."""
    email = email.strip().lower()
    if not email or "@" not in email:
        return None
    user = _account_for_email(email)
    if user is None:
        return None
    limited = otp_send_allowed(user["id"])
    if limited:
        return limited
    from .services import mail

    code = issue_password_otp(user["id"])
    sent = mail.send_otp(name=str(user.get("name") or ""), email=str(user.get("email") or email), code=code)
    if not sent:
        clear_password_otp(user["id"])
        return "Could not send the code. Check your email settings and try again."
    record_otp_send(user["id"])
    return None


def send_otp_for_user(user: dict) -> str | None:
    limited = otp_send_allowed(user["id"])
    if limited:
        return limited
    from .services import mail

    code = issue_password_otp(user["id"])
    sent = mail.send_otp(name=str(user.get("name") or ""), email=str(user["email"]), code=code)
    if not sent:
        clear_password_otp(user["id"])
        return "Could not send the code. Check your email settings and try again."
    record_otp_send(user["id"])
    return None


def verify_forgot_otp(email: str, code: str) -> str | None:
    user = _account_for_email(email)
    if user is None:
        return "That code is incorrect."
    return check_password_otp(user["id"], code)


def reset_forgot_otp(email: str, code: str, new_password: str) -> str | None:
    user = _account_for_email(email)
    if user is None:
        return "That code is incorrect."
    error = check_password_otp(user["id"], code, consume=True)
    if error:
        return error
    return set_password(user, new_password)


def complete_password_reset(*, new_password: str, access_token: str | None, token: str | None) -> str | None:
    if (cloud := _cloud()) is not None:
        if not (access_token or "").strip():
            return "This reset link is invalid. Request a new one."
        return cloud.reset_with_access_token(access_token.strip(), new_password)
    raw = (token or "").strip()
    if not raw:
        return "This reset link is invalid. Request a new one."
    with _reset_lock:
        row = _reset_tokens.get(raw)
        if row is None or row["exp"] < time.time():
            _reset_tokens.pop(raw, None)
            return "This reset link expired. Request a new one."
        user_id = row["user_id"]
        _reset_tokens.pop(raw, None)
    user = find_user_by_id(user_id)
    if user is None:
        return "This reset link is invalid. Request a new one."
    return set_password(user, new_password)


def set_password(user: dict, new_password: str) -> str | None:
    if (cloud := _cloud()) is not None:
        return cloud.set_password(user, new_password)
    with _lock:
        stored = next((row for row in _state["users"] if row["id"] == user["id"]), None)
        if stored is None:
            return "Account not found"
        stored["password"] = new_password
        stored["must_change_password"] = False
        _save()
        return None


def find_user_by_id(user_id: str) -> dict | None:
    with _lock:
        user = next((u for u in _state["users"] if u["id"] == user_id), None)
        return deepcopy(user) if user else None


# ---- employees -----------------------------------------------------------
def _is_removed(emp: dict | None) -> bool:
    return bool(emp and str(emp.get("deleted_at") or "").strip())


LEAVE_STATUS_TYPES = frozenset({"leave", "half-day"})
TIME_IN_ON_LEAVE_MESSAGE = "You are on leave today, so you cannot time in."


def on_leave_employee_ids(today: date | None = None) -> set[str]:
    day = (today or today_manila()).isoformat()
    try:
        rows = list_employee_requests()
    except Exception:
        return set()
    on_leave: set[str] = set()
    for item in rows:
        if str(item.get("status") or "") != "approved":
            continue
        if str(item.get("type") or "") not in LEAVE_STATUS_TYPES:
            continue
        start = str(item.get("start_date") or "")[:10]
        end = str(item.get("end_date") or start)[:10]
        employee_id = str(item.get("employee_id") or "")
        if employee_id and start and start <= day <= end:
            on_leave.add(employee_id)
    return on_leave


def with_employment_status(employee: dict, on_leave: set[str] | None = None) -> dict:
    row = dict(employee)
    if _is_removed(row):
        row["status"] = "inactive"
    elif row.get("id") in (on_leave if on_leave is not None else on_leave_employee_ids()):
        row["status"] = "on_leave"
    else:
        row["status"] = "active"
    return row


LAST_HUMAN_RESOURCES_MESSAGE = "Keep at least one Human Resources employee. That job is the admin account."
HUMAN_RESOURCES_FEE_ONLY = "Only the per day fee can be changed for Human Resources."
HUMAN_RESOURCES_KEEP_JOB = "The Human Resources job cannot be removed."
HUMAN_RESOURCES_PROTECTED_NAME = "Human Resources is a protected job title."
OWN_ACCOUNT_STAYS_ACTIVE = "You cannot set your own account as inactive."
OWN_SALARY_LOCKED = "You can't change your own salary. Ask another HR user to make this change."


def is_own_record(user: dict, employee_id: str) -> bool:
    own = str(user.get("employee_id") or "").strip()
    return bool(own) and own == str(employee_id).strip()


def is_human_resources_job(position: str) -> bool:
    return str(position or "").strip().casefold() == "human resources"


def role_for_position(position: str) -> str:
    """Human Resources runs the app. Every other job stays an employee."""
    return "admin" if is_human_resources_job(position) else "employee"


def active_human_resources_count() -> int:
    if (cloud := _cloud()) is not None:
        return cloud.active_human_resources_count()
    with _lock:
        return sum(
            1
            for emp in _state["employees"].values()
            if not _is_removed(emp) and is_human_resources_job(str(emp.get("position") or ""))
        )


def _sync_login_for_job(employee_id: str, position: str) -> None:
    title = position.strip()
    role = role_for_position(title)
    for user in _state["users"]:
        if user.get("employee_id") == employee_id:
            user["role"] = role
            user["position"] = title


def account_may_sign_in(user: dict | None) -> bool:
    if not user:
        return False
    employee_id = user.get("employee_id")
    if not employee_id:
        return True
    employee = get_employee(str(employee_id))
    return employee is not None and not _is_removed(employee)


def _public_employee(emp: dict) -> dict:
    user = next((row for row in _state["users"] if row.get("employee_id") == emp["id"]), None)
    viewed = deepcopy(emp)
    viewed["email"] = user["email"] if user else ""
    viewed["location"] = str(user.get("location") or "") if user else ""
    viewed["phone"] = str(user.get("phone") or "") if user else ""
    viewed["photo"] = str(user.get("photo") or "") if user else ""
    viewed["shift_end"] = shift_end_hhmm(emp)
    viewed["role"] = str(user.get("role") or role_for_position(str(emp.get("position") or ""))) if user else role_for_position(str(emp.get("position") or ""))
    return viewed


def _clean_breaks(raw) -> list[dict]:
    if not isinstance(raw, list):
        return []
    breaks = []
    for item in raw:
        if not isinstance(item, dict) or not item.get("start"):
            continue
        breaks.append({"start": str(item["start"]), "end": str(item["end"]) if item.get("end") else None})
    return breaks


def _punch_fields(row: dict | None) -> dict:
    time_in = (row or {}).get("time_in") or None
    time_out = (row or {}).get("time_out") or None
    breaks = _clean_breaks((row or {}).get("breaks"))
    on_break = bool(time_in and not time_out and breaks and breaks[-1]["end"] is None)
    return {
        "clock_status": "in" if time_in and not time_out else "out",
        "time_in": time_in,
        "time_out": time_out,
        "on_break": on_break,
        "breaks": breaks,
        "earnings": None,
        "needs_review": bool((row or {}).get("needs_review") and time_out),
    }


def _employee_punch(employee_id: str, work_date: date | str, row: dict | None) -> dict:
    from .clock import day_earnings, punch_day_fee

    fields = _punch_fields(row)
    emp = _state["employees"].get(employee_id)
    if not emp:
        return fields
    day = work_date if isinstance(work_date, date) else date.fromisoformat(str(work_date)[:10])
    fields["earnings"] = day_earnings(
        fields,
        day,
        per_day_fee=punch_day_fee(row, float(emp["per_day_fee"])),
        ot_hourly_rate=float(_state["settings"]["ot_hourly_rate"]),
        rest_day=day.weekday() not in set(emp["work_days"]),
        holiday=day in _state["settings"]["holidays"],
        ot_windows=approved_overtime_windows(day, _approved_overtime(employee_id)),
    )
    return fields


def _blank_punch() -> dict:
    return {"time_in": None, "time_out": None, "breaks": []}


def _load_staff_punches(raw) -> dict:
    punches: dict[str, dict] = {}
    if not isinstance(raw, dict):
        return punches
    for user_id, days in raw.items():
        if not isinstance(days, dict):
            continue
        punches[str(user_id)] = {
            str(day): {
                "time_in": item.get("time_in") or None,
                "time_out": item.get("time_out") or None,
                "breaks": _clean_breaks(item.get("breaks")),
                **({"needs_review": True} if item.get("needs_review") else {}),
            }
            for day, item in days.items()
            if isinstance(item, dict)
        }
    return punches


def _today_key() -> str:
    return today_manila_iso()


def _payable_days() -> dict[str, set[date]]:
    """Dates with both time in and time out. Attendance without punches is not paid."""
    payable: dict[str, set[date]] = {}
    for employee_id, by_day in _state.get("punches", {}).items():
        if not isinstance(by_day, dict):
            continue
        days: set[date] = set()
        for day, row in by_day.items():
            if not punch_complete(row if isinstance(row, dict) else None):
                continue
            try:
                days.add(date.fromisoformat(str(day)[:10]))
            except ValueError:
                continue
        if days:
            payable[str(employee_id)] = days
    return payable


def _employee_id_for_user(user_id: str) -> str | None:
    user = next((row for row in _state.get("users", []) if row.get("id") == user_id), None)
    employee_id = (user or {}).get("employee_id")
    return str(employee_id) if employee_id else None


def _approved_overtime(employee_id: str | None) -> list[dict]:
    if not employee_id:
        return []
    approved = [
        item
        for item in _state.get("employee_requests", [])
        if item.get("employee_id") == employee_id
        and item.get("type") == "overtime"
        and item.get("status") == "approved"
    ]
    for item in _state.get("hr_overtime_requests", []):
        if (
            item.get("employee_id") == employee_id
            and item.get("status") == "accepted"
            and item.get("time_from")
            and item.get("time_to")
        ):
            approved.append(
                {
                    "type": "overtime",
                    "status": "approved",
                    "schedule": [
                        {
                            "work_date": item["work_date"],
                            "time_from": item["time_from"],
                            "time_to": item["time_to"],
                        }
                    ],
                }
            )
    return approved


def _is_rest_day(employee: dict | None, work_date: date | str) -> bool:
    work_days = {int(d) for d in ((employee or {}).get("work_days") or [])}
    if not work_days:
        return False
    day = date.fromisoformat(str(work_date)[:10]) if isinstance(work_date, str) else work_date
    return day.weekday() not in work_days


def _auto_close_at(employee_id: str | None, work_date: date | str):
    emp = _state["employees"].get(employee_id) if employee_id else None
    return approved_overtime_close(work_date, _approved_overtime(employee_id), rest_day=_is_rest_day(emp, work_date))


def time_in_closed_message(close_at: datetime) -> str:
    label = close_at.strftime("%I:%M %p").lstrip("0")
    return f"Time in is closed after {label} today. File an overtime request to work later."


REST_DAY_MESSAGE = (
    "Today is not on your work schedule. File an overtime request for this day "
    "and wait for HR to approve it before you time in."
)


def _covers_day(approved: list[dict], day_key: str) -> bool:
    """True when an approved overtime request has a schedule entry on that day."""
    return any(
        str(item.get("work_date") or "")[:10] == day_key
        for request in approved
        for item in (request.get("schedule") or [])
        if isinstance(item, dict)
    )


def rest_day_block(employee_id: str | None, day: date | None = None) -> str | None:
    """A message when `day` is not one of the employee's work days, else None.

    An approved overtime request for that day, or HR's overtime request the employee
    accepted, opens time in for that day only. Accounts with no schedule are not limited.
    """
    if not employee_id:
        return None
    day = day or date.fromisoformat(_today_key())
    employee = get_employee(employee_id)
    work_days = (employee or {}).get("work_days") or []
    if not work_days or day.weekday() in {int(value) for value in work_days}:
        return None
    key = day.isoformat()
    if (cloud := _cloud()) is not None:
        approved = cloud.approved_overtime_for(employee_id)
        if approved is None:
            # Overtime could not be read. Do not lock someone out who may be approved.
            return None
    else:
        with _lock:
            approved = _approved_overtime(employee_id)
    if _covers_day(approved, key):
        return None
    try:
        sent_by_hr = list_hr_overtime(employee_id)
    except RequestsNotReady:
        sent_by_hr = []
    if any(row.get("work_date") == key and row.get("status") == "accepted" for row in sent_by_hr):
        return None
    return REST_DAY_MESSAGE


def time_in_block(employee_id: str | None) -> str | None:
    """A message when today is off the schedule or its automatic time-out has passed, else None."""
    off_schedule = rest_day_block(employee_id)
    if off_schedule:
        return off_schedule
    today = _today_key()
    if (cloud := _cloud()) is not None:
        requests = cloud.approved_overtime_for(employee_id) if employee_id else []
        if requests is None:
            return None
        emp = cloud.get_employee(employee_id) if employee_id else None
        close_at = approved_overtime_close(today, requests, rest_day=_is_rest_day(emp, today))
    else:
        with _lock:
            close_at = _auto_close_at(employee_id, today)
    if time_in_closed(today, close_at=close_at):
        return time_in_closed_message(close_at)
    return None


def _auto_close_open_punches() -> None:
    """Stamp 5:00 PM, or an approved overtime end, on punches still open."""
    changed = False
    for employee_id, days in _state.get("punches", {}).items():
        if not isinstance(days, dict):
            continue
        emp = _state["employees"].get(employee_id)
        fee = float(emp["per_day_fee"]) if emp else None
        for day, row in days.items():
            if isinstance(row, dict) and close_open_punch(row, day, close_at=_auto_close_at(employee_id, day)):
                if fee is not None:
                    row.setdefault("per_day_fee", fee)
                changed = True
    for user_id, days in _state.setdefault("staff_punches", {}).items():
        if not isinstance(days, dict):
            continue
        employee_id = _employee_id_for_user(user_id)
        for day, row in days.items():
            if isinstance(row, dict) and close_open_punch(row, day, close_at=_auto_close_at(employee_id, day)):
                changed = True
    if changed:
        _save()


def _fee_for_title(title: str, employees: dict, stored: object = None) -> float:
    try:
        fee = float(stored)
        if fee > 0:
            return fee
    except (TypeError, ValueError):
        pass
    key = title.strip().casefold()
    for emp in employees.values():
        if str(emp.get("position") or "").strip().casefold() == key:
            try:
                fee = float(emp.get("per_day_fee") or 0)
            except (TypeError, ValueError):
                fee = 0
            if fee > 0:
                return fee
    return 1000.0


def _days_or_default(raw) -> list[int]:
    if not isinstance(raw, list):
        return [0, 1, 2, 3, 4]
    cleaned: list[int] = []
    for item in raw:
        try:
            day = int(item)
        except (TypeError, ValueError):
            continue
        if 0 <= day <= 6 and day not in cleaned:
            cleaned.append(day)
    return sorted(cleaned) or [0, 1, 2, 3, 4]


def _clean_work_days(days) -> list[int] | str:
    if days is None:
        return [0, 1, 2, 3, 4]
    cleaned: list[int] = []
    for item in days:
        try:
            day = int(item)
        except (TypeError, ValueError):
            return "work_days must contain values from 0 (Mon) to 6 (Sun)"
        if day < 0 or day > 6:
            return "work_days must contain values from 0 (Mon) to 6 (Sun)"
        if day not in cleaned:
            cleaned.append(day)
    cleaned.sort()
    if not cleaned:
        return "Choose at least one work day."
    return cleaned


def _role_out(role: dict, used: int = 0) -> dict:
    return {
        "id": role["id"],
        "title": role["title"],
        "per_day_fee": float(role.get("per_day_fee") or 1000),
        "work_days": _days_or_default(role.get("work_days")),
        "employee_count": used,
    }


def _load_job_roles(raw, employees: dict) -> list[dict]:
    roles: list[dict] = []
    seen: set[str] = set()
    if isinstance(raw, list):
        for item in raw:
            title = ""
            role_id = ""
            stored_fee = None
            if isinstance(item, str):
                title = item.strip()
            elif isinstance(item, dict):
                title = str(item.get("title") or "").strip()
                role_id = str(item.get("id") or "").strip()
                stored_fee = item.get("per_day_fee")
            key = title.casefold()
            if not title or key in seen:
                continue
            seen.add(key)
            roles.append(
                {
                    "id": role_id or f"jr-{len(roles) + 1}",
                    "title": title,
                    "per_day_fee": _fee_for_title(title, employees, stored_fee),
                    "work_days": _days_or_default(item.get("work_days") if isinstance(item, dict) else None),
                }
            )
    for emp in employees.values():
        title = str(emp.get("position") or "").strip()
        key = title.casefold()
        if not title or key in seen:
            continue
        seen.add(key)
        roles.append(
            {
                "id": f"jr-{len(roles) + 1}",
                "title": title,
                "per_day_fee": _fee_for_title(title, employees),
                "work_days": [0, 1, 2, 3, 4],
            }
        )
    return roles


def _next_job_id(roles: list[dict]) -> str:
    numbers = [int(row["id"][3:]) for row in roles if str(row.get("id", "")).startswith("jr-") and str(row["id"])[3:].isdigit()]
    return f"jr-{(max(numbers) if numbers else 0) + 1}"


def _role_usage() -> dict[str, int]:
    counts: dict[str, int] = {}
    for emp in _state["employees"].values():
        if _is_removed(emp):
            continue
        key = str(emp.get("position") or "").strip().casefold()
        if key:
            counts[key] = counts.get(key, 0) + 1
    return counts


def _ensure_job_title(title: str, per_day_fee: float | None = None) -> None:
    title = title.strip()
    if not title:
        return
    key = title.casefold()
    roles = _state.setdefault("job_roles", [])
    if any(str(row.get("title") or "").strip().casefold() == key for row in roles):
        return
    roles.append(
        {
            "id": _next_job_id(roles),
            "title": title,
            "per_day_fee": float(per_day_fee) if per_day_fee and per_day_fee > 0 else _fee_for_title(title, _state["employees"]),
            "work_days": [0, 1, 2, 3, 4],
        }
    )


def list_job_roles() -> list[dict]:
    if (cloud := _cloud()) is not None:
        return cloud.list_job_roles()
    with _lock:
        usage = _role_usage()
        rows = []
        for role in _state.get("job_roles") or []:
            used = usage.get(str(role.get("title") or "").strip().casefold(), 0)
            rows.append(_role_out(role, used))
        rows.sort(key=lambda row: str(row["title"]).lower())
        return rows


def add_job_role(title: str, per_day_fee: float, work_days: list[int] | None = None) -> dict | str:
    title = title.strip()
    if not title:
        return "Enter a job title."
    if per_day_fee <= 0:
        return "Per day fee must be greater than 0."
    days = _clean_work_days(work_days)
    if isinstance(days, str):
        return days
    if (cloud := _cloud()) is not None:
        return cloud.add_job_role(title, per_day_fee, days)
    with _lock:
        key = title.casefold()
        roles = _state.setdefault("job_roles", [])
        if any(str(row.get("title") or "").strip().casefold() == key for row in roles):
            return "That job already exists."
        role = {"id": _next_job_id(roles), "title": title, "per_day_fee": float(per_day_fee), "work_days": days}
        roles.append(role)
        _save()
        return _role_out(role, 0)


def update_job_role(
    role_id: str,
    per_day_fee: float | None = None,
    title: str | None = None,
    work_days: list[int] | None = None,
) -> dict | str:
    if per_day_fee is not None and per_day_fee <= 0:
        return "Per day fee must be greater than 0."
    days = None if work_days is None else _clean_work_days(work_days)
    if isinstance(days, str):
        return days
    next_title = title.strip() if title else None
    if title is not None and not next_title:
        return "Enter a job title."
    if (cloud := _cloud()) is not None:
        return cloud.update_job_role(role_id, title=next_title, per_day_fee=per_day_fee, work_days=days)
    with _lock:
        roles = _state.setdefault("job_roles", [])
        role = next((row for row in roles if row["id"] == role_id), None)
        if role is None:
            return "Job not found"
        old_title = str(role.get("title") or "").strip()
        if is_human_resources_job(old_title):
            renamed = bool(next_title and next_title.casefold() != old_title.casefold())
            current_days = sorted(int(day) for day in (role.get("work_days") or []))
            days_changed = days is not None and sorted(days) != current_days
            if renamed or days_changed:
                return HUMAN_RESOURCES_FEE_ONLY
        if next_title and next_title.casefold() != old_title.casefold():
            if is_human_resources_job(next_title):
                return HUMAN_RESOURCES_PROTECTED_NAME
            if any(
                str(row.get("title") or "").strip().casefold() == next_title.casefold() and row["id"] != role_id
                for row in roles
            ):
                return "That job already exists."
            for emp in _state["employees"].values():
                if str(emp.get("position") or "").strip().casefold() == old_title.casefold():
                    emp["position"] = next_title
                    for user in _state["users"]:
                        if user.get("employee_id") == emp["id"]:
                            user["position"] = next_title
            role["title"] = next_title
        if per_day_fee is not None:
            role["per_day_fee"] = float(per_day_fee)
        if days is not None:
            role["work_days"] = days
        _save()
        used = _role_usage().get(str(role.get("title") or "").strip().casefold(), 0)
        return _role_out(role, used)


def remove_job_role(role_id: str) -> str | None:
    if (cloud := _cloud()) is not None:
        return cloud.remove_job_role(role_id)
    with _lock:
        roles = _state.setdefault("job_roles", [])
        role = next((row for row in roles if row["id"] == role_id), None)
        if role is None:
            return "Job not found"
        if is_human_resources_job(str(role.get("title") or "")):
            return HUMAN_RESOURCES_KEEP_JOB
        used = _role_usage().get(str(role.get("title") or "").strip().casefold(), 0)
        if used:
            return "This job is assigned to an employee. Reassign them first."
        _state["job_roles"] = [row for row in roles if row["id"] != role_id]
        _save()
        return None


def list_employees(*, include_deleted: bool = False) -> list[dict]:
    if (cloud := _cloud()) is not None:
        return cloud.list_employees(include_deleted=include_deleted)
    with _lock:
        _auto_close_open_punches()
        return [
            {**_public_employee(emp), **_employee_punch(emp["id"], _today_key(), _state.get("punches", {}).get(emp["id"], {}).get(_today_key()))}
            for emp in _state["employees"].values()
            if include_deleted or not _is_removed(emp)
        ]


def get_employee(employee_id: str) -> dict | None:
    if (cloud := _cloud()) is not None:
        return cloud.get_employee(employee_id)
    with _lock:
        emp = _state["employees"].get(employee_id)
        return deepcopy(emp) if emp else None


def login_email_for_employee(employee_id: str) -> str:
    """Local login email. Cloud already puts the email on get_employee."""
    if _cloud() is not None:
        return ""
    with _lock:
        user = next((row for row in _state["users"] if row.get("employee_id") == employee_id), None)
        return str(user["email"] if user else "").strip()


def add_employee(
    *,
    name: str,
    position: str,
    department: str,
    per_day_fee: float,
    email: str,
    password: str,
    work_days: list[int],
) -> dict | None:
    """Create an employee and a login. Returns None when the email is already used."""
    if (cloud := _cloud()) is not None:
        return cloud.add_employee(
            name=name,
            position=position,
            department=department,
            per_day_fee=per_day_fee,
            email=email,
            password=password,
            work_days=work_days,
        )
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
            "department": department.strip(),
            "per_day_fee": per_day_fee,
            "work_days": sorted(set(work_days)),
            "created_at": now_manila_iso(),
            "deleted_at": "",
            "inactive_reason": "",
            "inactive_notes": "",
        }
        _state["employees"][employee_id] = employee
        _state["attendance"][employee_id] = set()
        _ensure_job_title(employee["position"], employee["per_day_fee"])
        _push_notification(
            "New employee added",
            f"{employee['name']} was added as {employee['position']}.",
            "employee",
        )
        _state["users"].append(
            {
                "id": f"u-emp-{(max(user_numbers) if user_numbers else 0) + 1}",
                "email": email,
                "password": password,
                "name": name.strip(),
                "role": role_for_position(employee["position"]),
                "employee_id": employee_id,
                "position": position.strip(),
                "location": "",
                "phone": "",
                "must_change_password": True,
                "must_complete_profile": True,
            }
        )
        _save()
        return _public_employee(employee)


def remove_employee(employee_id: str, *, reason: str, notes: str = "") -> bool:
    if (cloud := _cloud()) is not None:
        return cloud.remove_employee(employee_id, reason=reason, notes=notes)
    with _lock:
        emp = _state["employees"].get(employee_id)
        if emp is None or _is_removed(emp):
            return False
        emp["deleted_at"] = now_manila_iso()
        emp["inactive_reason"] = reason
        emp["inactive_notes"] = notes
        _push_notification(
            "Employee set as inactive",
            f"{emp['name']} was set as inactive ({reason}).",
            "employee",
        )
        _save()
        return True


def restore_employee(employee_id: str) -> bool:
    if (cloud := _cloud()) is not None:
        return cloud.restore_employee(employee_id)
    with _lock:
        emp = _state["employees"].get(employee_id)
        if emp is None or not _is_removed(emp):
            return False
        emp["deleted_at"] = ""
        emp["inactive_reason"] = ""
        emp["inactive_notes"] = ""
        _push_notification(
            "Employee set as active",
            f"{emp['name']} was set as active again.",
            "employee",
        )
        _save()
        return True


def update_employee(
    employee_id: str,
    *,
    per_day_fee: float | None,
    work_days: list[int] | None,
    position: str | None = None,
    department: str | None = None,
    audit: list[dict] | None = None,
) -> dict | None:
    """Save employment changes. `audit` rows are saved in the same write, so neither saves without the other."""
    if (cloud := _cloud()) is not None:
        return cloud.update_employee(
            employee_id,
            per_day_fee=per_day_fee,
            work_days=work_days,
            position=position,
            department=department,
            audit=audit,
        )
    with _lock:
        emp = _state["employees"].get(employee_id)
        if emp is None or _is_removed(emp):
            return None
        previous_title = str(emp.get("position") or "")
        previous_fee = float(emp["per_day_fee"])
        if per_day_fee is not None and round(float(per_day_fee), 2) != round(previous_fee, 2):
            _freeze_punch_rates(employee_id, previous_fee)
            emp["per_day_fee"] = per_day_fee
        elif per_day_fee is not None:
            emp["per_day_fee"] = per_day_fee
        if work_days is not None:
            emp["work_days"] = sorted(set(work_days))
        if position is not None:
            emp["position"] = position.strip()
            _ensure_job_title(emp["position"], emp["per_day_fee"])
            _sync_login_for_job(employee_id, emp["position"])
        if department is not None:
            emp["department"] = department.strip()
        _append_audit(audit)
        _notify_employment_edit(emp["name"], previous_title, emp["position"], previous_fee, float(emp["per_day_fee"]))
        _save()
        return _public_employee(emp)


# ---- attendance ----------------------------------------------------------
def today_punch(employee_id: str) -> dict | None:
    """Today's time in and time out. None when the employee does not exist."""
    if (cloud := _cloud()) is not None:
        return cloud.today_punch(employee_id)
    with _lock:
        if employee_id not in _state["employees"]:
            return None
        _auto_close_open_punches()
        row = _state.get("punches", {}).get(employee_id, {}).get(_today_key())
        return _employee_punch(employee_id, _today_key(), row)


def time_history(employee_id: str, year: int) -> list[dict] | None:
    """Time records for one calendar year, newest first. None when the employee does not exist."""
    if (cloud := _cloud()) is not None:
        try:
            return cloud.time_history(employee_id, year)
        except Exception as exc:
            if type(exc).__name__ == "APIError" and "does not exist" in str(exc):
                raise TimeTrackingNotReady("Time tracking is not ready yet. Update the database first.") from exc
            raise
    with _lock:
        if employee_id not in _state["employees"]:
            return None
        _auto_close_open_punches()
        prefix = f"{year:04d}-"
        rows = [
            {"work_date": day, **_employee_punch(employee_id, day, row)}
            for day, row in _state.get("punches", {}).get(employee_id, {}).items()
            if str(day).startswith(prefix)
        ]
        rows.sort(key=lambda item: item["work_date"], reverse=True)
        return rows


def _staff_cloud(method, user_id: str):
    try:
        return method(user_id)
    except Exception as exc:
        if type(exc).__name__ == "APIError" and "does not exist" in str(exc):
            raise TimeTrackingNotReady("HR time in is not ready yet. Update the database first.") from exc
        raise


def _staff_known(user_id: str) -> bool:
    return any(user["id"] == user_id and user.get("role") == "admin" for user in _state["users"])


def staff_today(user_id: str) -> dict | None:
    """Today's time record for an HR account. None when that account does not exist."""
    if (cloud := _cloud()) is not None:
        return _staff_cloud(cloud.staff_today, user_id)
    with _lock:
        if not _staff_known(user_id):
            return None
        _auto_close_open_punches()
        row = _state.setdefault("staff_punches", {}).get(user_id, {}).get(_today_key())
        return _punch_fields(row)


def staff_history(user_id: str, year: int) -> list[dict] | None:
    if (cloud := _cloud()) is not None:
        return _staff_cloud(lambda uid: cloud.staff_history(uid, year), user_id)
    with _lock:
        if not _staff_known(user_id):
            return None
        _auto_close_open_punches()
        prefix = f"{year:04d}-"
        rows = [
            {"work_date": day, **_punch_fields(row)}
            for day, row in _state.setdefault("staff_punches", {}).get(user_id, {}).items()
            if str(day).startswith(prefix)
        ]
        rows.sort(key=lambda item: item["work_date"], reverse=True)
        return rows


def staff_time_in(user_id: str) -> dict | None:
    if (cloud := _cloud()) is not None:
        return _staff_cloud(cloud.staff_time_in, user_id)
    with _lock:
        if not _staff_known(user_id):
            return None
        key = _today_key()
        by_day = _state.setdefault("staff_punches", {}).setdefault(user_id, {})
        row = by_day.get(key) or _blank_punch()
        if not row.get("time_in"):
            row["time_in"] = now_manila_iso()
            row["time_out"] = None
            row.setdefault("breaks", [])
            by_day[key] = row
            _save()
        return _punch_fields(row)


def staff_start_break(user_id: str) -> dict | None | bool | str:
    if (cloud := _cloud()) is not None:
        return _staff_cloud(cloud.staff_start_break, user_id)
    with _lock:
        if not _staff_known(user_id):
            return None
        row = _state.setdefault("staff_punches", {}).get(user_id, {}).get(_today_key())
        if not row or not row.get("time_in"):
            return False
        if row.get("time_out"):
            return "Time out is already saved"
        breaks = row.setdefault("breaks", [])
        if breaks and not breaks[-1].get("end"):
            return "Already on break"
        breaks.append({"start": now_manila_iso(), "end": None})
        _save()
        return _punch_fields(row)


def staff_end_break(user_id: str) -> dict | None | bool | str:
    if (cloud := _cloud()) is not None:
        return _staff_cloud(cloud.staff_end_break, user_id)
    with _lock:
        if not _staff_known(user_id):
            return None
        row = _state.setdefault("staff_punches", {}).get(user_id, {}).get(_today_key())
        if not row or not row.get("time_in"):
            return False
        if row.get("time_out"):
            return "Time out is already saved"
        breaks = row.get("breaks") or []
        if not breaks or breaks[-1].get("end"):
            return "Start a break first"
        breaks[-1]["end"] = now_manila_iso()
        _save()
        return _punch_fields(row)


def staff_time_out(user_id: str) -> dict | None | bool:
    if (cloud := _cloud()) is not None:
        return _staff_cloud(cloud.staff_time_out, user_id)
    with _lock:
        if not _staff_known(user_id):
            return None
        _auto_close_open_punches()
        key = _today_key()
        row = _state.setdefault("staff_punches", {}).get(user_id, {}).get(key)
        if not row or not row.get("time_in"):
            return False
        if not row.get("time_out"):
            if close_open_punch(row, key, close_at=_auto_close_at(_employee_id_for_user(user_id), key)):
                _save()
                return _punch_fields(row)
            now = now_manila_iso()
            breaks = row.get("breaks") or []
            if breaks and not breaks[-1].get("end"):
                breaks[-1]["end"] = now
            row["time_out"] = now
            _save()
        return _punch_fields(row)


def team_attendance(work_date: str) -> list[dict]:
    """Every employee's time in and time out on one date."""
    if (cloud := _cloud()) is not None:
        try:
            return cloud.team_attendance(work_date)
        except Exception as exc:
            if type(exc).__name__ == "APIError" and "does not exist" in str(exc):
                raise TimeTrackingNotReady("Time tracking is not ready yet. Update the database first.") from exc
            raise
    with _lock:
        _auto_close_open_punches()
        rows = []
        for employee in sorted(_state["employees"].values(), key=lambda item: item["name"].lower()):
            punch = _state.get("punches", {}).get(employee["id"], {}).get(work_date)
            rows.append(
                {
                    "employee_id": employee["id"],
                    "name": employee["name"],
                    "position": employee["position"],
                    "work_date": work_date,
                    **_employee_punch(employee["id"], work_date, punch),
                }
            )
        return rows


ATTENDANCE_PAID_MESSAGE = "This day is already paid, so its attendance can't be changed."


def snapshot_dates(snapshot: dict | None) -> set[date] | None:
    """The work dates a paid snapshot covers, or None when the snapshot does not list them."""
    if not isinstance(snapshot, dict):
        return None
    found: set[str] = set()
    for day in snapshot.get("days") or []:
        if isinstance(day, dict) and day.get("work_date"):
            found.add(str(day["work_date"])[:10])
    for key in ("regular_dates", "ot_dates", "holiday_dates"):
        found |= {str(day)[:10] for day in snapshot.get(key) or []}
    dates = set()
    for day in found:
        try:
            dates.add(date.fromisoformat(day))
        except ValueError:
            continue
    return dates or None


def paid_dates(legacy_paid: bool, snapshot: dict | None, payouts: list[dict], worked: list[date] | set[date]) -> set[date]:
    """Work dates already paid in one employee month: an older paid month plus every payout."""
    covered: set[date] = set()
    if legacy_paid:
        covered |= snapshot_dates(snapshot) or set(worked)
    for payout in payouts:
        for day in payout.get("work_dates") or []:
            try:
                covered.add(date.fromisoformat(str(day)[:10]))
            except ValueError:
                continue
    return covered


def _month_payouts(employee_id: str, month: str) -> list[dict]:
    return [
        item
        for item in _state.get("payouts") or []
        if item.get("employee_id") == employee_id and item.get("month") == month
    ]


def _day_is_paid(employee_id: str, work_date: str) -> bool:
    month = work_date[:7]
    day = date.fromisoformat(work_date[:10])
    legacy = bool(_state["payments"].get((employee_id, month), False))
    snapshot = _state.get("payroll_snapshots", {}).get((employee_id, month))
    if legacy and snapshot_dates(snapshot) is None:
        return True
    return day in paid_dates(legacy, snapshot, _month_payouts(employee_id, month), [])


def correct_time_out(employee_id: str, work_date: str, value: str) -> dict | None | str:
    """HR sets the real time out on one employee day. None when the employee does not exist.

    Returns {"before": old time out, "row": attendance row} or an error message.
    """
    from .clock import correct_time_out as apply_correction

    if (cloud := _cloud()) is not None:
        return _call_cloud(lambda eid: cloud.correct_time_out(eid, work_date, value), employee_id)
    with _lock:
        employee = _state["employees"].get(employee_id)
        if employee is None:
            return None
        _auto_close_open_punches()
        if _day_is_paid(employee_id, work_date):
            return ATTENDANCE_PAID_MESSAGE
        row = _state.get("punches", {}).get(employee_id, {}).get(work_date)
        before = (row or {}).get("time_out")
        error = apply_correction(row, work_date, value)
        if error:
            return error
        assert row is not None
        row.setdefault("per_day_fee", float(employee["per_day_fee"]))
        _save()
        return {
            "before": before,
            "row": {
                "employee_id": employee_id,
                "name": employee["name"],
                "position": employee["position"],
                "work_date": work_date,
                **_employee_punch(employee_id, work_date, row),
            },
        }


REVIEW_NOTHING_MESSAGE = "This day has no time out to review."
ALREADY_REVIEWED_MESSAGE = "This day is already reviewed."


def mark_time_out_reviewed(employee_id: str, work_date: str) -> dict | None | str:
    """HR confirms an automatic time out was checked, keeping the time and pay as they are.

    Allowed on a paid month, because nothing that is paid changes. None when the employee
    does not exist; otherwise the attendance row or an error message.
    """
    if (cloud := _cloud()) is not None:
        return _call_cloud(lambda eid: cloud.mark_time_out_reviewed(eid, work_date), employee_id)
    with _lock:
        employee = _state["employees"].get(employee_id)
        if employee is None:
            return None
        _auto_close_open_punches()
        row = _state.get("punches", {}).get(employee_id, {}).get(work_date)
        if not row or not row.get("time_out"):
            return REVIEW_NOTHING_MESSAGE
        if not row.get("needs_review"):
            return ALREADY_REVIEWED_MESSAGE
        row["needs_review"] = False
        _save()
        return {
            "employee_id": employee_id,
            "name": employee["name"],
            "position": employee["position"],
            "work_date": work_date,
            **_employee_punch(employee_id, work_date, row),
        }


def _call_cloud(method, employee_id: str):
    try:
        return method(employee_id)
    except Exception as exc:
        if type(exc).__name__ == "APIError" and "does not exist" in str(exc):
            raise TimeTrackingNotReady("Time tracking is not ready yet. Update the database first.") from exc
        raise


def time_in(employee_id: str) -> dict | None | str:
    """Record today's time in. A second tap keeps the first time."""
    if employee_id in on_leave_employee_ids():
        return TIME_IN_ON_LEAVE_MESSAGE
    if (cloud := _cloud()) is not None:
        return _call_cloud(cloud.time_in, employee_id)
    with _lock:
        if employee_id not in _state["employees"]:
            return None
        today = today_manila()
        key = today.isoformat()
        by_day = _state.setdefault("punches", {}).setdefault(employee_id, {})
        row = by_day.get(key) or _blank_punch()
        if not row.get("time_in"):
            row["time_in"] = now_manila_iso()
            row["time_out"] = None
            row.setdefault("breaks", [])
            row["per_day_fee"] = float(_state["employees"][employee_id]["per_day_fee"])
            by_day[key] = row
            _state["attendance"].setdefault(employee_id, set()).add(today)
            _save()
        return _employee_punch(employee_id, key, row)


def start_break(employee_id: str) -> dict | None | bool | str:
    """Start a break. False when the employee has not timed in."""
    if (cloud := _cloud()) is not None:
        return _call_cloud(cloud.start_break, employee_id)
    with _lock:
        if employee_id not in _state["employees"]:
            return None
        row = _state.get("punches", {}).get(employee_id, {}).get(_today_key())
        if not row or not row.get("time_in"):
            return False
        if row.get("time_out"):
            return "Time out is already saved"
        breaks = row.setdefault("breaks", [])
        if breaks and not breaks[-1].get("end"):
            return "Already on break"
        breaks.append({"start": now_manila_iso(), "end": None})
        _save()
        return _employee_punch(employee_id, _today_key(), row)


def end_break(employee_id: str) -> dict | None | bool | str:
    """End the open break. False when the employee has not timed in."""
    if (cloud := _cloud()) is not None:
        return _call_cloud(cloud.end_break, employee_id)
    with _lock:
        if employee_id not in _state["employees"]:
            return None
        row = _state.get("punches", {}).get(employee_id, {}).get(_today_key())
        if not row or not row.get("time_in"):
            return False
        if row.get("time_out"):
            return "Time out is already saved"
        breaks = row.get("breaks") or []
        if not breaks or breaks[-1].get("end"):
            return "Start a break first"
        breaks[-1]["end"] = now_manila_iso()
        _save()
        return _employee_punch(employee_id, _today_key(), row)


def time_out(employee_id: str) -> dict | None | bool:
    """Record today's time out. False when the employee has not timed in."""
    if (cloud := _cloud()) is not None:
        return _call_cloud(cloud.time_out, employee_id)
    with _lock:
        if employee_id not in _state["employees"]:
            return None
        _auto_close_open_punches()
        key = _today_key()
        row = _state.get("punches", {}).get(employee_id, {}).get(key)
        if not row or not row.get("time_in"):
            return False
        if not row.get("time_out"):
            if close_open_punch(row, key, close_at=_auto_close_at(employee_id, key)):
                row.setdefault("per_day_fee", float(_state["employees"][employee_id]["per_day_fee"]))
                _save()
                return _employee_punch(employee_id, key, row)
            now = now_manila_iso()
            breaks = row.get("breaks") or []
            if breaks and not breaks[-1].get("end"):
                breaks[-1]["end"] = now
            row["time_out"] = now
            row.setdefault("per_day_fee", float(_state["employees"][employee_id]["per_day_fee"]))
            _save()
        return _employee_punch(employee_id, key, row)


def get_days_worked(employee_id: str, month: str) -> list[date]:
    """Dates worked by the employee in 'YYYY-MM', sorted."""
    if (cloud := _cloud()) is not None:
        return cloud.get_days_worked(employee_id, month)
    with _lock:
        _auto_close_open_punches()
        days = _payable_days().get(employee_id, set())
        return sorted(day for day in days if _month_key(day) == month)


def employee_history(employee_id: str) -> dict:
    """Every worked day and pay flag for one employee, plus the shared rates."""
    if (cloud := _cloud()) is not None:
        return cloud.employee_history(employee_id)
    with _lock:
        _auto_close_open_punches()
        days = sorted(_payable_days().get(employee_id, set()))
        punches: dict[date, dict] = {}
        for day, row in (_state.get("punches", {}).get(employee_id) or {}).items():
            if not isinstance(row, dict) or not punch_complete(row):
                continue
            try:
                punches[date.fromisoformat(str(day)[:10])] = row
            except ValueError:
                continue
        paid = {
            month: flag
            for (emp, month), flag in _state["payments"].items()
            if emp == employee_id
        }
        totals = {
            month: amount
            for (emp, month), amount in _state.get("salary_overrides", {}).items()
            if emp == employee_id
        }
        payouts: dict[str, list[dict]] = {}
        for item in _state.get("payouts") or []:
            if item.get("employee_id") == employee_id:
                payouts.setdefault(str(item.get("month")), []).append(item)
        return {
            "days": days,
            "punches": punches,
            "paid": paid,
            "payouts": payouts,
            "snapshots": {
                month: snap
                for (emp, month), snap in _state.get("payroll_snapshots", {}).items()
                if emp == employee_id and isinstance(snap, dict)
            },
            "holidays": set(_state["settings"]["holidays"]),
            "hourly": float(_state["settings"]["ot_hourly_rate"]),
            "holiday_rate": 2.0,
            "totals": totals,
            "period_totals": {
                pkey: deepcopy(entry)
                for (emp, pkey), entry in _state.get("period_totals", {}).items()
                if emp == employee_id
            },
        }


def available_months() -> list[str]:
    if (cloud := _cloud()) is not None:
        return cloud.available_months()
    with _lock:
        _auto_close_open_punches()
        months = {_month_key(day) for days in _payable_days().values() for day in days}
        return sorted(months, reverse=True)


def month_context(month: str) -> dict:
    """Attendance, pay flags, and rates for one month, loaded together."""
    if (cloud := _cloud()) is not None:
        return cloud.month_context(month)
    with _lock:
        _auto_close_open_punches()
        days = {
            employee_id: sorted(day for day in dates if _month_key(day) == month)
            for employee_id, dates in _payable_days().items()
        }
        paid = {
            employee_id: flag
            for (employee_id, paid_month), flag in _state["payments"].items()
            if paid_month == month
        }
        punches: dict[str, dict] = {}
        for employee_id, by_day in _state.get("punches", {}).items():
            if not isinstance(by_day, dict):
                continue
            month_rows: dict[date, dict] = {}
            for day, row in by_day.items():
                try:
                    work_date = date.fromisoformat(str(day)[:10])
                except ValueError:
                    continue
                if _month_key(work_date) != month or not isinstance(row, dict):
                    continue
                month_rows[work_date] = row
            if month_rows:
                punches[employee_id] = month_rows
        return {
            "days": days,
            "paid": paid,
            "holidays": set(_state["settings"]["holidays"]),
            "hourly": float(_state["settings"]["ot_hourly_rate"]),
            "holiday_rate": 2.0,
            "punches": punches,
            "overtime": {
                employee_id: _approved_overtime(employee_id) for employee_id in punches
            },
            "snapshots": {
                employee_id: snap
                for (employee_id, snap_month), snap in _state.get("payroll_snapshots", {}).items()
                if snap_month == month and isinstance(snap, dict)
            },
            "payouts": _payouts_by_employee(item for item in _state.get("payouts") or [] if item.get("month") == month),
            "totals": {
                employee_id: amount
                for (employee_id, paid_month), amount in _state.get("salary_overrides", {}).items()
                if paid_month == month
            },
            "period_totals": _period_totals_for_month(_state.get("period_totals") or {}, month),
        }


def _period_totals_for_month(raw: dict, month: str) -> dict[str, dict[str, dict]]:
    grouped: dict[str, dict[str, dict]] = {}
    for (employee_id, pkey), entry in raw.items():
        if str(pkey).startswith(month):
            grouped.setdefault(str(employee_id), {})[str(pkey)] = deepcopy(entry)
    return grouped


# ---- payment status ------------------------------------------------------
def is_paid(employee_id: str, month: str) -> bool:
    if (cloud := _cloud()) is not None:
        return cloud.is_paid(employee_id, month)
    with _lock:
        return _state["payments"].get((employee_id, month), False)


UNPAID_REMOVE_MESSAGE = "Pay this employee on the Payroll page first."


def unpaid_payroll_months(employee_id: str) -> list[str]:
    """Months HR still needs to mark paid before this employee can be removed."""
    if (cloud := _cloud()) is not None:
        return cloud.unpaid_payroll_months(employee_id)
    return unpaid_months_from_history(employee_history(employee_id))


def unpaid_months_from_history(history: dict) -> list[str]:
    """Months with a finished day that no payout covers yet."""
    by_month: dict[str, list[date]] = {}
    for day in history.get("days") or []:
        if isinstance(day, date):
            by_month.setdefault(_month_key(day), []).append(day)
    unpaid: list[str] = []
    for month, worked in sorted(by_month.items()):
        covered = paid_dates(
            bool((history.get("paid") or {}).get(month)),
            (history.get("snapshots") or {}).get(month),
            (history.get("payouts") or {}).get(month) or [],
            worked,
        )
        if any(day not in covered for day in worked):
            unpaid.append(month)
    return unpaid


def _payouts_by_employee(items) -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = {}
    for item in items:
        grouped.setdefault(str(item.get("employee_id")), []).append(item)
    return grouped


def set_paid(
    employee_id: str,
    month: str,
    paid: bool,
    snapshot: dict | None = None,
    audit: list[dict] | None = None,
) -> None:
    if (cloud := _cloud()) is not None:
        cloud.set_paid(employee_id, month, paid, snapshot, audit=audit)
        return
    with _lock:
        _state["payments"][(employee_id, month)] = paid
        if paid and isinstance(snapshot, dict):
            _state.setdefault("payroll_snapshots", {})[(employee_id, month)] = snapshot
        _append_audit(audit)
        emp = _state["employees"].get(employee_id)
        name = emp["name"] if emp else employee_id
        if paid:
            _push_notification(
                "Salary marked as paid",
                f"{name}'s salary for {month} was marked as paid.",
                "payroll",
            )
        _save()


PAYOUT_OVERLAP_MESSAGE = "This pay was already recorded. Refresh the page."


def record_payout(
    employee_id: str,
    month: str,
    work_dates: list[str],
    total_salary: float,
    snapshot: dict,
    audit: list[dict] | None = None,
    *,
    period_key: str = "",
    period_start: str | None = None,
    period_end: str | None = None,
    period_label: str = "",
) -> dict | str:
    """Save one payment for the listed unpaid days, with its audit rows, and notify.

    HR's edited total for the period is cleared: it belonged to this payment.
    Returns the payout, or PAYOUT_OVERLAP_MESSAGE when a listed day is already paid.
    """
    if (cloud := _cloud()) is not None:
        return cloud.record_payout(
            employee_id,
            month,
            work_dates,
            total_salary,
            snapshot,
            audit=audit,
            period_key=period_key,
            period_start=period_start,
            period_end=period_end,
            period_label=period_label,
        )
    with _lock:
        if any(_day_is_paid(employee_id, day) for day in work_dates):
            return PAYOUT_OVERLAP_MESSAGE
        numbers = [
            int(str(item["id"])[2:])
            for item in _state.get("payouts") or []
            if str(item.get("id") or "").startswith("p-") and str(item["id"])[2:].isdigit()
        ]
        snap = dict(snapshot)
        if period_key:
            snap["period_key"] = period_key
        if period_label:
            snap["period_label"] = period_label
        if period_start:
            snap["period_start"] = period_start
        if period_end:
            snap["period_end"] = period_end
        payout = {
            "id": f"p-{(max(numbers) if numbers else 0) + 1}",
            "employee_id": employee_id,
            "month": month,
            "paid_at": now_manila_iso(),
            "total_salary": round(float(total_salary), 2),
            "work_dates": sorted(work_dates),
            "period_key": period_key or month,
            "period_start": period_start,
            "period_end": period_end,
            "period_label": period_label,
            "snapshot": snap,
        }
        _state.setdefault("payouts", []).append(payout)
        if not period_key or period_key == month:
            _state.setdefault("salary_overrides", {}).pop((employee_id, month), None)
        _state.setdefault("period_totals", {}).pop((employee_id, period_key or month), None)
        _append_audit(audit)
        emp = _state["employees"].get(employee_id)
        name = emp["name"] if emp else employee_id
        covered = period_label or month
        _push_notification(
            "Salary marked as paid",
            f"{name} was paid ₱{payout['total_salary']:,.2f} for {covered}.",
            "payroll",
        )
        _save()
        return dict(payout)


def paid_without_snapshot() -> list[tuple[str, str]]:
    """Paid (employee_id, month) pairs with no saved snapshot.

    These were marked paid before snapshots existed, so their amount still follows today's rates.
    """
    if (cloud := _cloud()) is not None:
        return cloud.paid_without_snapshot()
    with _lock:
        snapshots = _state.get("payroll_snapshots", {})
        return sorted(key for key, paid in _state["payments"].items() if paid and key not in snapshots)


def save_paid_snapshot(employee_id: str, month: str, snapshot: dict) -> None:
    """Freeze an already-paid month that has no snapshot. The paid status is not touched."""
    if (cloud := _cloud()) is not None:
        cloud.save_paid_snapshot(employee_id, month, snapshot)
        return
    with _lock:
        if not _state["payments"].get((employee_id, month)):
            return
        snapshots = _state.setdefault("payroll_snapshots", {})
        if (employee_id, month) in snapshots:
            return
        snapshots[(employee_id, month)] = snapshot
        _save()


def set_month_total(
    employee_id: str,
    month: str,
    total_salary: float,
    audit: list[dict] | None = None,
) -> dict | None:
    """Save HR's edited total for one employee month with its audit rows, and notify."""
    if (cloud := _cloud()) is not None:
        return cloud.set_month_total(employee_id, month, total_salary, audit=audit)
    with _lock:
        emp = _state["employees"].get(employee_id)
        if emp is None:
            return None
        if _state["payments"].get((employee_id, month)):
            return {"employee_id": employee_id, "month": month, "locked": True}
        amount = round(float(total_salary), 2)
        _state.setdefault("salary_overrides", {})[(employee_id, month)] = amount
        _append_audit(audit)
        _push_notification(
            "Salary updated",
            f"{emp['name']}'s total salary for {month} was changed to ₱{amount:,.2f}.",
            "payroll",
        )
        _save()
        return {"employee_id": employee_id, "month": month, "total_salary": amount}


def set_period_total(
    employee_id: str,
    month: str,
    period_key: str,
    total_salary: float,
    work_dates: list[str],
    *,
    period_label: str = "",
    audit: list[dict] | None = None,
) -> dict | None:
    """Save HR's edited total for one pay period, recording the unpaid work_dates snapshot."""
    if (cloud := _cloud()) is not None:
        return cloud.set_period_total(
            employee_id,
            month,
            period_key,
            total_salary,
            work_dates,
            period_label=period_label,
            audit=audit,
        )
    with _lock:
        emp = _state["employees"].get(employee_id)
        if emp is None:
            return None
        if period_key == month and _state["payments"].get((employee_id, month)):
            return {"employee_id": employee_id, "month": month, "period": period_key, "locked": True}
        amount = round(float(total_salary), 2)
        _state.setdefault("period_totals", {})[(employee_id, period_key)] = {
            "total_override": amount,
            "work_dates": sorted(str(d)[:10] for d in work_dates),
        }
        _append_audit(audit)
        label = period_label or period_key
        _push_notification(
            "Salary updated",
            f"{emp['name']}'s total salary for {label} was changed to ₱{amount:,.2f}.",
            "payroll",
        )
        _save()
        return {"employee_id": employee_id, "month": month, "period": period_key, "total_salary": amount}


def clear_period_total(employee_id: str, period_key: str) -> None:
    if (cloud := _cloud()) is not None:
        cloud.clear_period_total(employee_id, period_key)
        return
    with _lock:
        removed = _state.setdefault("period_totals", {}).pop((employee_id, period_key), None)
        if removed is not None:
            _save()


# ---- settings ------------------------------------------------------------
def get_ot_hourly_rate() -> float:
    if (cloud := _cloud()) is not None:
        return cloud.get_ot_hourly_rate()
    with _lock:
        return _state["settings"]["ot_hourly_rate"]


def get_holiday_day_rate() -> float:
    return 2.0


def holiday_dates() -> set[date]:
    if (cloud := _cloud()) is not None:
        return cloud.holiday_dates()
    with _lock:
        return set(_state["settings"]["holidays"])


def list_holidays() -> list[str]:
    if (cloud := _cloud()) is not None:
        return cloud.list_holidays()
    with _lock:
        return sorted(day.isoformat() for day in _state["settings"]["holidays"])


def save_rates(
    *,
    hourly: float | None = None,
    holidays: list[str] | None = None,
    company_name: str | None = None,
    payday_frequency: str | None = None,
    payday_effective_from: str | None = None,
    payday_history: list[dict] | None = None,
    audit: list[dict] | None = None,
) -> dict:
    if (cloud := _cloud()) is not None:
        return cloud.save_rates(
            hourly=hourly,
            holidays=holidays,
            company_name=company_name,
            payday_frequency=payday_frequency,
            payday_effective_from=payday_effective_from,
            payday_history=payday_history,
            audit=audit,
        )
    with _lock:
        if hourly is not None:
            _state["settings"]["ot_hourly_rate"] = hourly
        _state["settings"]["holiday_day_rate"] = 2.0
        if holidays is not None:
            _state["settings"]["holidays"] = {date.fromisoformat(day) for day in holidays}
        if company_name is not None:
            _state["settings"]["company_name"] = company_name.strip()
        if payday_frequency is not None:
            _state["settings"]["payday_frequency"] = payday_frequency
        if payday_effective_from is not None:
            _state["settings"]["payday_effective_from"] = payday_effective_from
        if payday_history is not None:
            _state["settings"]["payday_history"] = list(payday_history)
        _append_audit(audit)
        _save()
        return _settings_view()


def _settings_view() -> dict:
    from .services.pay_periods import normalize_history

    freq = _state["settings"].get("payday_frequency")
    eff = _state["settings"].get("payday_effective_from")
    hist = normalize_history(_state["settings"].get("payday_history"), freq, eff)
    return {
        "ot_hourly_rate": _state["settings"]["ot_hourly_rate"],
        "holiday_day_rate": 2.0,
        "holidays": sorted(day.isoformat() for day in _state["settings"]["holidays"]),
        "company_name": _state["settings"].get("company_name", "FSudoLab"),
        "payday_frequency": freq,
        "payday_effective_from": eff,
        "payday_history": hist,
    }


def get_settings() -> dict:
    if (cloud := _cloud()) is not None:
        return cloud.get_settings()
    with _lock:
        return _settings_view()


def list_notifications() -> list[dict]:
    if (cloud := _cloud()) is not None:
        return cloud.list_notifications()
    with _lock:
        return sorted(deepcopy(_state["notifications"]), key=lambda item: item["created_at"], reverse=True)


def mark_notification_read(notification_id: str) -> dict | None:
    if (cloud := _cloud()) is not None:
        return cloud.mark_notification_read(notification_id)
    with _lock:
        item = next((row for row in _state["notifications"] if row["id"] == notification_id), None)
        if item is None:
            return None
        item["read"] = True
        _save()
        return deepcopy(item)


def mark_all_notifications_read() -> int:
    if (cloud := _cloud()) is not None:
        return cloud.mark_all_notifications_read()
    with _lock:
        pending = [row for row in _state["notifications"] if not row["read"]]
        for row in pending:
            row["read"] = True
        if pending:
            _save()
        return len(pending)


def _public_employee_request(item: dict) -> dict:
    employee = _state["employees"].get(item["employee_id"], {})
    row = deepcopy(item)
    row["name"] = employee.get("name", "")
    return row


def _cloud_overtime(call):
    try:
        return call()
    except RequestsNotReady:
        raise
    except Exception as exc:
        if "hr_overtime_requests" in str(exc).lower():
            text = str(exc).lower()
            if "decided_at" in text:
                script = "012_request_decision_time.sql"
            elif "status" in text or "decision_note" in text:
                script = "011_hr_overtime_status.sql"
            else:
                script = "010_hr_overtime.sql"
            raise RequestsNotReady(
                f"HR overtime requests are not set up yet. Run database/migrations/{script} in the Supabase SQL editor."
            ) from exc
        raise


def _cloud_requests(call):
    try:
        return call()
    except RequestsNotReady:
        raise
    except Exception as exc:
        if "employee_requests" in str(exc).lower():
            text = str(exc).lower()
            if "decided_at" in text:
                script = "012_request_decision_time.sql"
            elif "schedule" in text:
                script = "009_request_schedule.sql"
            else:
                script = "008_employee_requests.sql"
            raise RequestsNotReady(
                f"Employee requests are not set up yet. Run database/migrations/{script} in the Supabase SQL editor."
            ) from exc
        raise


def _saved_schedule(raw) -> list[dict]:
    if not isinstance(raw, list):
        return []
    rows = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        rows.append(
            {
                "work_date": date.fromisoformat(str(item["work_date"])).isoformat(),
                "time_from": str(item.get("time_from") or "")[:5],
                "time_to": str(item.get("time_to") or "")[:5],
                "period": str(item.get("period") or ""),
            }
        )
    return rows


EXPIRED_REQUEST_NOTE = "Expired: no decision before the requested date."


def expire_past_requests(today: date | None = None) -> None:
    """Reject requests still pending after their date, so they cannot be decided late.

    An employee request expires after its end date; HR's overtime request after its work day.
    """
    key = (today or today_manila()).isoformat()
    if (cloud := _cloud()) is not None:
        try:
            cloud.expire_past_requests(key, EXPIRED_REQUEST_NOTE)
        except Exception as exc:  # A failed clean-up must not hide the list.
            logging.getLogger(__name__).warning("Could not expire past requests: %s", exc)
        return
    with _lock:
        now = now_manila_iso()
        changed = False
        for rows, date_field in (
            (_state.get("employee_requests", []), "end_date"),
            (_state.get("hr_overtime_requests", []), "work_date"),
        ):
            for item in rows:
                if (item.get("status") or "pending") == "pending" and str(item.get(date_field) or "")[:10] < key:
                    item["status"] = "rejected"
                    item["decision_note"] = EXPIRED_REQUEST_NOTE
                    item["decided_at"] = now
                    changed = True
        if changed:
            _save()


def list_employee_requests(employee_id: str | None = None) -> list[dict]:
    expire_past_requests()
    if (cloud := _cloud()) is not None:
        return _cloud_requests(lambda: cloud.list_employee_requests(employee_id))
    with _lock:
        rows = [
            _public_employee_request(item)
            for item in _state["employee_requests"]
            if employee_id is None or item["employee_id"] == employee_id
        ]
    return sorted(rows, key=lambda item: item["created_at"], reverse=True)


def add_employee_request(
    *,
    employee_id: str,
    request_type: str,
    start_date: str,
    end_date: str,
    reason: str,
    attachment_name: str = "",
    attachment_data: str = "",
    schedule: list[dict] | None = None,
) -> dict | None:
    hours = list(schedule or [])
    if (cloud := _cloud()) is not None:
        return _cloud_requests(lambda: cloud.add_employee_request(
            employee_id=employee_id,
            request_type=request_type,
            start_date=start_date,
            end_date=end_date,
            reason=reason,
            attachment_name=attachment_name,
            attachment_data=attachment_data,
            schedule=hours,
        ))
    with _lock:
        employee = _state["employees"].get(employee_id)
        if employee is None:
            return None
        numbers = [
            int(item["id"][2:])
            for item in _state["employee_requests"]
            if str(item["id"]).startswith("r-") and str(item["id"])[2:].isdigit()
        ]
        item = {
            "id": f"r-{(max(numbers) if numbers else 0) + 1}",
            "employee_id": employee_id,
            "type": request_type,
            "start_date": start_date,
            "end_date": end_date,
            "reason": reason.strip(),
            "status": "pending",
            "decision_note": "",
            "attachment_name": attachment_name,
            "attachment_data": attachment_data,
            "schedule": hours,
            "created_at": now_manila_iso(),
            "decided_at": "",
        }
        _state["employee_requests"].insert(0, item)
        window = format_request_overtime_windows(hours) if request_type == "overtime" else ""
        note_body = (
            f"{employee['name']} requested {request_type} from {start_date} to {end_date} ({window})."
            if window
            else f"{employee['name']} requested {request_type} from {start_date} to {end_date}."
        )
        _push_notification(
            "Request filed",
            note_body,
            "employee",
        )
        _save()
        return _public_employee_request(item)


def set_employee_request_status(request_id: str, status: str, decision_note: str = "") -> dict | None | bool:
    expire_past_requests()
    if (cloud := _cloud()) is not None:
        return _cloud_requests(lambda: cloud.set_employee_request_status(request_id, status, decision_note))
    with _lock:
        item = next((row for row in _state["employee_requests"] if row["id"] == request_id), None)
        if item is None:
            return None
        if item["status"] != "pending":
            return False
        item["status"] = status
        item["decision_note"] = decision_note.strip()
        item["decided_at"] = now_manila_iso()
        employee = _state["employees"].get(item["employee_id"], {})
        name = employee.get("name", "Employee")
        detail = f" {decision_note.strip()}" if decision_note.strip() else ""
        _push_notification(
            "Request updated",
            f"{name}'s {item['type']} request was {status}.{detail}",
            "employee",
        )
        _save()
        return _public_employee_request(item)


def cancel_employee_request(request_id: str, employee_id: str) -> bool | None:
    if (cloud := _cloud()) is not None:
        return _cloud_requests(lambda: cloud.cancel_employee_request(request_id, employee_id))
    with _lock:
        item = next((row for row in _state["employee_requests"] if row["id"] == request_id), None)
        if item is None or item["employee_id"] != employee_id:
            return None
        if item["status"] != "pending":
            return False
        _state["employee_requests"] = [row for row in _state["employee_requests"] if row["id"] != request_id]
        employee = _state["employees"].get(employee_id, {})
        _push_notification(
            "Request cancelled",
            f"{employee.get('name', 'Employee')} cancelled a {item['type']} request.",
            "employee",
        )
        _save()
        return True


def _public_hr_overtime(item: dict) -> dict:
    employee = _state["employees"].get(item["employee_id"], {})
    row = deepcopy(item)
    row["name"] = employee.get("name", "")
    return row


def list_hr_overtime(employee_id: str | None = None) -> list[dict]:
    expire_past_requests()
    if (cloud := _cloud()) is not None:
        return _cloud_overtime(lambda: cloud.list_hr_overtime(employee_id))
    with _lock:
        rows = [
            _public_hr_overtime(item)
            for item in _state["hr_overtime_requests"]
            if employee_id is None or item["employee_id"] == employee_id
        ]
    return sorted(rows, key=lambda item: item["created_at"], reverse=True)


def add_hr_overtime(
    *,
    employee_ids: list[str],
    work_date: str,
    day_length: str = "",
    time_from: str = "",
    time_to: str = "",
    reason: str,
) -> dict:
    unique_ids = list(dict.fromkeys(employee_ids))
    if (cloud := _cloud()) is not None:
        return _cloud_overtime(lambda: cloud.add_hr_overtime(
            employee_ids=unique_ids,
            work_date=work_date,
            day_length=day_length,
            time_from=time_from,
            time_to=time_to,
            reason=reason,
        ))
    with _lock:
        missing = [item for item in unique_ids if item not in _state["employees"]]
        if missing:
            return {"created": [], "skipped": [], "missing": missing}
        existing = {
            item["employee_id"]
            for item in _state["hr_overtime_requests"]
            if item["work_date"] == work_date
        }
        skipped = [item for item in unique_ids if item in existing]
        fresh = [item for item in unique_ids if item not in existing]
        numbers = [
            int(item["id"][3:])
            for item in _state["hr_overtime_requests"]
            if str(item["id"]).startswith("ot-") and str(item["id"])[3:].isdigit()
        ]
        next_number = (max(numbers) if numbers else 0) + 1
        created = []
        now = now_manila_iso()
        for employee_id in fresh:
            item = {
                "id": f"ot-{next_number}",
                "employee_id": employee_id,
                "work_date": work_date,
                "day_length": day_length,
                "time_from": time_from,
                "time_to": time_to,
                "reason": reason.strip(),
                "status": "pending",
                "decision_note": "",
                "created_at": now,
                "decided_at": "",
            }
            next_number += 1
            _state["hr_overtime_requests"].insert(0, item)
            created.append(_public_hr_overtime(item))
        if created:
            names = ", ".join(row["name"] or "Employee" for row in created)
            window = format_overtime_window(time_from, time_to, day_length)
            _push_notification(
                "Overtime requested",
                f"HR asked {names} to work on {work_date} ({window}).",
                "payroll",
            )
            _save()
        return {"created": created, "skipped": skipped, "missing": []}


def set_hr_overtime_status(request_id: str, employee_id: str, status: str, decision_note: str = "") -> dict | None | bool:
    expire_past_requests()
    if (cloud := _cloud()) is not None:
        return _cloud_overtime(lambda: cloud.set_hr_overtime_status(request_id, employee_id, status, decision_note))
    with _lock:
        item = next((row for row in _state["hr_overtime_requests"] if row["id"] == request_id), None)
        if item is None or item["employee_id"] != employee_id:
            return None
        if item.get("status", "pending") != "pending":
            return False
        item["status"] = status
        item["decision_note"] = decision_note.strip()
        item["decided_at"] = now_manila_iso()
        employee = _state["employees"].get(employee_id, {})
        name = employee.get("name", "Employee")
        verb = "accepted" if status == "accepted" else "rejected"
        window = format_overtime_window(str(item.get("time_from") or ""), str(item.get("time_to") or ""), str(item.get("day_length") or ""))
        detail = f" {decision_note.strip()}" if decision_note.strip() else ""
        _push_notification(
            "Overtime updated",
            f"{name} {verb} the overtime request for {item['work_date']} ({window}).{detail}",
            "payroll",
        )
        _save()
        return _public_hr_overtime(item)


def _freeze_punch_rates(employee_id: str, fee: float) -> None:
    """Keep already-worked days on the rate they were earned at."""
    amount = round(float(fee), 2)
    days = _state.get("punches", {}).get(employee_id) or {}
    if not isinstance(days, dict):
        return
    for row in days.values():
        if not isinstance(row, dict) or not row.get("time_in"):
            continue
        if row.get("per_day_fee") not in (None, ""):
            continue
        row["per_day_fee"] = amount


def _notify_employment_edit(name: str, old_title: str, new_title: str, old_fee: float, new_fee: float) -> None:
    parts = []
    if old_title.strip() != new_title.strip():
        parts.append(f"position from {old_title.strip() or '—'} to {new_title.strip() or '—'}")
    if round(old_fee, 2) != round(new_fee, 2):
        parts.append(f"daily fee from ₱{old_fee:,.2f} to ₱{new_fee:,.2f}")
    if not parts:
        return
    _push_notification("Employee updated", f"{name}'s {', and '.join(parts)}.", "employee")


def record_audit(actor: dict, **fields) -> dict | None:
    """Append one record on its own. There is no update or delete."""
    row = audit_row(actor, **fields)
    if (cloud := _cloud()) is not None:
        try:
            saved = cloud.record_audit(row)
        except Exception:
            logger.exception("Audit record was not saved: %s", row["action"])
            return None
        return saved
    with _lock:
        saved = _append_audit([row])[0]
        _save()
        return deepcopy(saved)


def _append_audit(rows: list[dict] | None) -> list[dict]:
    """Add audit rows to the local log. The caller holds the lock and saves."""
    log = _state.setdefault("audit_log", [])
    numbers = [
        int(item["id"][2:])
        for item in log
        if str(item.get("id") or "").startswith("a-") and str(item["id"])[2:].isdigit()
    ]
    next_number = (max(numbers) if numbers else 0) + 1
    added = []
    for row in rows or []:
        saved = {**row, "id": f"a-{next_number}"}
        next_number += 1
        log.append(saved)
        added.append(saved)
    return added


def audit_row(actor: dict, **fields) -> dict:
    """One audit record, ready to save. The id is added when it is saved."""
    return {
        "created_at": now_manila_iso(),
        "actor_id": str(actor.get("id") or ""),
        "actor_name": str(actor.get("name") or "").strip() or "Unknown",
        "actor_role": "admin" if actor.get("role") == "admin" else "employee",
        "action": str(fields.get("action") or ""),
        "summary": str(fields.get("summary") or ""),
        "target_type": str(fields.get("target_type") or ""),
        "target_id": str(fields.get("target_id") or ""),
        "target_label": str(fields.get("target_label") or ""),
        "subject_employee_id": str(fields.get("subject_employee_id") or ""),
        "subject_name": str(fields.get("subject_name") or ""),
        "before": _scrub(fields.get("before")),
        "after": _scrub(fields.get("after")),
    }


def list_audit(*, person: str = "", actor_role: str = "", action: str = "", on_date: str = "") -> list[dict]:
    if (cloud := _cloud()) is not None:
        rows = cloud.list_audit()
    else:
        with _lock:
            rows = deepcopy(_state.get("audit_log") or [])
    rows.sort(key=_audit_newest, reverse=True)
    needle = person.casefold()
    matched = []
    for item in rows:
        if actor_role and item.get("actor_role") != actor_role:
            continue
        if action and item.get("action") != action:
            continue
        if on_date and not _audit_on_day(str(item.get("created_at") or ""), on_date):
            continue
        if needle:
            haystack = " ".join(
                str(item.get(key) or "") for key in ("actor_name", "subject_name", "target_label")
            ).casefold()
            if needle not in haystack:
                continue
        item["before"] = _scrub(item.get("before"))
        item["after"] = _scrub(item.get("after"))
        matched.append(item)
    return matched


def _load_audit_rows(raw) -> list[dict]:
    if not isinstance(raw, list):
        return []
    rows = []
    for item in raw:
        if not isinstance(item, dict) or not item.get("id"):
            continue
        rows.append(
            {
                "id": str(item["id"]),
                "created_at": str(item.get("created_at") or ""),
                "actor_id": str(item.get("actor_id") or ""),
                "actor_name": str(item.get("actor_name") or ""),
                "actor_role": "admin" if item.get("actor_role") == "admin" else "employee",
                "action": str(item.get("action") or ""),
                "summary": str(item.get("summary") or ""),
                "target_type": str(item.get("target_type") or ""),
                "target_id": str(item.get("target_id") or ""),
                "target_label": str(item.get("target_label") or ""),
                "subject_employee_id": str(item.get("subject_employee_id") or ""),
                "subject_name": str(item.get("subject_name") or ""),
                "before": _scrub(item.get("before")),
                "after": _scrub(item.get("after")),
            }
        )
    return rows


def _audit_newest(item: dict) -> tuple:
    raw = str(item.get("id") or "")
    number = int(raw[2:]) if raw.startswith("a-") and raw[2:].isdigit() else 0
    return (str(item.get("created_at") or ""), number)


def _audit_on_day(created_at: str, day: str) -> bool:
    if created_at.startswith(day):
        return True
    try:
        parsed = datetime.fromisoformat(created_at)
    except ValueError:
        return False
    if parsed.tzinfo is None:
        return parsed.date().isoformat() == day
    return parsed.astimezone().date().isoformat() == day


def _scrub(value):
    """Drop passwords, tokens, and uploaded file contents."""
    hidden = {"password", "new_password", "current_password", "token", "access_token", "refresh_token", "otp", "code", "attachment_data"}
    if isinstance(value, dict):
        clean = {}
        for key, item in value.items():
            lowered = str(key).lower()
            if lowered in hidden or "password" in lowered or lowered.endswith("_token"):
                continue
            clean[str(key)] = _scrub(item)
        return clean
    if isinstance(value, list):
        return [_scrub(item) for item in value]
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _push_notification(title: str, message: str, kind: str) -> None:
    numbers = [
        int(item["id"][2:])
        for item in _state["notifications"]
        if str(item["id"]).startswith("n-") and str(item["id"])[2:].isdigit()
    ]
    _state["notifications"].insert(
        0,
        {
            "id": f"n-{(max(numbers) if numbers else 0) + 1}",
            "title": title,
            "message": message,
            "kind": kind,
            "created_at": now_manila_iso(),
            "read": False,
        },
    )


load()
