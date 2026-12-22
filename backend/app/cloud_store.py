"""Supabase-backed data access. Used when the API is started with Supabase keys.

Tests set FSUDOPAY_DATA and keep using the JSON file instead.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import threading
import time
from datetime import date, datetime

from supabase import Client, create_client

from .clock import format_overtime_window, format_request_overtime_windows, now_manila_iso, shift_end_hhmm, today_manila_iso

logger = logging.getLogger(__name__)

_TRANSIENT = {
    "ReadError",
    "ConnectError",
    "ConnectTimeout",
    "ReadTimeout",
    "TimeoutException",
    "RemoteProtocolError",
    "WriteError",
    "PoolTimeout",
}


SLOW_NETWORK = "The internet connection is slow. Please try again."

# PostgREST returns at most this many rows per request unless a range is asked for.
PAGE_SIZE = 1000
AUTH_PAGE_SIZE = 1000
MIGRATION_027 = "database/migrations/027_database_ids_and_audited_saves.sql"
MIGRATION_029 = "database/migrations/029_payouts.sql"


class CloudUnavailable(Exception):
    """Supabase did not answer. Windows often surfaces this as WinError 10060."""


def _transient(exc: BaseException) -> bool:
    name = type(exc).__name__
    text = str(exc)
    return name in _TRANSIENT or "10060" in text or "10035" in text or "timed out" in text.lower()


def _missing_id_default(exc: BaseException) -> bool:
    return str(getattr(exc, "code", "") or "") == "23502" or 'column "id"' in str(exc)


def _rpc_missing(exc: BaseException) -> bool:
    return str(getattr(exc, "code", "") or "") == "PGRST202" or "Could not find the function" in str(exc)


def _clean_breaks(raw) -> list[dict]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return []
    if not isinstance(raw, list):
        return []
    breaks = []
    for item in raw:
        if not isinstance(item, dict) or not item.get("start"):
            continue
        breaks.append({"start": str(item["start"]), "end": str(item["end"]) if item.get("end") else None})
    return breaks


def _punch_fields(row: dict | None) -> dict:
    time_in = str(row["time_in"]) if row and row.get("time_in") else None
    time_out = str(row["time_out"]) if row and row.get("time_out") else None
    breaks = _clean_breaks((row or {}).get("breaks"))
    on_break = bool(time_in and not time_out and breaks and breaks[-1]["end"] is None)
    fields = {
        "clock_status": "in" if time_in and not time_out else "out",
        "time_in": time_in,
        "time_out": time_out,
        "on_break": on_break,
        "breaks": breaks,
        "earnings": None,
        "needs_review": bool(row and row.get("needs_review") and time_out),
    }
    if row and row.get("per_day_fee") not in (None, ""):
        try:
            fields["per_day_fee"] = float(row["per_day_fee"])
        except (TypeError, ValueError):
            pass
    return fields


def _without_day_fee(fields: dict) -> dict:
    """Today's punch keeps the fee locked at time in. It must not replace the employee's own daily fee."""
    return {key: value for key, value in fields.items() if key != "per_day_fee"}


class CloudStore:
    def __init__(self, url: str, secret_key: str, publishable_key: str) -> None:
        self.secret: Client = create_client(url, secret_key)
        self.auth_client: Client = create_client(url, publishable_key or secret_key)
        self._lock = threading.Lock()
        self._cache: dict[str, tuple[float, object]] = {}
        self._inflight: dict[str, threading.Event] = {}

    def _once(self, key: str, ttl: float, loader):
        """Share one Supabase read across overlapping requests, then reuse it briefly."""
        now = time.monotonic()
        with self._lock:
            hit = self._cache.get(key)
            if hit and hit[0] > now:
                return hit[1]
            event = self._inflight.get(key)
            leader = event is None
            if leader:
                event = threading.Event()
                self._inflight[key] = event
        if not leader:
            event.wait(20)
            with self._lock:
                hit = self._cache.get(key)
                if hit and hit[0] > time.monotonic():
                    return hit[1]
            return loader()
        try:
            value = loader()
            with self._lock:
                self._cache[key] = (time.monotonic() + ttl, value)
            return value
        finally:
            with self._lock:
                self._inflight.pop(key, None)
            event.set()

    def _run(self, build):
        """Run a Supabase call, and retry if Windows or Cloudflare drops the TCP handshake."""
        last = None
        for _ in range(3):
            try:
                return build().execute()
            except Exception as exc:
                last = exc
                if not _transient(exc):
                    raise
        raise CloudUnavailable(SLOW_NETWORK) from last

    def _forget(self, prefix: str) -> None:
        with self._lock:
            for key in [key for key in self._cache if key.startswith(prefix)]:
                del self._cache[key]

    def _all(self, build) -> list[dict]:
        """Every matching row, read page by page. `build` must return a fresh query ordered by a unique key."""
        rows: list[dict] = []
        start = 0
        while True:
            page = build().range(start, start + PAGE_SIZE - 1).execute().data or []
            rows.extend(page)
            if len(page) < PAGE_SIZE:
                return rows
            start += PAGE_SIZE

    def _read_all(self, table: str, columns: str, *order: str) -> list[dict]:
        """Every row of a table. `order` names columns that together are unique, so pages do not overlap."""

        def build():
            query = self.secret.table(table).select(columns)
            for key in order:
                query = query.order(key)
            return query

        return self._all(build)

    def _auth_users(self) -> list:
        users: list = []
        page = 1
        while True:
            listed = self.secret.auth.admin.list_users(page=page, per_page=AUTH_PAGE_SIZE)
            batch = listed if isinstance(listed, list) else getattr(listed, "users", []) or []
            users.extend(batch)
            if len(batch) < AUTH_PAGE_SIZE:
                return users
            page += 1

    def _insert_new(self, table: str, prefix: str, row: dict) -> dict:
        """Insert one row and let the database choose its id."""
        try:
            saved = self.secret.table(table).insert(row).execute().data or []
        except Exception as exc:
            if not _missing_id_default(exc):
                raise
            logger.warning("%s has no id default yet. Run %s.", table, MIGRATION_027)
            saved = self.secret.table(table).insert({**row, "id": self._next_id(table, prefix)}).execute().data or []
        if not saved:
            raise RuntimeError(f"Saving to {table} returned no row.")
        return saved[0]

    def _next_id(self, table: str, prefix: str) -> str:
        """Fallback before migration 027: the highest id across every row, not only the first page."""
        rows = self._all(lambda: self.secret.table(table).select("id").order("id"))
        numbers = [
            int(str(row["id"])[len(prefix):])
            for row in rows
            if str(row.get("id") or "").startswith(prefix) and str(row["id"])[len(prefix):].isdigit()
        ]
        return f"{prefix}{(max(numbers) if numbers else 0) + 1}"

    def _rpc(self, name: str, params: dict):
        return self.secret.rpc(name, params).execute().data

    def sign_in(self, email: str, password: str) -> dict | None:
        try:
            result = self.auth_client.auth.sign_in_with_password(
                {"email": email.strip().lower(), "password": password}
            )
        except Exception as exc:
            if _transient(exc):
                raise CloudUnavailable(SLOW_NETWORK) from exc
            return None
        if result.session is None or result.user is None:
            return None
        try:
            user = self._account(result.user.id, result.user.email or email, result.user.user_metadata or {})
        except Exception as exc:
            if _transient(exc):
                raise CloudUnavailable(SLOW_NETWORK) from exc
            raise
        if not self._account_may_sign_in(user):
            return None
        user["token"] = result.session.access_token
        return user

    def user_from_access_token(self, token: str) -> dict | None:
        ttl = _token_ttl(token)
        key = "token_auth:" + hashlib.sha256(token.encode()).hexdigest()
        if ttl <= 0:
            identity = self._load_token_identity(token)
        else:
            try:
                identity = self._once(key, ttl, lambda: self._require_token_identity(token))
            except LookupError:
                return None
        if identity is None:
            return None
        user_id, email, metadata = identity
        user = self._account(user_id, email, metadata)
        if not self._account_may_sign_in(user):
            return None
        return user

    def _require_token_identity(self, token: str) -> tuple[str, str, dict]:
        identity = self._load_token_identity(token)
        if identity is None:
            raise LookupError
        return identity

    def _load_token_identity(self, token: str) -> tuple[str, str, dict] | None:
        try:
            result = self.secret.auth.get_user(token)
        except Exception as exc:
            if _transient(exc):
                raise CloudUnavailable(SLOW_NETWORK) from exc
            return None
        auth_user = result.user
        if auth_user is None:
            return None
        return (str(auth_user.id), auth_user.email or "", dict(auth_user.user_metadata or {}))

    def _profile(self, user_id: str) -> dict:
        def load(columns: str):
            return (
                self._run(
                    lambda: self.secret.table("profiles").select(columns).eq("id", user_id).limit(1)
                ).data
                or []
            )

        try:
            rows = load("name, role, employee_id, position, location, phone, photo, created_at")
        except Exception as exc:
            if "phone" in str(exc):
                try:
                    rows = load("name, role, employee_id, position, location, photo, created_at")
                except Exception as photo_exc:
                    if "photo" not in str(photo_exc):
                        raise
                    rows = load("name, role, employee_id, position, location, created_at")
            elif "photo" in str(exc):
                rows = load("name, role, employee_id, position, location, created_at")
            else:
                raise
        return rows[0] if rows else {}

    def _account(self, user_id: str, email: str, metadata: dict) -> dict:
        row = self._profile(user_id)
        return {
            "id": user_id,
            "email": email,
            "name": row.get("name") or metadata.get("name") or email,
            "role": row.get("role") or "employee",
            "employee_id": row.get("employee_id") or None,
            "position": row.get("position") or metadata.get("position") or "",
            "location": row.get("location") or "",
            "phone": row.get("phone") or "",
            "photo": row.get("photo") or "",
            "created_at": str(row.get("created_at") or ""),
            "must_change_password": bool(metadata.get("must_change_password")),
            "must_complete_profile": bool(metadata.get("must_complete_profile")),
        }

    def _set_metadata(self, user: dict, **flags) -> None:
        metadata = {
            "name": user.get("name"),
            "role": user.get("role"),
            "position": user.get("position"),
            "employee_id": user.get("employee_id"),
            "must_change_password": bool(user.get("must_change_password")),
            "must_complete_profile": bool(user.get("must_complete_profile")),
        }
        metadata.update(flags)
        self.secret.auth.admin.update_user_by_id(user["id"], {"user_metadata": metadata})
        self._forget("user:")

    def set_photo(self, user: dict, photo: str) -> dict:
        try:
            self.secret.table("profiles").update({"photo": photo}).eq("id", user["id"]).execute()
        except Exception as exc:
            if "photo" in str(exc) and "does not exist" in str(exc):
                from .store import ProfileNotReady

                raise ProfileNotReady("Photo saving is not ready yet. Update the database first.") from exc
            raise
        self._forget("user:")
        self._forget("token_auth:")
        self._forget("emails")
        updated = dict(user)
        updated["photo"] = photo
        return updated

    def joined_at(self, employee_id: str) -> str:
        rows = (
            self.secret.table("employees").select("created_at").eq("id", employee_id).limit(1).execute().data or []
        )
        return str(rows[0].get("created_at") or "") if rows else ""

    def update_profile(self, user: dict, *, name: str, email: str, location: str, phone: str | None = None) -> dict | str | None:
        email = email.strip().lower()
        name = name.strip()
        location = location.strip()
        if email != (user.get("email") or "").strip().lower():
            if any((row.email or "").lower() == email and row.id != user["id"] for row in self._auth_users()):
                return "That email is already used"
            self.secret.auth.admin.update_user_by_id(user["id"], {"email": email, "email_confirm": True})
        fields = {"name": name, "location": location}
        if phone is not None:
            fields["phone"] = phone.strip()
        try:
            self.secret.table("profiles").update(fields).eq("id", user["id"]).execute()
        except Exception as exc:
            if "phone" not in str(exc):
                raise
            fields.pop("phone", None)
            self.secret.table("profiles").update(fields).eq("id", user["id"]).execute()
        if user.get("employee_id"):
            self.secret.table("employees").update({"name": name}).eq("id", user["employee_id"]).execute()
        self._forget("user:")
        self._forget("token_auth:")
        self._forget("emails")
        updated = dict(user)
        updated["name"] = name
        updated["email"] = email
        updated["location"] = location
        if phone is not None:
            updated["phone"] = phone.strip()
        if updated.get("location") and updated.get("phone"):
            updated["must_complete_profile"] = False
            self._set_metadata(updated, must_complete_profile=False)
        return updated

    def change_password(self, user: dict, current_password: str, new_password: str) -> str | None:
        if self.sign_in(user["email"], current_password) is None:
            return "Current password is incorrect"
        return self.set_password(user, new_password)

    def set_password(self, user: dict, new_password: str) -> str | None:
        try:
            self.secret.auth.admin.update_user_by_id(user["id"], {"password": new_password})
        except Exception:
            return "Could not update the password."
        user["must_change_password"] = False
        self._set_metadata(user, must_change_password=False)
        return None

    def auth_email_exists(self, email: str) -> bool:
        return self.find_auth_account(email) is not None

    def find_auth_account(self, email: str) -> dict | None:
        email = email.strip().lower()
        for row in self._auth_users():
            if (row.email or "").lower() != email:
                continue
            meta = getattr(row, "user_metadata", None) or {}
            if not isinstance(meta, dict):
                meta = {}
            return self._account(row.id, row.email or email, meta)
        return None

    def send_password_reset(self, email: str, redirect_to: str) -> bool:
        try:
            self.auth_client.auth.reset_password_for_email(email, options={"redirect_to": redirect_to})
        except TypeError:
            try:
                self.auth_client.auth.reset_password_for_email(email, {"redirect_to": redirect_to})
            except Exception:
                return False
        except Exception:
            return False
        return True

    def reset_with_access_token(self, access_token: str, new_password: str) -> str | None:
        try:
            result = self.secret.auth.get_user(access_token)
        except Exception:
            return "This reset link expired. Request a new one."
        auth_user = getattr(result, "user", None) or result
        user_id = getattr(auth_user, "id", None)
        if not user_id:
            return "This reset link is invalid. Request a new one."
        try:
            self.secret.auth.admin.update_user_by_id(user_id, {"password": new_password})
        except Exception:
            return "Could not update the password."
        meta = getattr(auth_user, "user_metadata", None) or {}
        if not isinstance(meta, dict):
            meta = {}
        email = str(getattr(auth_user, "email", "") or "")
        account = self._account(user_id, email, meta)
        return self.set_password(account, new_password)

    def _accounts_by_employee(self) -> dict[str, dict]:
        return {key: dict(value) for key, value in self._once("emails", 60, self._load_accounts).items()}

    def _load_accounts(self) -> dict[str, dict]:
        try:
            profiles = self._read_all("profiles", "id, employee_id, location, phone, photo, role", "id")
        except Exception:
            try:
                profiles = self._read_all("profiles", "id, employee_id, location, phone", "id")
            except Exception:
                profiles = self._read_all("profiles", "id, employee_id, location", "id")
        email_by_id = {user.id: user.email or "" for user in self._auth_users()}
        return {
            row["employee_id"]: {
                "email": email_by_id.get(row["id"], ""),
                "location": row.get("location") or "",
                "phone": row.get("phone") or "",
                "photo": row.get("photo") or "",
                "role": row.get("role") or "",
            }
            for row in profiles
            if row.get("employee_id")
        }

    def _employee(self, row: dict, account: dict | None = None) -> dict:
        created = row.get("created_at") or ""
        account = account or {}
        return {
            "id": row["id"],
            "name": row["name"],
            "position": row["position"],
            "department": row.get("department") or "",
            "email": account.get("email") or "",
            "location": account.get("location") or "",
            "phone": account.get("phone") or "",
            "photo": account.get("photo") or "",
            "per_day_fee": float(row["per_day_fee"]),
            "work_days": [int(day) for day in row.get("work_days") or []],
            "shift_end": shift_end_hhmm(row),
            "created_at": str(created),
            "deleted_at": str(row.get("deleted_at") or ""),
            "inactive_reason": str(row.get("inactive_reason") or ""),
            "inactive_notes": str(row.get("inactive_notes") or ""),
            "role": account.get("role") or self._role_for_position(str(row.get("position") or "")),
        }

    def _account_may_sign_in(self, user: dict | None) -> bool:
        if not user:
            return False
        employee_id = user.get("employee_id")
        if not employee_id:
            return True
        rows = (
            self._run(
                lambda: self.secret.table("employees").select("id, deleted_at").eq("id", str(employee_id)).limit(1)
            ).data
            or []
        )
        return bool(rows) and not str(rows[0].get("deleted_at") or "").strip()

    def _employee_role_counts(self) -> dict[str, int]:
        try:
            rows = self._read_all("employees", "position, deleted_at", "id")
        except Exception as exc:
            if "deleted_at" not in str(exc):
                raise
            rows = self._read_all("employees", "position", "id")
        counts: dict[str, int] = {}
        for row in rows:
            if str(row.get("deleted_at") or "").strip():
                continue
            key = str(row.get("position") or "").strip().casefold()
            if key:
                counts[key] = counts.get(key, 0) + 1
        return counts

    def _job_work_days(self, row: dict | None) -> list[int]:
        raw = (row or {}).get("work_days")
        if not isinstance(raw, list):
            return [0, 1, 2, 3, 4]
        cleaned = sorted({int(day) for day in raw if str(day).lstrip("-").isdigit() and 0 <= int(day) <= 6})
        return cleaned or [0, 1, 2, 3, 4]

    def _job_out(self, row: dict, used: int = 0, fees: dict[str, float] | None = None) -> dict:
        title = str(row.get("title") or "").strip()
        fee = row.get("per_day_fee")
        try:
            per_day = float(fee) if fee not in (None, "") else (fees or {}).get(title.casefold(), 1000.0)
        except (TypeError, ValueError):
            per_day = (fees or {}).get(title.casefold(), 1000.0)
        return {
            "id": str(row["id"]),
            "title": title,
            "per_day_fee": per_day,
            "work_days": self._job_work_days(row),
            "employee_count": used,
        }

    def list_job_roles(self) -> list[dict]:
        try:
            try:
                rows = self._read_all("job_roles", "id, title, per_day_fee, work_days", "title", "id")
            except Exception as missing:
                text = str(missing)
                if "work_days" in text:
                    try:
                        rows = self._read_all("job_roles", "id, title, per_day_fee", "title", "id")
                    except Exception as missing_fee:
                        if "per_day_fee" not in str(missing_fee):
                            raise
                        rows = self._read_all("job_roles", "id, title", "title", "id")
                elif "per_day_fee" in text:
                    rows = self._read_all("job_roles", "id, title", "title", "id")
                else:
                    raise
        except Exception as exc:
            if "job_roles" in str(exc) and "does not exist" in str(exc):
                from .store import RolesNotReady

                raise RolesNotReady("Job roles are not ready yet. Update the database first.") from exc
            raise
        usage = self._employee_role_counts()
        fees: dict[str, float] = {}
        try:
            people = self._read_all("employees", "position, per_day_fee", "id")
        except Exception:
            people = []
        for person in people:
            key = str(person.get("position") or "").strip().casefold()
            if key and key not in fees:
                try:
                    fee = float(person.get("per_day_fee") or 0)
                except (TypeError, ValueError):
                    fee = 0
                if fee > 0:
                    fees[key] = fee
        listed = [
            self._job_out(row, usage.get(str(row.get("title") or "").strip().casefold(), 0), fees)
            for row in rows
            if str(row.get("title") or "").strip()
        ]
        seen = {row["title"].casefold() for row in listed}
        for title, count in usage.items():
            if title in seen:
                continue
            match = next(
                (
                    str(row.get("position") or "").strip()
                    for row in self._read_all("employees", "position", "id")
                    if str(row.get("position") or "").strip().casefold() == title
                ),
                title,
            )
            listed.append(
                {
                    "id": f"open-{title}",
                    "title": match,
                    "per_day_fee": fees.get(title, 1000.0),
                    "work_days": [0, 1, 2, 3, 4],
                    "employee_count": count,
                }
            )
        listed.sort(key=lambda row: row["title"].lower())
        return listed

    def add_job_role(self, title: str, per_day_fee: float = 1000.0, work_days: list[int] | None = None) -> dict | str:
        title = title.strip()
        if not title:
            return "Enter a job title."
        if per_day_fee <= 0:
            return "Per day fee must be greater than 0."
        days = work_days if work_days else [0, 1, 2, 3, 4]
        try:
            existing = self._all(lambda: self.secret.table("job_roles").select("id, title").order("id"))
        except Exception as exc:
            if "job_roles" in str(exc) and "does not exist" in str(exc):
                from .store import RolesNotReady

                raise RolesNotReady("Job roles are not ready yet. Update the database first.") from exc
            raise
        if any(str(row.get("title") or "").strip().casefold() == title.casefold() for row in existing):
            return "That job already exists."
        role = {
            "title": title,
            "per_day_fee": float(per_day_fee),
            "work_days": days,
        }
        try:
            saved = self._insert_new("job_roles", "jr-", role)
        except Exception as exc:
            text = str(exc)
            if "work_days" in text:
                role.pop("work_days", None)
                saved = self._insert_new("job_roles", "jr-", role)
            elif "per_day_fee" in text:
                from .store import RolesNotReady

                raise RolesNotReady("Job role fees are not ready yet. Update the database first.") from exc
            else:
                raise
        return {
            "id": str(saved["id"]),
            "title": title,
            "per_day_fee": float(per_day_fee),
            "work_days": days,
            "employee_count": 0,
        }

    def update_job_role(
        self,
        role_id: str,
        per_day_fee: float | None = None,
        title: str | None = None,
        work_days: list[int] | None = None,
    ) -> dict | str:
        if per_day_fee is not None and per_day_fee <= 0:
            return "Per day fee must be greater than 0."
        try:
            try:
                rows = (
                    self.secret.table("job_roles")
                    .select("id, title, per_day_fee, work_days")
                    .eq("id", role_id)
                    .limit(1)
                    .execute()
                    .data
                    or []
                )
            except Exception as missing:
                if "work_days" not in str(missing) and "per_day_fee" not in str(missing):
                    raise
                rows = self.secret.table("job_roles").select("id, title, per_day_fee").eq("id", role_id).limit(1).execute().data or []
        except Exception as exc:
            if "job_roles" in str(exc) and "does not exist" in str(exc):
                from .store import RolesNotReady

                raise RolesNotReady("Job roles are not ready yet. Update the database first.") from exc
            if "per_day_fee" in str(exc):
                from .store import RolesNotReady

                raise RolesNotReady("Job role fees are not ready yet. Update the database first.") from exc
            raise
        if not rows:
            return "Job not found"
        current = rows[0]
        old_title = str(current.get("title") or "").strip()
        from .store import HUMAN_RESOURCES_FEE_ONLY, HUMAN_RESOURCES_PROTECTED_NAME, is_human_resources_job

        if is_human_resources_job(old_title):
            renamed = bool(title and title.strip().casefold() != old_title.casefold())
            current_days = sorted(int(day) for day in (current.get("work_days") or []))
            days_changed = work_days is not None and sorted(int(day) for day in work_days) != current_days
            if renamed or days_changed:
                return HUMAN_RESOURCES_FEE_ONLY
        next_title = title.strip() if title else old_title
        if title and next_title.casefold() != old_title.casefold():
            if is_human_resources_job(next_title):
                return HUMAN_RESOURCES_PROTECTED_NAME
            existing = self._read_all("job_roles", "id, title", "id")
            if any(
                str(row.get("title") or "").strip().casefold() == next_title.casefold() and str(row["id"]) != role_id
                for row in existing
            ):
                return "That job already exists."
        changes: dict = {}
        if title is not None:
            changes["title"] = next_title
        if per_day_fee is not None:
            changes["per_day_fee"] = float(per_day_fee)
        if work_days is not None:
            changes["work_days"] = work_days
        if changes:
            try:
                self.secret.table("job_roles").update(changes).eq("id", role_id).execute()
            except Exception as exc:
                if "work_days" in str(exc) and "work_days" in changes:
                    from .store import RolesNotReady

                    raise RolesNotReady("Job work days are not ready yet. Update the database first.") from exc
                raise
        if title and next_title.casefold() != old_title.casefold():
            people = self._read_all("employees", "id, position", "id")
            for person in people:
                if str(person.get("position") or "").strip().casefold() == old_title.casefold():
                    self.secret.table("employees").update({"position": next_title}).eq("id", person["id"]).execute()
                    self.secret.table("profiles").update({"position": next_title}).eq("employee_id", str(person["id"])).execute()
        merged = {**current, **changes, "title": next_title}
        return self._job_out(merged, self._employee_role_counts().get(next_title.casefold(), 0))

    def remove_job_role(self, role_id: str) -> str | None:
        try:
            rows = self.secret.table("job_roles").select("id, title").eq("id", role_id).limit(1).execute().data or []
        except Exception as exc:
            if "job_roles" in str(exc) and "does not exist" in str(exc):
                from .store import RolesNotReady

                raise RolesNotReady("Job roles are not ready yet. Update the database first.") from exc
            raise
        if not rows:
            return "Job not found"
        title = str(rows[0].get("title") or "").strip()
        from .store import HUMAN_RESOURCES_KEEP_JOB, is_human_resources_job

        if is_human_resources_job(title):
            return HUMAN_RESOURCES_KEEP_JOB
        if self._employee_role_counts().get(title.casefold(), 0):
            return "This job is assigned to an employee. Reassign them first."
        self.secret.table("job_roles").delete().eq("id", role_id).execute()
        return None

    def ensure_job_role(self, title: str, per_day_fee: float | None = None) -> None:
        title = title.strip()
        if not title:
            return
        try:
            self.add_job_role(title, float(per_day_fee) if per_day_fee and per_day_fee > 0 else 1000.0)
        except Exception:
            return

    def active_human_resources_count(self) -> int:
        from .store import is_human_resources_job

        rows = self._read_all("employees", "position, deleted_at", "id")
        return sum(
            1
            for row in rows
            if is_human_resources_job(str(row.get("position") or "")) and not str(row.get("deleted_at") or "").strip()
        )

    def list_employees(self, *, include_deleted: bool = False) -> list[dict]:
        rows = self._read_all("employees", "*", "id")
        accounts = self._accounts_by_employee()
        punches = self._today_punches()
        listed = []
        for row in rows:
            if not include_deleted and str(row.get("deleted_at") or "").strip():
                continue
            employee = self._employee(row, accounts.get(row["id"]))
            today = self._with_earnings(row["id"], today_manila_iso(), _punch_fields(punches.get(row["id"])))
            employee.update(_without_day_fee(today))
            listed.append(employee)
        return listed

    def get_employee(self, employee_id: str) -> dict | None:
        rows = self.secret.table("employees").select("*").eq("id", employee_id).limit(1).execute().data or []
        if not rows:
            return None
        employee = self._employee(rows[0], self._accounts_by_employee().get(employee_id))
        employee.update(_without_day_fee(_punch_fields(self._today_punches().get(employee_id))))
        return employee

    def _attendance_rows(self, employee_id: str | None = None) -> list[dict]:
        today = today_manila_iso()

        def read(columns: str) -> list[dict]:
            if employee_id is not None:
                query = self.secret.table("attendance").select(columns).eq("work_date", today)
                return query.eq("employee_id", employee_id).limit(1).execute().data or []
            return self._all(
                lambda: self.secret.table("attendance").select(columns).eq("work_date", today).order("employee_id")
            )

        rows = read("*")
        for row in rows:
            row.setdefault("breaks", [])
        return rows

    def _approved_overtime_by_employee(self) -> dict[str, list] | None:
        """Approved overtime requests by employee. None when they could not be read.

        Callers must not auto time-out on None: closing at 5:00 PM would cut approved overtime short.
        """

        def load() -> dict[str, list]:
            rows = self._all(
                lambda: self.secret.table("employee_requests")
                .select("employee_id, type, status, schedule")
                .eq("type", "overtime")
                .eq("status", "approved")
                .order("id")
            )
            grouped: dict[str, list] = {}
            for row in rows:
                grouped.setdefault(str(row.get("employee_id") or ""), []).append(row)
            try:
                hr_rows = self._all(
                    lambda: self.secret.table("hr_overtime_requests")
                    .select("employee_id, work_date, time_from, time_to, status")
                    .eq("status", "accepted")
                    .order("id")
                )
                for row in hr_rows:
                    t_from = str(row.get("time_from") or "").strip()
                    t_to = str(row.get("time_to") or "").strip()
                    if not t_from or not t_to:
                        continue
                    grouped.setdefault(str(row.get("employee_id") or ""), []).append(
                        {
                            "type": "overtime",
                            "status": "approved",
                            "schedule": [
                                {
                                    "work_date": str(row.get("work_date") or ""),
                                    "time_from": t_from,
                                    "time_to": t_to,
                                }
                            ],
                        }
                    )
            except Exception:
                pass
            return grouped

        try:
            return self._once("overtime", 15, load)
        except Exception as exc:
            logger.warning("Could not read approved overtime, so automatic time-outs are paused: %s", exc)
            return None

    def approved_overtime_for(self, employee_id: str) -> list | None:
        grouped = self._approved_overtime_by_employee()
        if grouped is None:
            return None
        return grouped.get(str(employee_id), [])

    def _ot_windows(self, employee_id: str, day: date) -> list:
        from .clock import approved_overtime_windows

        return approved_overtime_windows(day, self.approved_overtime_for(employee_id) or [])

    def _user_employee_ids(self) -> dict[str, str]:
        try:
            rows = self._read_all("profiles", "id, employee_id", "id")
        except Exception:
            return {}
        return {
            str(row["id"]): str(row["employee_id"])
            for row in rows
            if row.get("id") and row.get("employee_id")
        }

    def _employee_work_days(self) -> dict[str, set[int]]:
        try:
            rows = self._read_all("employees", "id, work_days", "id")
        except Exception:
            return {}
        return {
            str(row["id"]): {int(day) for day in (row.get("work_days") or [])}
            for row in rows
            if row.get("id")
        }

    @staticmethod
    def _is_rest_day(work_days: set[int] | None, work_date: str) -> bool:
        if not work_days:
            return False
        try:
            return date.fromisoformat(str(work_date)[:10]).weekday() not in work_days
        except ValueError:
            return False

    def _persist_auto_out(
        self,
        table: str,
        id_field: str,
        row: dict,
        work_date: str,
        requests: list | None = None,
        *,
        rest_day: bool = False,
    ) -> None:
        from .clock import approved_overtime_close, close_open_punch

        close_at = approved_overtime_close(work_date, requests or [], rest_day=rest_day)
        if not close_open_punch(row, work_date, close_at=close_at):
            return
        changes = {"time_out": row["time_out"], "breaks": row.get("breaks") or [], "needs_review": True}
        ident = row.get(id_field)
        try:
            self._run(
                lambda: self.secret.table(table).update(changes).eq(id_field, ident).eq("work_date", work_date)
            )
        except Exception as exc:
            if "needs_review" not in str(exc):
                raise
            # Database not updated with 025_attendance_needs_review.sql yet.
            changes.pop("needs_review")
            self._run(
                lambda: self.secret.table(table).update(changes).eq(id_field, ident).eq("work_date", work_date)
            )
        self._forget("month:")

    def _auto_close_today(self) -> None:
        today = today_manila_iso()
        overtime = self._approved_overtime_by_employee()
        if overtime is None:
            return
        users = self._user_employee_ids()
        work_days_by_emp = self._employee_work_days()
        try:
            for row in self._attendance_rows():
                emp_id = str(row.get("employee_id") or "")
                self._persist_auto_out(
                    "attendance",
                    "employee_id",
                    row,
                    today,
                    overtime.get(emp_id),
                    rest_day=self._is_rest_day(work_days_by_emp.get(emp_id), today),
                )
        except Exception:
            pass
        try:
            staff = (
                self.secret.table("staff_attendance")
                .select("user_id,time_in,time_out,breaks")
                .eq("work_date", today)
                .execute()
                .data
                or []
            )
            for row in staff:
                employee_id = users.get(str(row.get("user_id") or ""))
                self._persist_auto_out(
                    "staff_attendance",
                    "user_id",
                    row,
                    today,
                    overtime.get(employee_id, []) if employee_id else [],
                    rest_day=self._is_rest_day(work_days_by_emp.get(employee_id), today) if employee_id else False,
                )
        except Exception:
            pass

    def _today_punches(self) -> dict[str, dict]:
        try:
            self._auto_close_today()
            rows = self._attendance_rows()
        except Exception:
            return {}
        return {row["employee_id"]: row for row in rows}

    def _attendance_today(self, employee_id: str) -> dict | None:
        rows = self._attendance_rows(employee_id)
        return rows[0] if rows else None

    def _with_earnings(self, employee_id: str, work_date: str, fields: dict) -> dict:
        from .clock import day_earnings

        fields["earnings"] = None
        if not fields.get("time_out"):
            return fields
        employee = self.get_employee(employee_id)
        if not employee:
            return fields
        day = date.fromisoformat(str(work_date)[:10])
        from .clock import punch_day_fee

        fields["earnings"] = day_earnings(
            fields,
            day,
            per_day_fee=punch_day_fee(fields, float(employee["per_day_fee"])),
            ot_hourly_rate=self.get_ot_hourly_rate(),
            rest_day=day.weekday() not in set(employee.get("work_days") or []),
            holiday=day in self.holiday_dates(),
            ot_windows=self._ot_windows(employee_id, day),
        )
        return fields

    def time_history(self, employee_id: str, year: int) -> list[dict] | None:
        if self.get_employee(employee_id) is None:
            return None
        start = f"{year:04d}-01-01"
        end = f"{year:04d}-12-31"

        def read(columns: str) -> list[dict]:
            return (
                self.secret.table("attendance")
                .select(columns)
                .eq("employee_id", employee_id)
                .gte("work_date", start)
                .lte("work_date", end)
                .order("work_date", desc=True)
                .execute()
                .data
                or []
            )

        rows = read("*")
        for row in rows:
            row.setdefault("breaks", [])
        return [
            {
                "work_date": str(row.get("work_date") or "")[:10],
                **self._with_earnings(employee_id, str(row.get("work_date") or "")[:10], _punch_fields(row)),
            }
            for row in rows
        ]

    def _staff_rows(self, user_id: str, work_date: str | None = None, year: int | None = None) -> list[dict]:
        query = self.secret.table("staff_attendance").select("*").eq("user_id", user_id)
        if work_date is not None:
            query = query.eq("work_date", work_date).limit(1)
        if year is not None:
            query = query.gte("work_date", f"{year:04d}-01-01").lte("work_date", f"{year:04d}-12-31").order("work_date", desc=True)
        return query.execute().data or []

    def _staff_is_admin(self, user_id: str) -> bool:
        rows = self.secret.table("profiles").select("role").eq("id", user_id).limit(1).execute().data or []
        return bool(rows) and rows[0].get("role") == "admin"

    def staff_today(self, user_id: str) -> dict | None:
        if not self._staff_is_admin(user_id):
            return None
        self._auto_close_today()
        rows = self._staff_rows(user_id, work_date=today_manila_iso())
        return _punch_fields(rows[0] if rows else None)

    def staff_history(self, user_id: str, year: int) -> list[dict] | None:
        if not self._staff_is_admin(user_id):
            return None
        rows = self._staff_rows(user_id, year=year)
        return [{"work_date": str(row.get("work_date") or "")[:10], **_punch_fields(row)} for row in rows]

    def staff_time_in(self, user_id: str) -> dict | None:
        if not self._staff_is_admin(user_id):
            return None
        today = today_manila_iso()
        now = now_manila_iso()
        current = self._staff_rows(user_id, work_date=today)
        if not current:
            self._run(
                lambda: self.secret.table("staff_attendance").insert(
                    {"user_id": user_id, "work_date": today, "time_in": now}
                )
            )
        elif not current[0].get("time_in"):
            self._run(
                lambda: self.secret.table("staff_attendance").update({"time_in": now}).eq("user_id", user_id).eq(
                    "work_date", today
                )
            )
        return self.staff_today(user_id)

    def staff_time_out(self, user_id: str) -> dict | None | bool:
        if not self._staff_is_admin(user_id):
            return None
        self._auto_close_today()
        today = today_manila_iso()
        current = self._staff_rows(user_id, work_date=today)
        if not current or not current[0].get("time_in"):
            return False
        if not current[0].get("time_out"):
            now = now_manila_iso()
            breaks = _clean_breaks(current[0].get("breaks"))
            changes: dict = {"time_out": now}
            if breaks and not breaks[-1]["end"]:
                breaks[-1]["end"] = now
                changes["breaks"] = breaks
            self._run(
                lambda: self.secret.table("staff_attendance").update(changes).eq("user_id", user_id).eq("work_date", today)
            )
        return self.staff_today(user_id)

    def staff_start_break(self, user_id: str) -> dict | None | bool | str:
        if not self._staff_is_admin(user_id):
            return None
        today = today_manila_iso()
        current = self._staff_rows(user_id, work_date=today)
        if not current or not current[0].get("time_in"):
            return False
        if current[0].get("time_out"):
            return "Time out is already saved"
        breaks = _clean_breaks(current[0].get("breaks"))
        if breaks and breaks[-1]["end"] is None:
            return "Already on break"
        breaks.append({"start": now_manila_iso(), "end": None})
        self._run(
            lambda: self.secret.table("staff_attendance").update({"breaks": breaks}).eq("user_id", user_id).eq(
                "work_date", today
            )
        )
        return self.staff_today(user_id)

    def staff_end_break(self, user_id: str) -> dict | None | bool | str:
        if not self._staff_is_admin(user_id):
            return None
        today = today_manila_iso()
        current = self._staff_rows(user_id, work_date=today)
        if not current or not current[0].get("time_in"):
            return False
        if current[0].get("time_out"):
            return "Time out is already saved"
        breaks = _clean_breaks(current[0].get("breaks"))
        if not breaks or breaks[-1]["end"]:
            return "Start a break first"
        breaks[-1]["end"] = now_manila_iso()
        self._run(
            lambda: self.secret.table("staff_attendance").update({"breaks": breaks}).eq("user_id", user_id).eq(
                "work_date", today
            )
        )
        return self.staff_today(user_id)

    def team_attendance(self, work_date: str) -> list[dict]:
        if work_date == today_manila_iso():
            self._auto_close_today()
        people = self._read_all("employees", "id,name,position", "name", "id")
        rows = self._all(
            lambda: self.secret.table("attendance").select("*").eq("work_date", work_date).order("employee_id")
        )
        for row in rows:
            row.setdefault("breaks", [])
        by_id = {row["employee_id"]: row for row in rows}
        return [
            {
                "employee_id": person["id"],
                "name": person["name"],
                "position": person.get("position") or "",
                "work_date": work_date,
                **self._with_earnings(person["id"], work_date, _punch_fields(by_id.get(person["id"]))),
            }
            for person in people
        ]

    def today_punch(self, employee_id: str) -> dict | None:
        if self.get_employee(employee_id) is None:
            return None
        try:
            self._auto_close_today()
            row = self._attendance_today(employee_id)
        except Exception:
            row = None
        return self._with_earnings(employee_id, today_manila_iso(), _punch_fields(row))

    def correct_time_out(self, employee_id: str, work_date: str, value: str) -> dict | None | str:
        from .clock import correct_time_out as apply_correction
        from .store import ATTENDANCE_PAID_MESSAGE

        employee = self.get_employee(employee_id)
        if employee is None:
            return None
        if self.day_is_paid(employee_id, work_date):
            return ATTENDANCE_PAID_MESSAGE
        if work_date == today_manila_iso():
            self._auto_close_today()
        rows = (
            self.secret.table("attendance")
            .select("*")
            .eq("employee_id", employee_id)
            .eq("work_date", work_date)
            .limit(1)
            .execute()
            .data
            or []
        )
        row = rows[0] if rows else None
        before = (row or {}).get("time_out")
        error = apply_correction(row, work_date, value)
        if error:
            return error
        assert row is not None
        changes: dict = {"time_out": row["time_out"], "breaks": row["breaks"], "needs_review": False}
        if row.get("per_day_fee") in (None, ""):
            changes["per_day_fee"] = float(employee["per_day_fee"])
        try:
            self._run(
                lambda: self.secret.table("attendance").update(changes).eq("employee_id", employee_id).eq(
                    "work_date", work_date
                )
            )
        except Exception as exc:
            if "needs_review" not in str(exc):
                raise
            changes.pop("needs_review")
            self._run(
                lambda: self.secret.table("attendance").update(changes).eq("employee_id", employee_id).eq(
                    "work_date", work_date
                )
            )
        self._forget("month:")
        return {
            "before": str(before) if before else None,
            "row": {
                "employee_id": employee_id,
                "name": employee["name"],
                "position": employee.get("position") or "",
                "work_date": work_date,
                **self._with_earnings(employee_id, work_date, _punch_fields({**row, **changes})),
            },
        }

    def mark_time_out_reviewed(self, employee_id: str, work_date: str) -> dict | None | str:
        from .store import ALREADY_REVIEWED_MESSAGE, REVIEW_NOTHING_MESSAGE

        employee = self.get_employee(employee_id)
        if employee is None:
            return None
        if work_date == today_manila_iso():
            self._auto_close_today()
        rows = (
            self.secret.table("attendance")
            .select("*")
            .eq("employee_id", employee_id)
            .eq("work_date", work_date)
            .limit(1)
            .execute()
            .data
            or []
        )
        row = rows[0] if rows else None
        if not row or not row.get("time_out"):
            return REVIEW_NOTHING_MESSAGE
        if not row.get("needs_review"):
            return ALREADY_REVIEWED_MESSAGE
        self._run(
            lambda: self.secret.table("attendance")
            .update({"needs_review": False})
            .eq("employee_id", employee_id)
            .eq("work_date", work_date)
        )
        self._forget("month:")
        return {
            "employee_id": employee_id,
            "name": employee["name"],
            "position": employee.get("position") or "",
            "work_date": work_date,
            **self._with_earnings(employee_id, work_date, _punch_fields({**row, "needs_review": False})),
        }

    def time_in(self, employee_id: str) -> dict | None:
        if self.get_employee(employee_id) is None:
            return None
        today = today_manila_iso()
        now = now_manila_iso()
        current = self._attendance_today(employee_id)
        if current is None:
            payload = {"employee_id": employee_id, "work_date": today, "time_in": now}
            employee = self.get_employee(employee_id)
            if employee:
                payload["per_day_fee"] = float(employee["per_day_fee"])
            self._run(lambda: self.secret.table("attendance").insert(payload))
        elif not current.get("time_in"):
            self._run(
                lambda: self.secret.table("attendance").update({"time_in": now}).eq("employee_id", employee_id).eq(
                    "work_date", today
                )
            )
        self._forget("month:")
        return self.today_punch(employee_id)

    def time_out(self, employee_id: str) -> dict | None | bool:
        if self.get_employee(employee_id) is None:
            return None
        self._auto_close_today()
        current = self._attendance_today(employee_id)
        if current is None or not current.get("time_in"):
            return False
        if not current.get("time_out"):
            now = now_manila_iso()
            breaks = _clean_breaks(current.get("breaks"))
            changes: dict = {"time_out": now}
            if breaks and not breaks[-1]["end"]:
                breaks[-1]["end"] = now
                changes["breaks"] = breaks
            if current.get("per_day_fee") in (None, ""):
                employee = self.get_employee(employee_id)
                if employee:
                    changes["per_day_fee"] = float(employee["per_day_fee"])
            self._run(
                lambda: self.secret.table("attendance").update(changes).eq("employee_id", employee_id).eq(
                    "work_date", today_manila_iso()
                )
            )
            self._forget("month:")
        return self.today_punch(employee_id)

    def start_break(self, employee_id: str) -> dict | None | bool | str:
        if self.get_employee(employee_id) is None:
            return None
        current = self._attendance_today(employee_id)
        if current is None or not current.get("time_in"):
            return False
        if current.get("time_out"):
            return "Time out is already saved"
        breaks = _clean_breaks(current.get("breaks"))
        if breaks and breaks[-1]["end"] is None:
            return "Already on break"
        now = now_manila_iso()
        breaks.append({"start": now, "end": None})
        self._run(
            lambda: self.secret.table("attendance").update({"breaks": breaks}).eq("employee_id", employee_id).eq(
                "work_date", today_manila_iso()
            )
        )
        return self.today_punch(employee_id)

    def end_break(self, employee_id: str) -> dict | None | bool | str:
        if self.get_employee(employee_id) is None:
            return None
        current = self._attendance_today(employee_id)
        if current is None or not current.get("time_in"):
            return False
        if current.get("time_out"):
            return "Time out is already saved"
        breaks = _clean_breaks(current.get("breaks"))
        if not breaks or breaks[-1]["end"]:
            return "Start a break first"
        breaks[-1]["end"] = now_manila_iso()
        self._run(
            lambda: self.secret.table("attendance").update({"breaks": breaks}).eq("employee_id", employee_id).eq(
                "work_date", today_manila_iso()
            )
        )
        return self.today_punch(employee_id)

    def _role_for_position(self, position: str) -> str:
        from .store import role_for_position

        return role_for_position(position)

    def _sync_login_for_job(self, employee_id: str, position: str) -> None:
        title = position.strip()
        role = self._role_for_position(title)
        rows = self.secret.table("profiles").select("id").eq("employee_id", employee_id).execute().data or []
        if rows:
            self.secret.table("profiles").update({"position": title, "role": role}).eq("employee_id", employee_id).execute()
        for row in rows:
            self._write_job_metadata(str(row["id"]), title, role, employee_id)
        self._forget("user:")
        self._forget("token_auth:")
        self._forget("emails")

    def _write_job_metadata(self, user_id: str, position: str, role: str, employee_id: str) -> None:
        try:
            result = self.secret.auth.admin.get_user_by_id(user_id)
        except Exception:
            return
        auth_user = getattr(result, "user", None) or result
        meta = getattr(auth_user, "user_metadata", None) or {}
        if not isinstance(meta, dict):
            meta = {}
        meta = dict(meta)
        meta["role"] = role
        meta["position"] = position
        meta["employee_id"] = employee_id
        self.secret.auth.admin.update_user_by_id(user_id, {"user_metadata": meta})

    def add_employee(
        self,
        *,
        name: str,
        position: str,
        department: str,
        per_day_fee: float,
        email: str,
        password: str,
        work_days: list[int],
    ) -> dict | None:
        email = email.strip().lower()
        if any((user.email or "").lower() == email for user in self._auth_users()):
            return None
        employee = {
            "name": name.strip(),
            "position": position.strip(),
            "department": department.strip(),
            "per_day_fee": per_day_fee,
            "work_days": sorted(set(work_days)),
            "created_at": now_manila_iso(),
        }
        employee_id = str(self._insert_new("employees", "e-", employee)["id"])
        employee["id"] = employee_id
        self.ensure_job_role(employee["position"], employee["per_day_fee"])
        role = self._role_for_position(employee["position"])
        try:
            created_auth = self.secret.auth.admin.create_user(
                {
                    "email": email,
                    "password": password,
                    "email_confirm": True,
                    "user_metadata": {
                        "name": employee["name"],
                        "role": role,
                        "position": employee["position"],
                        "employee_id": employee_id,
                        "must_change_password": True,
                        "must_complete_profile": True,
                    },
                }
            )
        except Exception:
            self.secret.table("employees").delete().eq("id", employee_id).execute()
            return None
        auth_user = getattr(created_auth, "user", None)
        if auth_user is not None and getattr(auth_user, "id", None):
            self.secret.table("profiles").update(
                {
                    "name": employee["name"],
                    "role": role,
                    "employee_id": employee_id,
                    "position": employee["position"],
                }
            ).eq("id", str(auth_user.id)).execute()
        self._sync_login_for_job(employee_id, employee["position"])
        self._forget("emails")
        self._forget("month:")
        self._notify("New employee added", f"{employee['name']} was added as {employee['position']}.", "employee")
        employee["email"] = email
        return employee

    def remove_employee(self, employee_id: str, *, reason: str, notes: str = "") -> bool:
        try:
            rows = (
                self.secret.table("employees")
                .select("id, name, deleted_at")
                .eq("id", employee_id)
                .limit(1)
                .execute()
                .data
                or []
            )
        except Exception as exc:
            if "deleted_at" in str(exc) and "does not exist" in str(exc):
                from .store import EmployeeDeleteNotReady

                raise EmployeeDeleteNotReady("Employee removal is not ready yet. Update the database first.") from exc
            raise
        if not rows or str(rows[0].get("deleted_at") or "").strip():
            return False
        payload = {
            "deleted_at": now_manila_iso(),
            "inactive_reason": reason,
            "inactive_notes": notes,
        }
        try:
            self.secret.table("employees").update(payload).eq("id", employee_id).execute()
        except Exception as exc:
            text = str(exc)
            if "deleted_at" in text and "does not exist" in text:
                from .store import EmployeeDeleteNotReady

                raise EmployeeDeleteNotReady("Employee removal is not ready yet. Update the database first.") from exc
            if "inactive_reason" in text or "inactive_notes" in text:
                self.secret.table("employees").update({"deleted_at": payload["deleted_at"]}).eq("id", employee_id).execute()
            else:
                raise
        self._forget("emails")
        self._forget("user:")
        self._forget("token_auth:")
        self._forget("month:")
        self._notify("Employee set as inactive", f"{rows[0]['name']} was set as inactive ({reason}).", "employee")
        return True

    def restore_employee(self, employee_id: str) -> bool:
        try:
            rows = (
                self.secret.table("employees")
                .select("id, name, deleted_at")
                .eq("id", employee_id)
                .limit(1)
                .execute()
                .data
                or []
            )
        except Exception as exc:
            if "deleted_at" in str(exc) and "does not exist" in str(exc):
                from .store import EmployeeDeleteNotReady

                raise EmployeeDeleteNotReady("Employee status is not ready yet. Update the database first.") from exc
            raise
        if not rows or not str(rows[0].get("deleted_at") or "").strip():
            return False
        payload = {"deleted_at": None, "inactive_reason": "", "inactive_notes": ""}
        try:
            self.secret.table("employees").update(payload).eq("id", employee_id).execute()
        except Exception as exc:
            text = str(exc)
            if "inactive_reason" in text or "inactive_notes" in text:
                self.secret.table("employees").update({"deleted_at": None}).eq("id", employee_id).execute()
            else:
                raise
        self._forget("emails")
        self._forget("user:")
        self._forget("token_auth:")
        self._forget("month:")
        self._notify("Employee set as active", f"{rows[0]['name']} was set as active again.", "employee")
        return True

    def update_employee(
        self,
        employee_id: str,
        *,
        per_day_fee: float | None,
        work_days: list[int] | None,
        position: str | None = None,
        department: str | None = None,
        audit: list[dict] | None = None,
    ) -> dict | None:
        current = self.get_employee(employee_id)
        if current is None or str(current.get("deleted_at") or "").strip():
            return None
        previous_title = str(current.get("position") or "")
        previous_fee = float(current.get("per_day_fee") or 0)
        changes: dict = {}
        if per_day_fee is not None:
            if round(float(per_day_fee), 2) != round(previous_fee, 2):
                self._freeze_punch_rates(employee_id, previous_fee)
            changes["per_day_fee"] = per_day_fee
        if work_days is not None:
            changes["work_days"] = sorted(set(work_days))
        if position is not None:
            changes["position"] = position.strip()
            self.ensure_job_role(changes["position"], changes.get("per_day_fee", current.get("per_day_fee")))
        if department is not None:
            changes["department"] = department.strip()
        if changes:
            try:
                saved = self._rpc(
                    "update_employee_with_audit",
                    {"p_employee_id": employee_id, "p_changes": changes, "p_audit": audit or []},
                )
                if saved is False:
                    return None
            except Exception as exc:
                if not _rpc_missing(exc):
                    raise
                logger.warning("update_employee_with_audit is missing. Run %s.", MIGRATION_027)
                self.secret.table("employees").update(changes).eq("id", employee_id).execute()
                self._record_audit_rows(audit)
            if position is not None:
                self._sync_login_for_job(employee_id, position.strip())
            self._forget("month:")
        updated = self.get_employee(employee_id)
        if updated:
            self._notify_employment_edit(
                updated["name"],
                previous_title,
                str(updated.get("position") or ""),
                previous_fee,
                float(updated.get("per_day_fee") or 0),
            )
        return updated

    def employee_history(self, employee_id: str) -> dict:
        """All worked days and pay flags for one employee, in two reads."""
        attendance: list[dict] = []
        for columns in (
            "work_date, time_in, time_out, breaks, per_day_fee",
            "work_date, time_in, time_out, breaks",
            "work_date, time_in, time_out",
        ):
            try:
                attendance = self._all(
                    lambda columns=columns: self.secret.table("attendance")
                    .select(columns)
                    .eq("employee_id", employee_id)
                    .order("work_date")
                )
                break
            except Exception:
                attendance = []
        try:
            payments = (
                self.secret.table("payments")
                .select("month, paid, total_override, snapshot")
                .eq("employee_id", employee_id)
                .execute()
                .data
                or []
            )
        except Exception:
            try:
                payments = (
                    self.secret.table("payments")
                    .select("month, paid, total_override")
                    .eq("employee_id", employee_id)
                    .execute()
                    .data
                    or []
                )
            except Exception:
                payments = (
                    self.secret.table("payments")
                    .select("month, paid")
                    .eq("employee_id", employee_id)
                    .execute()
                    .data
                    or []
                )
        settings = self.get_settings()
        from .clock import punch_complete

        days: list[date] = []
        punches: dict[date, dict] = {}
        for row in attendance:
            if not punch_complete(row):
                continue
            work_date = date.fromisoformat(str(row["work_date"])[:10])
            days.append(work_date)
            punches[work_date] = row
        days.sort()
        payouts: dict[str, list[dict]] = {}
        for item in self._payouts(employee_id=employee_id):
            payouts.setdefault(str(item["month"]), []).append(item)
        return {
            "days": days,
            "punches": punches,
            "payouts": payouts,
            "snapshots": {
                str(row["month"]): row["snapshot"]
                for row in payments
                if isinstance(row.get("snapshot"), dict)
            },
            "paid": {str(row["month"]): bool(row["paid"]) for row in payments},
            "holidays": {date.fromisoformat(day) for day in settings["holidays"]},
            "hourly": float(settings["ot_hourly_rate"]),
            "holiday_rate": 2.0,
            "totals": {
                str(row["month"]): float(row["total_override"])
                for row in payments
                if row.get("total_override") is not None
            },
            "period_totals": self._period_totals(employee_id=employee_id),
        }

    def get_days_worked(self, employee_id: str, month: str) -> list[date]:
        from .clock import punch_complete

        start, end = _month_bounds(month)
        try:
            rows = (
                self.secret.table("attendance")
                .select("work_date, time_in, time_out")
                .eq("employee_id", employee_id)
                .gte("work_date", start)
                .lt("work_date", end)
                .execute()
                .data
                or []
            )
        except Exception:
            return []
        return sorted(
            date.fromisoformat(str(row["work_date"])[:10]) for row in rows if punch_complete(row)
        )

    def available_months(self) -> list[str]:
        return list(self._once("months", 30, self._load_months))

    def _load_months(self) -> list[str]:
        from .clock import punch_complete

        try:
            rows = self._read_all("attendance", "work_date, time_in, time_out", "employee_id", "work_date")
            months = {str(row["work_date"])[:7] for row in rows if punch_complete(row)}
        except Exception:
            rows = self._read_all("attendance", "work_date", "employee_id", "work_date")
            months = {str(row["work_date"])[:7] for row in rows}
        return sorted(months, reverse=True)

    def month_context(self, month: str) -> dict:
        raw = self._once(f"month:{month}", 15, lambda: self._load_month(month))
        return {
            "days": {employee_id: list(dates) for employee_id, dates in raw["days"].items()},
            "paid": dict(raw["paid"]),
            "holidays": set(raw["holidays"]),
            "hourly": raw["hourly"],
            "holiday_rate": raw["holiday_rate"],
            "punches": {
                employee_id: dict(rows) for employee_id, rows in (raw.get("punches") or {}).items()
            },
            "overtime": {employee_id: list(rows) for employee_id, rows in (raw.get("overtime") or {}).items()},
            "snapshots": {
                employee_id: dict(snap)
                for employee_id, snap in (raw.get("snapshots") or {}).items()
                if isinstance(snap, dict)
            },
            "totals": dict(raw.get("totals") or {}),
            "period_totals": {
                employee_id: {pkey: dict(entry) for pkey, entry in periods.items()}
                for employee_id, periods in (raw.get("period_totals") or {}).items()
            },
            "payouts": {employee_id: list(rows) for employee_id, rows in (raw.get("payouts") or {}).items()},
        }

    def _period_totals(self, *, employee_id: str | None = None, month: str | None = None) -> dict:
        """Per-period edited totals. Empty before migration 030 runs."""
        def query():
            q = self.secret.table("period_totals").select("employee_id, period_key, total_override, work_dates")
            if employee_id is not None:
                q = q.eq("employee_id", employee_id)
            if month is not None:
                q = q.like("period_key", f"{month}%")
            return q.order("employee_id").order("period_key")

        try:
            rows = self._all(query)
        except Exception as exc:
            if "period_totals" in str(exc) and ("does not exist" in str(exc) or "PGRST205" in str(exc)):
                return {}
            raise
        if employee_id is not None and month is None:
            return {
                str(row["period_key"]): {
                    "total_override": round(float(row["total_override"]), 2),
                    "work_dates": sorted(str(d)[:10] for d in (row.get("work_dates") or [])),
                }
                for row in rows
            }
        grouped: dict[str, dict[str, dict]] = {}
        for row in rows:
            grouped.setdefault(str(row["employee_id"]), {})[str(row["period_key"])] = {
                "total_override": round(float(row["total_override"]), 2),
                "work_dates": sorted(str(d)[:10] for d in (row.get("work_dates") or [])),
            }
        return grouped

    def _payouts(self, *, employee_id: str | None = None, month: str | None = None) -> list[dict]:
        """Saved payouts. Empty before migration 029 runs, so older paid months still work."""

        def query():
            q = self.secret.table("payouts").select("id, employee_id, month, paid_at, total_salary, work_dates, snapshot")
            if employee_id is not None:
                q = q.eq("employee_id", employee_id)
            if month is not None:
                q = q.eq("month", month)
            return q.order("id")

        try:
            rows = self._all(query)
        except Exception as exc:
            if "payouts" in str(exc) and ("does not exist" in str(exc) or "PGRST205" in str(exc)):
                return []
            raise
        return [
            {
                "id": str(row["id"]),
                "employee_id": str(row["employee_id"]),
                "month": str(row["month"]),
                "paid_at": str(row["paid_at"]) if row.get("paid_at") else None,
                "total_salary": float(row.get("total_salary") or 0),
                "work_dates": [str(day)[:10] for day in row.get("work_dates") or []],
                "period_key": str((row.get("snapshot") or {}).get("period_key") or ""),
                "period_label": str((row.get("snapshot") or {}).get("period_label") or ""),
                "period_start": (row.get("snapshot") or {}).get("period_start"),
                "period_end": (row.get("snapshot") or {}).get("period_end"),
                "snapshot": row.get("snapshot") if isinstance(row.get("snapshot"), dict) else {},
            }
            for row in rows
        ]

    def _load_month(self, month: str) -> dict:
        start, end = _month_bounds(month)

        def month_rows(columns: str) -> list[dict]:
            return self._all(
                lambda: self.secret.table("attendance")
                .select(columns)
                .gte("work_date", start)
                .lt("work_date", end)
                .order("employee_id")
                .order("work_date")
            )

        try:
            attendance = month_rows("*")
        except Exception:
            try:
                attendance = month_rows("employee_id, work_date, time_in, time_out, breaks")
            except Exception:
                attendance = month_rows("employee_id, work_date")
        try:
            payments = (
                self.secret.table("payments")
                .select("employee_id, paid, total_override, snapshot")
                .eq("month", month)
                .execute()
                .data
                or []
            )
        except Exception:
            try:
                payments = (
                    self.secret.table("payments")
                    .select("employee_id, paid, total_override")
                    .eq("month", month)
                    .execute()
                    .data
                    or []
                )
            except Exception:
                payments = (
                    self.secret.table("payments").select("employee_id, paid").eq("month", month).execute().data or []
                )
        from .clock import punch_complete

        days: dict[str, list[date]] = {}
        punches: dict[str, dict] = {}
        overtime = self._approved_overtime_by_employee()
        if overtime is None:
            raise CloudUnavailable("Could not read approved overtime. Try again in a moment.")
        work_days_by_emp = self._employee_work_days()
        for row in attendance:
            work_date = date.fromisoformat(str(row["work_date"])[:10])
            if row.get("time_in") or row.get("time_out"):
                emp_id = str(row.get("employee_id") or "")
                self._persist_auto_out(
                    "attendance",
                    "employee_id",
                    row,
                    work_date.isoformat(),
                    overtime.get(emp_id),
                    rest_day=self._is_rest_day(work_days_by_emp.get(emp_id), work_date.isoformat()),
                )
            if not punch_complete(row):
                continue
            days.setdefault(row["employee_id"], []).append(work_date)
            punches.setdefault(row["employee_id"], {})[work_date] = row
        for dates in days.values():
            dates.sort()
        settings = self.get_settings()
        return {
            "days": days,
            "paid": {row["employee_id"]: bool(row["paid"]) for row in payments},
            "holidays": {date.fromisoformat(day) for day in settings["holidays"]},
            "hourly": float(settings["ot_hourly_rate"]),
            "holiday_rate": 2.0,
            "punches": punches,
            "overtime": overtime,
            "snapshots": {
                row["employee_id"]: row["snapshot"]
                for row in payments
                if isinstance(row.get("snapshot"), dict)
            },
            "totals": {
                row["employee_id"]: float(row["total_override"])
                for row in payments
                if row.get("total_override") is not None
            },
            "period_totals": self._period_totals(month=month),
            "payouts": self._payouts_by_employee(self._payouts(month=month)),
        }

    @staticmethod
    def _payouts_by_employee(items: list[dict]) -> dict[str, list[dict]]:
        grouped: dict[str, list[dict]] = {}
        for item in items:
            grouped.setdefault(item["employee_id"], []).append(item)
        return grouped

    def day_is_paid(self, employee_id: str, work_date: str) -> bool:
        from .store import paid_dates, snapshot_dates

        month = work_date[:7]
        rows = (
            self.secret.table("payments")
            .select("paid, snapshot")
            .eq("employee_id", employee_id)
            .eq("month", month)
            .limit(1)
            .execute()
            .data
            or []
        )
        legacy = bool(rows and rows[0].get("paid"))
        snapshot = rows[0].get("snapshot") if rows else None
        if legacy and snapshot_dates(snapshot) is None:
            return True
        covered = paid_dates(legacy, snapshot, self._payouts(employee_id=employee_id, month=month), [])
        return date.fromisoformat(work_date[:10]) in covered

    def record_payout(
        self,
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
        from .store import PAYOUT_OVERLAP_MESSAGE

        amount = round(float(total_salary), 2)
        snap = dict(snapshot)
        if period_key:
            snap["period_key"] = period_key
        if period_label:
            snap["period_label"] = period_label
        if period_start:
            snap["period_start"] = period_start
        if period_end:
            snap["period_end"] = period_end
        try:
            payout_id = self._rpc(
                "record_payout_with_audit",
                {
                    "p_employee_id": employee_id,
                    "p_month": month,
                    "p_work_dates": sorted(work_dates),
                    "p_total": amount,
                    "p_snapshot": snap,
                    "p_audit": audit or [],
                },
            )
        except Exception as exc:
            if not _rpc_missing(exc):
                raise
            # Before 029 runs: pay the whole month the old way, so Mark Paid keeps working.
            logger.warning("record_payout_with_audit is missing. Run %s.", MIGRATION_029)
            self.set_paid(employee_id, month, True, snap, audit=audit)
            return {
                "id": f"paid-{employee_id}-{month}",
                "employee_id": employee_id,
                "month": month,
                "paid_at": None,
                "total_salary": amount,
                "work_dates": sorted(work_dates),
                "period_key": period_key or month,
                "period_label": period_label,
                "period_start": period_start,
                "period_end": period_end,
                "snapshot": snap,
            }
        if not payout_id:
            return PAYOUT_OVERLAP_MESSAGE
        if period_key or period_start or period_end:
            try:
                self.secret.table("payouts").update(
                    {
                        "period_key": period_key or month,
                        "period_start": period_start,
                        "period_end": period_end,
                    }
                ).eq("id", str(payout_id)).execute()
            except Exception:
                pass
        self.clear_period_total(employee_id, period_key or month)
        self._forget(f"month:{month}")
        person = self.get_employee(employee_id)
        name = person["name"] if person else employee_id
        covered = period_label or month
        self._notify("Salary marked as paid", f"{name} was paid ₱{amount:,.2f} for {covered}.", "payroll")
        saved = next((item for item in self._payouts(employee_id=employee_id, month=month) if item["id"] == str(payout_id)), None)
        return saved or {
            "id": str(payout_id),
            "employee_id": employee_id,
            "month": month,
            "paid_at": None,
            "total_salary": amount,
            "work_dates": sorted(work_dates),
            "period_key": period_key or month,
            "period_label": period_label,
            "period_start": period_start,
            "period_end": period_end,
            "snapshot": snap,
        }

    def set_period_total(
        self,
        employee_id: str,
        month: str,
        period_key: str,
        total_salary: float,
        work_dates: list[str],
        *,
        period_label: str = "",
        audit: list[dict] | None = None,
    ) -> dict | None:
        current = self.get_employee(employee_id)
        if current is None:
            return None
        if period_key == month and self.is_paid(employee_id, month):
            return {"employee_id": employee_id, "month": month, "period": period_key, "locked": True}
        amount = round(float(total_salary), 2)
        try:
            self.secret.table("period_totals").upsert(
                {
                    "employee_id": employee_id,
                    "period_key": period_key,
                    "total_override": amount,
                    "work_dates": sorted(str(d)[:10] for d in work_dates),
                    "updated_at": now_manila_iso(),
                },
                on_conflict="employee_id,period_key",
            ).execute()
            self._record_audit_rows(audit)
        except Exception as exc:
            if "period_totals" in str(exc) and ("does not exist" in str(exc) or "PGRST205" in str(exc)):
                return self.set_month_total(employee_id, month, amount, audit=audit)
            raise
        self._forget(f"month:{month}")
        label = period_label or period_key
        self._notify(
            "Salary updated",
            f"{current['name']}'s total salary for {label} was changed to ₱{amount:,.2f}.",
            "payroll",
        )
        return {"employee_id": employee_id, "month": month, "period": period_key, "total_salary": amount}

    def clear_period_total(self, employee_id: str, period_key: str) -> None:
        try:
            self.secret.table("period_totals").delete().eq("employee_id", employee_id).eq("period_key", period_key).execute()
        except Exception:
            pass
        if len(period_key) >= 7:
            self._forget(f"month:{period_key[:7]}")

    def unpaid_payroll_months(self, employee_id: str) -> list[str]:
        from .store import unpaid_months_from_history

        return unpaid_months_from_history(self.employee_history(employee_id))

    def is_paid(self, employee_id: str, month: str) -> bool:
        rows = (
            self.secret.table("payments")
            .select("paid")
            .eq("employee_id", employee_id)
            .eq("month", month)
            .limit(1)
            .execute()
            .data
            or []
        )
        return bool(rows and rows[0]["paid"])

    def set_paid(
        self,
        employee_id: str,
        month: str,
        paid: bool,
        snapshot: dict | None = None,
        audit: list[dict] | None = None,
    ) -> None:
        keep = snapshot if paid and isinstance(snapshot, dict) else None
        try:
            self._rpc(
                "set_paid_with_audit",
                {
                    "p_employee_id": employee_id,
                    "p_month": month,
                    "p_paid": paid,
                    "p_snapshot": keep,
                    "p_audit": audit or [],
                },
            )
        except Exception as exc:
            if not _rpc_missing(exc):
                raise
            logger.warning("set_paid_with_audit is missing. Run %s.", MIGRATION_027)
            payload = {"employee_id": employee_id, "month": month, "paid": paid}
            if keep is not None:
                payload["snapshot"] = keep
            # No retry without the snapshot: a paid month with no snapshot would follow later rate changes.
            self.secret.table("payments").upsert(payload, on_conflict="employee_id,month").execute()
            self._record_audit_rows(audit)
        self._forget(f"month:{month}")
        if paid:
            person = self.get_employee(employee_id)
            name = person["name"] if person else employee_id
            self._notify("Salary marked as paid", f"{name}'s salary for {month} was marked as paid.", "payroll")

    def paid_without_snapshot(self) -> list[tuple[str, str]]:
        rows = self._all(
            lambda: self.secret.table("payments")
            .select("employee_id, month")
            .eq("paid", True)
            .is_("snapshot", "null")
            .order("employee_id")
            .order("month")
        )
        return sorted((str(row["employee_id"]), str(row["month"])) for row in rows)

    def save_paid_snapshot(self, employee_id: str, month: str, snapshot: dict) -> None:
        (
            self.secret.table("payments")
            .update({"snapshot": snapshot})
            .eq("employee_id", employee_id)
            .eq("month", month)
            .eq("paid", True)
            .is_("snapshot", "null")
            .execute()
        )
        self._forget(f"month:{month}")

    def set_month_total(
        self,
        employee_id: str,
        month: str,
        total_salary: float,
        audit: list[dict] | None = None,
    ) -> dict | None:
        current = self.get_employee(employee_id)
        if current is None:
            return None
        amount = round(float(total_salary), 2)
        locked = {"employee_id": employee_id, "month": month, "locked": True}
        try:
            result = self._rpc(
                "set_month_total_with_audit",
                {"p_employee_id": employee_id, "p_month": month, "p_total": amount, "p_audit": audit or []},
            )
            if result == "locked":
                return locked
        except Exception as exc:
            if not _rpc_missing(exc):
                raise
            logger.warning("set_month_total_with_audit is missing. Run %s.", MIGRATION_027)
            updated = (
                self.secret.table("payments")
                .update({"total_override": amount})
                .eq("employee_id", employee_id)
                .eq("month", month)
                .eq("paid", False)
                .execute()
                .data
                or []
            )
            if not updated:
                if self.is_paid(employee_id, month):
                    return locked
                try:
                    self.secret.table("payments").insert(
                        {"employee_id": employee_id, "month": month, "paid": False, "total_override": amount}
                    ).execute()
                except Exception:
                    if self.is_paid(employee_id, month):
                        return locked
                    raise
            self._record_audit_rows(audit)
        self._forget(f"month:{month}")
        self._notify(
            "Salary updated",
            f"{current['name']}'s total salary for {month} was changed to ₱{amount:,.2f}.",
            "payroll",
        )
        return {"employee_id": employee_id, "month": month, "total_salary": amount}

    def get_ot_hourly_rate(self) -> float:
        return float(self.get_settings()["ot_hourly_rate"])

    def holiday_dates(self) -> set[date]:
        return set(self._once("holidays", 60, self._load_holidays))

    def _load_holidays(self) -> set[date]:
        rows = self._read_all("holidays", "holiday_date", "holiday_date")
        return {date.fromisoformat(str(row["holiday_date"])[:10]) for row in rows}

    def list_holidays(self) -> list[str]:
        return sorted(day.isoformat() for day in self.holiday_dates())

    def get_settings(self) -> dict:
        raw = self._once("settings", 60, self._load_settings)
        return {**raw, "holidays": list(raw["holidays"])}

    def _load_settings(self) -> dict:
        from .services.pay_periods import normalize_history

        rows = self.secret.table("company_settings").select("*").limit(1).execute().data or []
        row = rows[0] if rows else {}
        freq = row.get("payday_frequency")
        eff = str(row["payday_effective_from"])[:10] if row.get("payday_effective_from") else None
        hist = normalize_history(row.get("payday_history"), freq, eff)
        return {
            "ot_hourly_rate": float(row.get("ot_hourly_rate") or 0),
            "holiday_day_rate": 2.0,
            "holidays": self.list_holidays(),
            "company_name": row.get("company_name") or "FSudoLab",
            "payday_frequency": str(freq) if freq in ("15", "30") else None,
            "payday_effective_from": eff,
            "payday_history": hist,
        }

    def save_rates(
        self,
        *,
        hourly: float | None = None,
        holidays: list[str] | None = None,
        company_name: str | None = None,
        payday_frequency: str | None = None,
        payday_effective_from: str | None = None,
        payday_history: list[dict] | None = None,
        audit: list[dict] | None = None,
    ) -> dict:
        changes: dict = {"holiday_day_rate": 2.0}
        if hourly is not None:
            changes["ot_hourly_rate"] = hourly
        if company_name is not None:
            changes["company_name"] = company_name.strip()
        days = sorted(set(holidays)) if holidays is not None else None
        try:
            self._rpc(
                "save_settings_with_audit",
                {"p_changes": changes, "p_holidays": days, "p_audit": audit or []},
            )
        except Exception as exc:
            if not _rpc_missing(exc):
                raise
            logger.warning("save_settings_with_audit is missing. Run %s.", MIGRATION_027)
            self.secret.table("company_settings").update(changes).eq("id", True).execute()
            if days is not None:
                self.secret.table("holidays").delete().neq("holiday_date", "0001-01-01").execute()
                if days:
                    self.secret.table("holidays").insert([{"holiday_date": day} for day in days]).execute()
            self._record_audit_rows(audit)
        if payday_frequency is not None:
            payday_patch = {
                "payday_frequency": payday_frequency,
                "payday_effective_from": payday_effective_from,
                "payday_history": payday_history or [],
            }
            self.secret.table("company_settings").update(payday_patch).eq("id", True).execute()
        self._forget("settings")
        self._forget("holidays")
        self._forget("month:")
        return self.get_settings()

    def list_notifications(self) -> list[dict]:
        rows = self._all(lambda: self.secret.table("notifications").select("*").order("created_at", desc=True).order("id"))
        return [self._notification(row) for row in rows]

    def mark_notification_read(self, notification_id: str) -> dict | None:
        rows = (
            self.secret.table("notifications")
            .update({"read": True})
            .eq("id", notification_id)
            .execute()
            .data
            or []
        )
        return self._notification(rows[0]) if rows else None

    def mark_all_notifications_read(self) -> int:
        pending = self._all(lambda: self.secret.table("notifications").select("id").eq("read", False).order("id"))
        if pending:
            self.secret.table("notifications").update({"read": True}).eq("read", False).execute()
        return len(pending)

    def expire_past_requests(self, today: str, note: str) -> None:
        decided_at = now_manila_iso()
        expired = {"status": "rejected", "decision_note": note, "decided_at": decided_at}
        self.secret.table("employee_requests").update(expired).eq("status", "pending").lt("end_date", today).execute()
        self.secret.table("hr_overtime_requests").update(expired).eq("status", "pending").lt("work_date", today).execute()

    def list_employee_requests(self, employee_id: str | None = None) -> list[dict]:
        def build():
            query = self.secret.table("employee_requests").select("*")
            if employee_id is not None:
                query = query.eq("employee_id", employee_id)
            return query.order("created_at", desc=True).order("id")

        rows = self._all(build)
        names = {row["id"]: row["name"] for row in self._read_all("employees", "id, name", "id")}
        return [self._employee_request(row, names.get(row["employee_id"], "")) for row in rows]

    def add_employee_request(
        self,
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
        employee = self.get_employee(employee_id)
        if employee is None:
            return None
        item = {
            "employee_id": employee_id,
            "type": request_type,
            "start_date": start_date,
            "end_date": end_date,
            "reason": reason.strip(),
            "status": "pending",
            "decision_note": "",
            "attachment_name": attachment_name,
            "attachment_data": attachment_data,
            "schedule": list(schedule or []),
            "created_at": now_manila_iso(),
        }
        item["id"] = str(self._insert_new("employee_requests", "r-", item)["id"])
        window = format_request_overtime_windows(schedule) if request_type == "overtime" else ""
        note_body = (
            f"{employee['name']} requested {request_type} from {start_date} to {end_date} ({window})."
            if window
            else f"{employee['name']} requested {request_type} from {start_date} to {end_date}."
        )
        self._notify(
            "Request filed",
            note_body,
            "employee",
        )
        return self._employee_request(item, employee["name"])

    def set_employee_request_status(self, request_id: str, status: str, decision_note: str = "") -> dict | None | bool:
        rows = self.secret.table("employee_requests").select("*").eq("id", request_id).limit(1).execute().data or []
        if not rows:
            return None
        if rows[0].get("status") != "pending":
            return False
        decided_at = now_manila_iso()
        updated = (
            self.secret.table("employee_requests")
            .update({"status": status, "decision_note": decision_note.strip(), "decided_at": decided_at})
            .eq("id", request_id)
            .execute()
            .data
            or []
        )
        item = updated[0] if updated else {**rows[0], "status": status, "decision_note": decision_note.strip(), "decided_at": decided_at}
        self._forget("overtime")
        self._forget("month:")
        employee = self.get_employee(item["employee_id"])
        name = employee["name"] if employee else "Employee"
        detail = f" {decision_note.strip()}" if decision_note.strip() else ""
        self._notify("Request updated", f"{name}'s {item['type']} request was {status}.{detail}", "employee")
        return self._employee_request(item, name)

    def cancel_employee_request(self, request_id: str, employee_id: str) -> bool | None:
        rows = (
            self.secret.table("employee_requests")
            .select("*")
            .eq("id", request_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if not rows or rows[0]["employee_id"] != employee_id:
            return None
        if rows[0].get("status") != "pending":
            return False
        self.secret.table("employee_requests").delete().eq("id", request_id).execute()
        employee = self.get_employee(employee_id)
        name = employee["name"] if employee else "Employee"
        self._notify("Request cancelled", f"{name} cancelled a {rows[0]['type']} request.", "employee")
        return True

    def list_hr_overtime(self, employee_id: str | None = None) -> list[dict]:
        def build():
            query = self.secret.table("hr_overtime_requests").select("*")
            if employee_id is not None:
                query = query.eq("employee_id", employee_id)
            return query.order("created_at", desc=True).order("id")

        rows = self._all(build)
        names = {row["id"]: row["name"] for row in self._read_all("employees", "id, name", "id")}
        return [self._hr_overtime(row, names.get(row["employee_id"], "")) for row in rows]

    def add_hr_overtime(
        self,
        *,
        employee_ids: list[str],
        work_date: str,
        day_length: str = "",
        time_from: str = "",
        time_to: str = "",
        reason: str,
    ) -> dict:
        missing = [item for item in employee_ids if self.get_employee(item) is None]
        if missing:
            return {"created": [], "skipped": [], "missing": missing}
        existing_rows = (
            self.secret.table("hr_overtime_requests")
            .select("employee_id")
            .eq("work_date", work_date)
            .execute()
            .data
            or []
        )
        existing = {row["employee_id"] for row in existing_rows}
        skipped = [item for item in employee_ids if item in existing]
        fresh = [item for item in employee_ids if item not in existing]
        created = []
        now = now_manila_iso()
        for employee_id in fresh:
            employee = self.get_employee(employee_id)
            item = {
                "employee_id": employee_id,
                "work_date": work_date,
                "day_length": day_length,
                "time_from": time_from,
                "time_to": time_to,
                "reason": reason.strip(),
                "status": "pending",
                "decision_note": "",
                "created_at": now,
            }
            item["id"] = str(self._insert_new("hr_overtime_requests", "ot-", item)["id"])
            created.append(self._hr_overtime(item, employee["name"] if employee else ""))
        if created:
            names = ", ".join(row["name"] or "Employee" for row in created)
            window = format_overtime_window(time_from, time_to, day_length)
            self._notify("Overtime requested", f"HR asked {names} to work on {work_date} ({window}).", "payroll")
        return {"created": created, "skipped": skipped, "missing": []}

    def set_hr_overtime_status(self, request_id: str, employee_id: str, status: str, decision_note: str = "") -> dict | None | bool:
        rows = (
            self.secret.table("hr_overtime_requests")
            .select("*")
            .eq("id", request_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if not rows or rows[0]["employee_id"] != employee_id:
            return None
        if (rows[0].get("status") or "pending") != "pending":
            return False
        decided_at = now_manila_iso()
        updated = (
            self.secret.table("hr_overtime_requests")
            .update({"status": status, "decision_note": decision_note.strip(), "decided_at": decided_at})
            .eq("id", request_id)
            .execute()
            .data
            or []
        )
        item = updated[0] if updated else {**rows[0], "status": status, "decision_note": decision_note.strip(), "decided_at": decided_at}
        self._forget("overtime")
        self._forget("month:")
        employee = self.get_employee(employee_id)
        name = employee["name"] if employee else "Employee"
        verb = "accepted" if status == "accepted" else "rejected"
        window = format_overtime_window(str(item.get("time_from") or ""), str(item.get("time_to") or ""), str(item.get("day_length") or ""))
        detail = f" {decision_note.strip()}" if decision_note.strip() else ""
        self._notify("Overtime updated", f"{name} {verb} the overtime request for {item['work_date']} ({window}).{detail}", "payroll")
        return self._hr_overtime(item, name)

    def _hr_overtime(self, row: dict, name: str) -> dict:
        time_from = str(row.get("time_from") or "")
        time_to = str(row.get("time_to") or "")
        day_length = str(row.get("day_length") or ("" if time_from and time_to else "whole"))
        return {
            "id": row["id"],
            "employee_id": row["employee_id"],
            "name": name,
            "work_date": str(row["work_date"]),
            "day_length": day_length,
            "time_from": time_from,
            "time_to": time_to,
            "reason": row.get("reason") or "",
            "status": row.get("status") or "pending",
            "decision_note": row.get("decision_note") or "",
            "created_at": str(row.get("created_at") or ""),
            "decided_at": str(row.get("decided_at") or ""),
        }

    def _schedule(self, raw) -> list[dict]:
        if not isinstance(raw, list):
            return []
        rows = []
        for item in raw:
            if not isinstance(item, dict):
                continue
            rows.append(
                {
                    "work_date": str(item.get("work_date") or ""),
                    "time_from": str(item.get("time_from") or "")[:5],
                    "time_to": str(item.get("time_to") or "")[:5],
                    "period": str(item.get("period") or ""),
                }
            )
        return rows

    def _employee_request(self, row: dict, name: str) -> dict:
        return {
            "id": row["id"],
            "employee_id": row["employee_id"],
            "name": name,
            "type": row["type"],
            "start_date": str(row["start_date"]),
            "end_date": str(row["end_date"]),
            "reason": row.get("reason") or "",
            "status": row.get("status") or "pending",
            "decision_note": row.get("decision_note") or "",
            "attachment_name": row.get("attachment_name") or "",
            "attachment_data": row.get("attachment_data") or "",
            "schedule": self._schedule(row.get("schedule")),
            "created_at": str(row.get("created_at") or ""),
            "decided_at": str(row.get("decided_at") or ""),
        }

    def _freeze_punch_rates(self, employee_id: str, fee: float) -> None:
        amount = round(float(fee), 2)
        try:
            rows = self._all(
                lambda: self.secret.table("attendance")
                .select("work_date, per_day_fee, time_in")
                .eq("employee_id", employee_id)
                .order("work_date")
            )
        except Exception:
            return
        for row in rows:
            if not row.get("time_in") or row.get("per_day_fee") not in (None, ""):
                continue
            try:
                self.secret.table("attendance").update({"per_day_fee": amount}).eq("employee_id", employee_id).eq(
                    "work_date", row["work_date"]
                ).execute()
            except Exception:
                return

    def _notify_employment_edit(self, name: str, old_title: str, new_title: str, old_fee: float, new_fee: float) -> None:
        parts = []
        if old_title.strip() != new_title.strip():
            parts.append(f"position from {old_title.strip() or '—'} to {new_title.strip() or '—'}")
        if round(old_fee, 2) != round(new_fee, 2):
            parts.append(f"daily fee from ₱{old_fee:,.2f} to ₱{new_fee:,.2f}")
        if not parts:
            return
        self._notify("Employee updated", f"{name}'s {', and '.join(parts)}.", "employee")

    def _record_audit_rows(self, rows: list[dict] | None) -> None:
        for row in rows or []:
            self.record_audit(row)

    def record_audit(self, row: dict) -> dict | None:
        try:
            saved = self._insert_new("audit_log", "a-", dict(row))
        except Exception:
            logger.exception("Audit record was not saved: %s %s", row.get("action"), row.get("target_id"))
            return None
        return {**row, "id": str(saved["id"])}

    def list_audit(self) -> list[dict]:
        try:
            rows = self._all(lambda: self.secret.table("audit_log").select("*").order("created_at", desc=True).order("id"))
        except Exception as exc:
            text = str(exc).lower()
            if "audit_log" in text or "does not exist" in text:
                from .store import AuditNotReady

                raise AuditNotReady("Audit log is not ready yet. Update the database first.") from exc
            raise
        return [self._audit_row(row) for row in rows]

    def _audit_row(self, row: dict) -> dict:
        return {
            "id": str(row.get("id") or ""),
            "created_at": str(row.get("created_at") or ""),
            "actor_id": str(row.get("actor_id") or ""),
            "actor_name": str(row.get("actor_name") or ""),
            "actor_role": "admin" if row.get("actor_role") == "admin" else "employee",
            "action": str(row.get("action") or ""),
            "summary": str(row.get("summary") or ""),
            "target_type": str(row.get("target_type") or ""),
            "target_id": str(row.get("target_id") or ""),
            "target_label": str(row.get("target_label") or ""),
            "subject_employee_id": str(row.get("subject_employee_id") or ""),
            "subject_name": str(row.get("subject_name") or ""),
            "before": row.get("before"),
            "after": row.get("after"),
        }

    def _notify(self, title: str, message: str, kind: str) -> None:
        """A notification follows an action that is already saved, so a failure here is logged, not raised."""
        try:
            self._insert_new(
                "notifications",
                "n-",
                {
                    "title": title,
                    "message": message,
                    "kind": kind,
                    "created_at": now_manila_iso(),
                    "read": False,
                },
            )
        except Exception:
            logger.exception("Notification was not saved: %s", title)

    def _notification(self, row: dict) -> dict:
        return {
            "id": row["id"],
            "title": row["title"],
            "message": row["message"],
            "kind": row.get("kind") or "info",
            "created_at": str(row.get("created_at") or ""),
            "read": bool(row.get("read", False)),
        }

def _token_ttl(token: str) -> float:
    try:
        payload = token.split(".")[1]
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        remaining = float(data.get("exp", 0)) - time.time()
    except Exception:
        return 45
    return max(0.0, min(45.0, remaining))


def _month_bounds(month: str) -> tuple[str, str]:
    year, month_number = (int(part) for part in month.split("-"))
    if month_number == 12:
        return f"{year:04d}-12-01", f"{year + 1:04d}-01-01"
    return f"{year:04d}-{month_number:02d}-01", f"{year:04d}-{month_number + 1:02d}-01"
