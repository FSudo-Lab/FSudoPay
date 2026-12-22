"""CloudStore against a fake Supabase that behaves like PostgREST.

The fake returns at most 1,000 rows per request, creates ids from sequences the way
migration 027 does, rejects duplicate ids, and runs the *_with_audit functions in one
transaction (all or nothing).
"""

import copy
import logging
import os
import shutil
import sys
import tempfile
import threading
from collections import defaultdict
from pathlib import Path
from types import SimpleNamespace

import pytest

_backend = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_backend))

if "FSUDOPAY_DATA" not in os.environ:
    _tmp_db = Path(tempfile.mkdtemp(prefix="fsudopay-cloud-test-")) / "fsudopay.json"
    shutil.copy(_backend / "data" / "fsudopay.json", _tmp_db)
    os.environ["FSUDOPAY_DATA"] = str(_tmp_db)

from app import store  # noqa: E402
from app.cloud_store import PAGE_SIZE, CloudStore  # noqa: E402

PREFIXES = {
    "employees": "e-",
    "job_roles": "jr-",
    "notifications": "n-",
    "employee_requests": "r-",
    "hr_overtime_requests": "ot-",
    "audit_log": "a-",
    "payouts": "p-",
}
KEYS = {"payments": ("employee_id", "month"), "attendance": ("employee_id", "work_date")}


class FakeAPIError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class FakeDB:
    def __init__(self, *, id_defaults: bool = True, functions: bool = True) -> None:
        self.tables: dict[str, list[dict]] = defaultdict(list)
        self.next_number: dict[str, int] = defaultdict(lambda: 1)
        self.id_defaults = id_defaults
        self.functions = functions
        self.fail_inserts: set[str] = set()
        self.lock = threading.RLock()
        self.calls: list[tuple[str, dict]] = []

    def seed(self, table: str, rows: list[dict]) -> None:
        self.tables[table].extend(copy.deepcopy(rows))
        prefix = PREFIXES.get(table)
        if prefix:
            numbers = [int(str(row["id"])[len(prefix):]) for row in rows if str(row.get("id", "")).startswith(prefix)]
            self.next_number[table] = max(numbers, default=0) + 1

    def insert_one(self, table: str, row: dict) -> dict:
        if table in self.fail_inserts:
            raise FakeAPIError("XX000", f"{table} is not available")
        row = dict(row)
        if "id" not in row and table in PREFIXES:
            if not self.id_defaults:
                raise FakeAPIError("23502", f'null value in column "id" of relation "{table}"')
            row["id"] = f"{PREFIXES[table]}{self.next_number[table]}"
            self.next_number[table] += 1
        if "id" in row and any(item.get("id") == row["id"] for item in self.tables[table]):
            raise FakeAPIError("23505", f"duplicate key value violates unique constraint \"{table}_pkey\"")
        self.tables[table].append(row)
        return dict(row)

    def rpc(self, name: str, params: dict):
        self.calls.append((name, copy.deepcopy(params)))
        if not self.functions:
            raise FakeAPIError("PGRST202", f"Could not find the function public.{name}")
        with self.lock:
            saved = copy.deepcopy(dict(self.tables)), dict(self.next_number)
            try:
                return getattr(self, f"_fn_{name}")(**params)
            except Exception:
                self.tables = defaultdict(list, saved[0])
                self.next_number = defaultdict(lambda: 1, saved[1])
                raise

    def _audit(self, rows) -> None:
        for row in rows or []:
            self.insert_one("audit_log", row)

    def _fn_update_employee_with_audit(self, p_employee_id, p_changes, p_audit):
        person = next(
            (row for row in self.tables["employees"] if row["id"] == p_employee_id and not row.get("deleted_at")),
            None,
        )
        if person is None:
            return False
        person.update(p_changes)
        self._audit(p_audit)
        return True

    def _fn_set_month_total_with_audit(self, p_employee_id, p_month, p_total, p_audit):
        row = self._payment(p_employee_id, p_month)
        if row and row.get("paid"):
            return "locked"
        if row:
            row["total_override"] = p_total
        else:
            self.insert_one(
                "payments",
                {"employee_id": p_employee_id, "month": p_month, "paid": False, "total_override": p_total},
            )
        self._audit(p_audit)
        return "saved"

    def _fn_set_paid_with_audit(self, p_employee_id, p_month, p_paid, p_snapshot, p_audit):
        row = self._payment(p_employee_id, p_month)
        if row is None:
            row = self.insert_one("payments", {"employee_id": p_employee_id, "month": p_month, "paid": False})
            row = self._payment(p_employee_id, p_month)
        row["paid"] = p_paid
        if p_paid and p_snapshot is not None:
            row["snapshot"] = p_snapshot
        self._audit(p_audit)

    def _fn_record_payout_with_audit(self, p_employee_id, p_month, p_work_dates, p_total, p_snapshot, p_audit):
        taken = {
            day
            for row in self.tables["payouts"]
            if row["employee_id"] == p_employee_id and row["month"] == p_month
            for day in row["work_dates"]
        }
        if taken & set(p_work_dates):
            return None
        saved = self.insert_one(
            "payouts",
            {
                "employee_id": p_employee_id,
                "month": p_month,
                "paid_at": "2026-12-22T10:00:00+08:00",
                "total_salary": p_total,
                "work_dates": list(p_work_dates),
                "snapshot": p_snapshot,
            },
        )
        row = self._payment(p_employee_id, p_month)
        if row and not row.get("paid"):
            row["total_override"] = None
        self._audit(p_audit)
        return saved["id"]

    def _fn_save_settings_with_audit(self, p_changes, p_holidays, p_audit):
        for row in self.tables["company_settings"]:
            row.update(p_changes)
        if p_holidays is not None:
            self.tables["holidays"] = [{"holiday_date": day} for day in sorted(set(p_holidays))]
        self._audit(p_audit)

    def _payment(self, employee_id: str, month: str) -> dict | None:
        return next(
            (row for row in self.tables["payments"] if row["employee_id"] == employee_id and row["month"] == month),
            None,
        )


class FakeQuery:
    def __init__(self, db: FakeDB, table: str) -> None:
        self.db = db
        self.table = table
        self.mode = "select"
        self.filters: list = []
        self.orders: list[tuple[str, bool]] = []
        self.offset = 0
        self.count: int | None = None
        self.payload = None
        self.conflict: tuple[str, ...] = ()

    def select(self, *_columns, **_kwargs):
        self.mode = "select"
        return self

    def insert(self, rows, **_kwargs):
        self.mode, self.payload = "insert", rows
        return self

    def update(self, changes, **_kwargs):
        self.mode, self.payload = "update", changes
        return self

    def upsert(self, rows, on_conflict: str = "", **_kwargs):
        self.mode, self.payload = "upsert", rows
        self.conflict = tuple(key.strip() for key in on_conflict.split(",") if key.strip())
        return self

    def delete(self, **_kwargs):
        self.mode = "delete"
        return self

    def eq(self, column, value):
        self.filters.append(lambda row: row.get(column) == value)
        return self

    def neq(self, column, value):
        self.filters.append(lambda row: row.get(column) != value)
        return self

    def gte(self, column, value):
        self.filters.append(lambda row: str(row.get(column) or "") >= str(value))
        return self

    def lte(self, column, value):
        self.filters.append(lambda row: str(row.get(column) or "") <= str(value))
        return self

    def lt(self, column, value):
        self.filters.append(lambda row: str(row.get(column) or "") < str(value))
        return self

    def is_(self, column, value):
        self.filters.append(lambda row: row.get(column) is None if value == "null" else row.get(column) == value)
        return self

    def order(self, column, desc: bool = False, **_kwargs):
        self.orders.append((column, desc))
        return self

    def limit(self, count: int):
        self.count = count
        return self

    def range(self, start: int, end: int):
        self.offset, self.count = start, end - start + 1
        return self

    def _matching(self) -> list[dict]:
        return [row for row in self.db.tables[self.table] if all(check(row) for check in self.filters)]

    def execute(self):
        with self.db.lock:
            return SimpleNamespace(data=self._run())

    def _run(self):
        if self.mode == "insert":
            rows = self.payload if isinstance(self.payload, list) else [self.payload]
            return [self.db.insert_one(self.table, row) for row in rows]
        if self.mode == "update":
            matched = self._matching()
            for row in matched:
                row.update(self.payload)
            return [dict(row) for row in matched]
        if self.mode == "delete":
            matched = self._matching()
            self.db.tables[self.table] = [row for row in self.db.tables[self.table] if row not in matched]
            return [dict(row) for row in matched]
        if self.mode == "upsert":
            saved = []
            for row in self.payload if isinstance(self.payload, list) else [self.payload]:
                found = next(
                    (item for item in self.db.tables[self.table] if all(item.get(k) == row.get(k) for k in self.conflict)),
                    None,
                )
                if found is None:
                    saved.append(self.db.insert_one(self.table, row))
                else:
                    found.update(row)
                    saved.append(dict(found))
            return saved
        rows = [dict(row) for row in self._matching()]
        for column, desc in reversed(self.orders):
            rows.sort(key=lambda row: "" if row.get(column) is None else str(row.get(column)), reverse=desc)
        count = PAGE_SIZE if self.count is None else min(self.count, PAGE_SIZE)
        return rows[self.offset : self.offset + count]


class FakeAdmin:
    def __init__(self, users: list) -> None:
        self.users = users

    def list_users(self, page: int | None = None, per_page: int | None = None):
        page = page or 1
        per_page = per_page or 50
        return self.users[(page - 1) * per_page : page * per_page]


class FakeRpc:
    def __init__(self, db: FakeDB, name: str, params: dict) -> None:
        self.db, self.name, self.params = db, name, params

    def execute(self):
        return SimpleNamespace(data=self.db.rpc(self.name, self.params))


class FakeClient:
    def __init__(self, db: FakeDB, users: list | None = None) -> None:
        self.db = db
        self.auth = SimpleNamespace(admin=FakeAdmin(users or []))

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self.db, name)

    def rpc(self, name: str, params: dict) -> FakeRpc:
        return FakeRpc(self.db, name, params)


def make_store(db: FakeDB, users: list | None = None) -> CloudStore:
    cloud = CloudStore.__new__(CloudStore)
    cloud.secret = cloud.auth_client = FakeClient(db, users)
    cloud._lock = threading.Lock()
    cloud._cache = {}
    cloud._inflight = {}
    return cloud


MIGUEL = {
    "id": "e-1",
    "name": "Miguel Santos",
    "position": "Frontend Developer",
    "department": "",
    "per_day_fee": 1200,
    "work_days": [0, 1, 2, 3, 4],
    "created_at": "2026-08-01T09:00:00+08:00",
    "deleted_at": None,
}


def numbered(prefix: str, count: int, **fields) -> list[dict]:
    return [{"id": f"{prefix}{n}", "created_at": f"2026-01-01T00:00:{n % 60:02d}+08:00", **fields} for n in range(1, count + 1)]


def audit_row(action: str = "employee.updated") -> dict:
    return {
        "created_at": "2026-12-16T09:00:00+08:00",
        "actor_id": "u-admin",
        "actor_name": "Hannah Reyes",
        "actor_role": "admin",
        "action": action,
        "summary": "Updated Miguel Santos.",
        "target_type": "employee",
        "target_id": "e-1",
        "target_label": "Miguel Santos",
        "subject_employee_id": "e-1",
        "subject_name": "Miguel Santos",
        "before": {"per_day_fee": 1200},
        "after": {"per_day_fee": 1500},
    }


def busy_db(**kwargs) -> FakeDB:
    """Every table with an id prefix already holds 1,050 rows."""
    db = FakeDB(**kwargs)
    db.seed("employees", [MIGUEL])
    db.seed("company_settings", [{"id": True, "ot_hourly_rate": 200, "holiday_day_rate": 2, "company_name": "FSudoLab"}])
    db.seed("notifications", numbered("n-", 1050, title="Old", message="Old", kind="info", read=True))
    db.seed(
        "employee_requests",
        numbered("r-", 1050, employee_id="e-1", type="leave", status="rejected", start_date="2026-01-01", end_date="2026-01-01"),
    )
    db.seed(
        "hr_overtime_requests",
        numbered("ot-", 1050, employee_id="e-1", work_date="2026-01-01", day_length="whole", status="rejected"),
    )
    db.seed("audit_log", numbered("a-", 1050, action="employee.updated", actor_role="admin"))
    return db


def test_new_records_save_past_1000_rows():
    db = busy_db()
    cloud = make_store(db)

    cloud._notify("Salary marked as paid", "Miguel Santos's salary was marked as paid.", "payroll")
    request = cloud.add_employee_request(
        employee_id="e-1", request_type="leave", start_date="2026-12-20", end_date="2026-12-20", reason="Family"
    )
    overtime = cloud.add_hr_overtime(employee_ids=["e-1"], work_date="2026-12-20", day_length="whole", reason="Release")
    saved = cloud.record_audit(audit_row())

    assert request["id"] == "r-1051"
    assert [row["id"] for row in overtime["created"]] == ["ot-1051"]
    assert saved["id"] == "a-1051"
    notes = [row["id"] for row in db.tables["notifications"]]
    assert len(notes) == len(set(notes)) == 1053
    assert {"n-1051", "n-1052", "n-1053"} <= set(notes)


def test_lists_read_every_row_past_1000():
    db = busy_db()
    january = [
        {"employee_id": "e-1", "work_date": f"2026-01-{1 + n % 28:02d}", "time_in": "x", "time_out": "y"}
        for n in range(1100)
    ]
    db.seed("attendance", january + [{"employee_id": "e-9", "work_date": "2026-03-02", "time_in": "x", "time_out": "y"}])
    cloud = make_store(db)

    assert len(cloud.list_notifications()) == 1050
    assert len(cloud.list_audit()) == 1050
    assert len(cloud.list_employee_requests()) == 1050
    assert len(cloud.list_hr_overtime()) == 1050
    assert "2026-03" in cloud.available_months()


def test_two_saves_at_the_same_moment_get_different_ids():
    db = busy_db()
    cloud = make_store(db)
    start = threading.Barrier(20)

    def save(n: int) -> None:
        start.wait()
        cloud._notify("Request filed", f"Request {n}", "employee")

    threads = [threading.Thread(target=save, args=(n,)) for n in range(20)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    new = [row["id"] for row in db.tables["notifications"] if row["title"] == "Request filed"]
    assert len(new) == len(set(new)) == 20


def test_before_migration_ids_still_use_the_highest_across_every_row(caplog):
    db = busy_db(id_defaults=False)
    cloud = make_store(db)

    with caplog.at_level(logging.WARNING):
        saved = cloud.record_audit(audit_row())

    assert saved["id"] == "a-1051"
    assert "027_database_ids_and_audited_saves.sql" in caplog.text


def test_failed_notification_is_logged_and_mark_paid_still_saves(caplog):
    db = busy_db()
    db.fail_inserts.add("notifications")
    cloud = make_store(db)

    with caplog.at_level(logging.ERROR):
        cloud.set_paid("e-1", "2026-11", True, {"total_salary": 3200}, audit=[audit_row("payroll.paid")])

    payment = db._payment("e-1", "2026-11")
    assert payment["paid"] is True
    assert payment["snapshot"] == {"total_salary": 3200}
    assert any(row["action"] == "payroll.paid" for row in db.tables["audit_log"])
    assert "Notification was not saved" in caplog.text


def test_salary_change_saves_with_its_audit_past_1000_audit_rows():
    db = busy_db()
    cloud = make_store(db)

    updated = cloud.update_employee("e-1", per_day_fee=1500, work_days=None, audit=[audit_row()])

    assert updated["per_day_fee"] == 1500
    name, params = next(call for call in db.calls if call[0] == "update_employee_with_audit")
    assert params["p_changes"] == {"per_day_fee": 1500}
    newest = db.tables["audit_log"][-1]
    assert newest["id"] == "a-1051"
    assert newest["action"] == "employee.updated"
    assert newest["after"] == {"per_day_fee": 1500}


def test_salary_change_and_its_audit_save_together_or_not_at_all():
    db = busy_db()
    db.fail_inserts.add("audit_log")
    cloud = make_store(db)

    with pytest.raises(FakeAPIError):
        cloud.update_employee("e-1", per_day_fee=1500, work_days=None, audit=[audit_row()])

    assert db.tables["employees"][0]["per_day_fee"] == 1200
    with pytest.raises(FakeAPIError):
        cloud.set_month_total("e-1", "2026-11", 9999, audit=[audit_row("payroll.total_changed")])
    assert db._payment("e-1", "2026-11") is None


def test_month_total_on_a_paid_month_saves_nothing():
    db = busy_db()
    db.seed("payments", [{"employee_id": "e-1", "month": "2026-10", "paid": True}])
    cloud = make_store(db)

    result = cloud.set_month_total("e-1", "2026-10", 9999, audit=[audit_row("payroll.total_changed")])

    assert result["locked"] is True
    assert "total_override" not in db._payment("e-1", "2026-10")
    assert not any(row["action"] == "payroll.total_changed" for row in db.tables["audit_log"])


def test_before_migration_pay_changes_still_save_and_audit():
    db = busy_db(functions=False)
    cloud = make_store(db)

    cloud.update_employee("e-1", per_day_fee=1500, work_days=None, audit=[audit_row()])
    saved = cloud.set_month_total("e-1", "2026-11", 3200, audit=[audit_row("payroll.total_changed")])

    assert db.tables["employees"][0]["per_day_fee"] == 1500
    assert saved["total_salary"] == 3200
    actions = [row["action"] for row in db.tables["audit_log"][-2:]]
    assert actions == ["employee.updated", "payroll.total_changed"]


def test_new_daily_fee_shows_even_after_timing_in_today():
    from app.clock import today_manila_iso

    db = busy_db()
    db.seed(
        "attendance",
        [
            {
                "employee_id": "e-1",
                "work_date": today_manila_iso(),
                "time_in": f"{today_manila_iso()}T09:00:00+08:00",
                "time_out": None,
                "breaks": [],
                "per_day_fee": 1200,
            }
        ],
    )
    cloud = make_store(db)

    updated = cloud.update_employee("e-1", per_day_fee=1500, work_days=None, position="Frontend Developer")

    assert db.tables["employees"][0]["per_day_fee"] == 1500
    assert updated["per_day_fee"] == 1500
    assert cloud.get_employee("e-1")["per_day_fee"] == 1500
    assert next(row for row in cloud.list_employees() if row["id"] == "e-1")["per_day_fee"] == 1500
    assert cloud.today_punch("e-1")["per_day_fee"] == 1200
    assert any("₱1,200.00 to ₱1,500.00" in row["message"] for row in db.tables["notifications"])


def test_login_emails_are_found_past_the_first_page_of_users():
    users = [
        SimpleNamespace(id=f"user-{n}", email=f"person{n}@gmail.com", user_metadata={}) for n in range(1, 1201)
    ]
    db = FakeDB()
    db.seed("profiles", [{"id": "user-1150", "name": "Late Joiner", "role": "employee", "employee_id": None}])
    cloud = make_store(db, users)

    found = cloud.find_auth_account("person1150@gmail.com")

    assert found is not None
    assert found["id"] == "user-1150"


def test_payouts_save_with_audit_and_refuse_a_day_already_paid():
    db = busy_db()
    db.seed("payments", [{"employee_id": "e-1", "month": "2026-12", "paid": False, "total_override": 900}])
    cloud = make_store(db)

    first = cloud.record_payout("e-1", "2026-12", ["2026-12-07"], 900, {"total_salary": 900}, audit=[audit_row("payroll.paid")])
    assert first["id"] == "p-1"
    assert first["paid_at"]
    assert db._payment("e-1", "2026-12")["total_override"] is None
    assert any(row["action"] == "payroll.paid" for row in db.tables["audit_log"])

    second = cloud.record_payout("e-1", "2026-12", ["2026-12-08"], 1200, {"total_salary": 1200})
    assert second["id"] == "p-2"
    again = cloud.record_payout("e-1", "2026-12", ["2026-12-08", "2026-12-09"], 2400, {"total_salary": 2400})
    assert again == store.PAYOUT_OVERLAP_MESSAGE
    assert [row["id"] for row in db.tables["payouts"]] == ["p-1", "p-2"]

    assert cloud.day_is_paid("e-1", "2026-12-07") is True
    assert cloud.day_is_paid("e-1", "2026-12-09") is False
    history = cloud.employee_history("e-1")
    assert [item["id"] for item in history["payouts"]["2026-12"]] == ["p-1", "p-2"]


def test_before_migration_029_mark_paid_pays_the_whole_month(caplog):
    db = busy_db(functions=False)
    cloud = make_store(db)

    with caplog.at_level(logging.WARNING):
        payout = cloud.record_payout("e-1", "2026-12", ["2026-12-07"], 900, {"total_salary": 900}, audit=[audit_row("payroll.paid")])

    assert payout["paid_at"] is None
    assert db._payment("e-1", "2026-12")["paid"] is True
    assert "029_payouts.sql" in caplog.text
