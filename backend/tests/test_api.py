import os
import shutil
import sys
import tempfile
from pathlib import Path

_backend = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_backend))

# Tests write through the JSON database. Use a copy so the sample file stays put.
_tmp_db = Path(tempfile.mkdtemp(prefix="fsudopay-test-")) / "fsudopay.json"
shutil.copy(_backend / "data" / "fsudopay.json", _tmp_db)
os.environ["FSUDOPAY_DATA"] = str(_tmp_db)

from datetime import date, datetime, timedelta  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import clock, store  # noqa: E402
from app.main import app  # noqa: E402
from app.services import payroll  # noqa: E402

client = TestClient(app)

_real_rest_day_block = store.rest_day_block


@pytest.fixture(autouse=True)
def _every_day_is_a_work_day(monkeypatch):
    """Time-in tests use the real date. Keep them passing on weekends; rest-day tests opt back in."""
    monkeypatch.setattr(store, "rest_day_block", lambda employee_id, day=None: None)


def login(email: str, password: str = "demo1234") -> dict:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def login_onboarded(email: str, temp_password: str = "demo1234", new_password: str = "Onboarded1!") -> dict:
    headers = login(email, temp_password)
    changed = client.post(
        "/auth/password",
        json={"current_password": temp_password, "new_password": new_password},
        headers=headers,
    )
    assert changed.status_code == 200, changed.text
    return {"Authorization": f"Bearer {changed.json()['token']}"}


def pay_current_month(admin: dict, employee_id: str) -> None:
    """Pay whatever is unpaid this month. A month with nothing unpaid has nothing to pay."""
    month = payroll.default_month()
    res = client.patch(f"/payroll/{employee_id}/{month}/paid", json={"paid": True}, headers=admin)
    assert res.status_code == 200 or (res.status_code == 409 and "Nothing to pay" in res.text), res.text


def set_inactive(admin: dict, employee_id: str, reason: str = "Resigned", notes: str = ""):
    return client.post(
        f"/employees/{employee_id}/inactive",
        json={"reason": reason, "notes": notes},
        headers=admin,
    )


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_hr_profile_includes_job_and_blank_location():
    res = client.post("/auth/login", json={"email": "admin@fsudopay.demo", "password": "demo1234"})
    assert res.status_code == 200
    user = res.json()["user"]
    assert user["name"] == "Hannah Reyes"
    assert user["position"] == "HR"
    assert user["location"] == ""
    me = client.get("/auth/me", headers={"Authorization": f"Bearer {res.json()['token']}"})
    assert me.status_code == 200
    assert me.json()["position"] == "HR"
    assert me.json()["location"] == ""
    assert me.json()["joined_at"].startswith("2026-08-01")


def test_login_rejects_bad_password():
    res = client.post("/auth/login", json={"email": "admin@fsudopay.demo", "password": "nope"})
    assert res.status_code == 401


def test_login_reports_when_database_is_unreachable():
    from unittest.mock import patch

    from app.cloud_store import CloudUnavailable

    class FakeCloud:
        def sign_in(self, email, password):
            raise CloudUnavailable("The internet connection is slow. Please try again.")

    with patch.object(store, "_cloud", return_value=FakeCloud()):
        res = client.post("/auth/login", json={"email": "admin@fsudopay.demo", "password": "demo1234"})
    assert res.status_code == 503
    assert "slow" in res.json()["detail"].lower()


def test_slow_network_on_hr_pages_says_try_again():
    from unittest.mock import patch

    from app.cloud_store import CloudUnavailable, SLOW_NETWORK

    headers = login("admin@fsudopay.demo")
    with patch("app.store.list_notifications", side_effect=CloudUnavailable(SLOW_NETWORK)):
        res = client.get("/notifications", headers=headers)
    assert res.status_code == 503
    assert "try again" in res.json()["detail"].lower()


def test_protected_routes_need_token():
    assert client.get("/payroll").status_code == 401
    assert client.get("/me/salary").status_code == 401


def test_tampered_token_rejected():
    headers = login("admin@fsudopay.demo")
    bad = {"Authorization": headers["Authorization"][:-3] + "abc"}
    assert client.get("/auth/me", headers=bad).status_code == 401


def test_employee_cannot_use_admin_routes():
    headers = login("employee@fsudopay.demo")
    assert client.get("/payroll", headers=headers).status_code == 403
    assert client.get("/employees", headers=headers).status_code == 403
    res = client.patch("/payroll/e-1/2026-01/paid", json={"paid": True}, headers=headers)
    assert res.status_code == 403
    assert client.patch("/payroll/e-1/2026-01/total", json={"total_salary": 100}, headers=headers).status_code == 403


def test_admin_cannot_view_own_salary_without_employee_record():
    headers = login("admin@fsudopay.demo")
    assert client.get("/me/salary", headers=headers).status_code == 403


def test_employee_sees_only_own_salary():
    headers = login("employee@fsudopay.demo")
    res = client.get("/me/salary", headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["employee_id"] == "e-1"
    assert body["total_salary"] == round(body["regular_pay"] + body["ot_pay"] + body["holiday_pay"], 2)


def test_salary_math_regular_and_ot():
    month = payroll.default_month()
    emp = store.get_employee("e-1")
    row = payroll.compute_month(emp, month)
    assert row["total_salary"] == round(row["regular_pay"] + row["ot_pay"] + row["holiday_pay"], 2)
    assert row["regular_days"] + row["ot_days"] == row["days_worked"]
    # Every OT date must fall outside the work week (default Saturday/Sunday)
    for d in row["ot_dates"]:
        assert date.fromisoformat(d).weekday() in (5, 6)


def test_salary_requires_time_in_and_time_out():
    emp = store.get_employee("e-1")
    monday = date(2026, 1, 5)
    incomplete = {
        "time_in": "2026-01-05T08:00:00+08:00",
        "time_out": None,
        "breaks": [],
    }
    unpaid = payroll.compute_month(
        emp,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {emp["id"]: {monday: incomplete}},
        },
    )
    assert unpaid["days_worked"] == 0
    assert unpaid["regular_pay"] == 0
    assert unpaid["total_salary"] == 0

    ghost = payroll.compute_month(
        emp,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {},
        },
    )
    assert ghost["days_worked"] == 0
    assert ghost["total_salary"] == 0

    complete = {**incomplete, "time_out": "2026-01-05T17:00:00+08:00"}
    paid = payroll.compute_month(
        emp,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {emp["id"]: {monday: complete}},
        },
    )
    assert paid["days_worked"] == 1
    assert paid["regular_hours"] == 8
    assert paid["worked_hours"] == 8
    assert paid["regular_pay"] == round(emp["per_day_fee"], 2)
    assert paid["days"][0]["time_in"] == complete["time_in"]
    assert paid["days"][0]["time_out"] == complete["time_out"]
    assert paid["days"][0]["earnings"] == paid["total_salary"]

    short_day = {
        "time_in": "2026-01-05T09:00:00+08:00",
        "time_out": "2026-01-05T17:00:00+08:00",
        "breaks": [],
    }
    seven = payroll.compute_month(
        emp,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {emp["id"]: {monday: short_day}},
        },
    )
    assert seven["regular_pay"] == round(emp["per_day_fee"] * 7 / 8, 2)

    one_hour = {
        "time_in": "2026-01-05T08:00:00+08:00",
        "time_out": "2026-01-05T09:00:00+08:00",
        "breaks": [],
    }
    hour = payroll.compute_month(
        emp,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {emp["id"]: {monday: one_hour}},
        },
    )
    assert hour["regular_pay"] == round(emp["per_day_fee"] / 8, 2)

    minute = {
        "time_in": "2026-01-05T09:46:00+08:00",
        "time_out": "2026-01-05T09:47:00+08:00",
        "breaks": [],
    }
    tiny = payroll.compute_month(
        emp,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {emp["id"]: {monday: minute}},
        },
    )
    assert tiny["regular_pay"] < emp["per_day_fee"]
    assert tiny["regular_pay"] == round(emp["per_day_fee"] * 0.02 / 8, 2)


def _approved_ot(day: str, time_from: str = "17:00", time_to: str = "22:00") -> dict:
    return {
        "type": "overtime",
        "status": "approved",
        "schedule": [{"work_date": day, "time_from": time_from, "time_to": time_to}],
    }


def _add_approved_ot(request_id: str, employee_id: str, day: str, time_from: str, time_to: str) -> None:
    store._state.setdefault("employee_requests", []).append(
        {"id": request_id, "employee_id": employee_id, **_approved_ot(day, time_from, time_to)}
    )


def _drop_request(request_id: str) -> None:
    store._state["employee_requests"] = [
        row for row in store._state.get("employee_requests", []) if row.get("id") != request_id
    ]


def _late_monday_context(emp: dict, overtime: list[dict]) -> dict:
    monday = date(2026, 1, 5)
    punch = {
        "time_in": "2026-01-05T08:00:00+08:00",
        "time_out": "2026-01-05T19:00:00+08:00",
        "breaks": [],
    }
    return {
        "days": {emp["id"]: [monday]},
        "holidays": set(),
        "hourly": 200.0,
        "holiday_rate": 2.0,
        "paid": {},
        "punches": {emp["id"]: {monday: punch}},
        "overtime": {emp["id"]: overtime},
    }


def test_weekday_extra_ot_uses_hourly_rate():
    emp = store.get_employee("e-1")
    assert date(2026, 1, 5).weekday() == 0
    row = payroll.compute_month(emp, "2026-01", _late_monday_context(emp, [_approved_ot("2026-01-05")]))
    assert row["extra_ot_hours"] == 2.0
    assert row["extra_ot_pay"] == 400.0
    assert row["ot_pay"] == 400.0
    assert row["regular_pay"] == round(emp["per_day_fee"], 2)


def test_unapproved_late_hours_are_not_paid_as_overtime():
    emp = store.get_employee("e-1")
    pending = {**_approved_ot("2026-01-05"), "status": "pending"}
    row = payroll.compute_month(emp, "2026-01", _late_monday_context(emp, [pending]))
    assert row["extra_ot_hours"] == 0.0
    assert row["extra_ot_pay"] == 0.0
    assert row["regular_pay"] == round(emp["per_day_fee"], 2)
    assert row["days"][0]["earnings"] == round(emp["per_day_fee"], 2)


def test_overtime_pays_only_the_approved_hours():
    emp = store.get_employee("e-1")
    row = payroll.compute_month(emp, "2026-01", _late_monday_context(emp, [_approved_ot("2026-01-05", "17:00", "18:00")]))
    assert row["extra_ot_hours"] == 1.0
    assert row["extra_ot_pay"] == 200.0
    other_day = payroll.compute_month(emp, "2026-01", _late_monday_context(emp, [_approved_ot("2026-01-06")]))
    assert other_day["extra_ot_hours"] == 0.0


def _one_day_context(emp: dict, day: date, time_in: str, time_out: str, overtime: list[dict], review: bool = False) -> dict:
    key = day.isoformat()
    punch = {
        "time_in": f"{key}T{time_in}:00+08:00",
        "time_out": f"{key}T{time_out}:00+08:00",
        "breaks": [],
        **({"needs_review": True} if review else {}),
    }
    return {
        "days": {emp["id"]: [day]},
        "holidays": set(),
        "hourly": 200.0,
        "holiday_rate": 2.0,
        "paid": {},
        "punches": {emp["id"]: {day: punch}},
        "overtime": {emp["id"]: overtime},
    }


def test_rest_day_pays_only_the_approved_overtime_hours():
    emp = {**store.get_employee("e-1"), "work_days": [0, 1, 2, 3, 4]}
    saturday = date(2026, 1, 10)
    assert saturday.weekday() == 5
    # QA example: OT approved 3:00-5:00 PM, timed in at 1:00 PM, out at 5:00 PM -> 2 hours, not 4.
    row = payroll.compute_month(emp, "2026-01", _one_day_context(emp, saturday, "13:00", "17:00", [_approved_ot("2026-01-10", "15:00", "17:00")]))
    assert row["ot_days"] == 1
    assert row["ot_pay"] == 400.0
    assert row["days"][0]["earnings"] == 400.0

    # Lunch inside the approved time is still unpaid.
    lunch = payroll.compute_month(emp, "2026-01", _one_day_context(emp, saturday, "08:00", "17:00", [_approved_ot("2026-01-10", "08:00", "17:00")]))
    assert lunch["ot_pay"] == 8 * 200.0

    # No approved overtime on a rest day: nothing is paid.
    none = payroll.compute_month(emp, "2026-01", _one_day_context(emp, saturday, "13:00", "17:00", []))
    assert none["ot_pay"] == 0.0
    assert none["total_salary"] == 0.0


def test_overtime_waits_for_review_after_an_automatic_time_out():
    emp = store.get_employee("e-1")
    monday = date(2026, 1, 5)
    approved = [_approved_ot("2026-01-05", "17:00", "19:00")]
    # QA example: approved OT to 7:00 PM, timed out automatically at 7:00 PM, "Needs review".
    flagged = payroll.compute_month(emp, "2026-01", _one_day_context(emp, monday, "08:00", "19:00", approved, review=True))
    assert flagged["extra_ot_hours"] == 0.0
    assert flagged["ot_pay"] == 0.0
    assert flagged["regular_pay"] == round(emp["per_day_fee"], 2)
    assert flagged["days"][0]["earnings"] == round(emp["per_day_fee"], 2)

    # After HR reviews the day, the 2 approved hours are paid.
    reviewed = payroll.compute_month(emp, "2026-01", _one_day_context(emp, monday, "08:00", "19:00", approved))
    assert reviewed["extra_ot_hours"] == 2.0
    assert reviewed["ot_pay"] == 400.0

    # A rest day timed out automatically pays only the approved time before 5:00 PM until it is reviewed.
    rest = {**emp, "work_days": [0, 1, 2, 3, 4]}
    saturday = date(2026, 1, 10)
    rest_ot = [_approved_ot("2026-01-10", "15:00", "19:00")]
    held = payroll.compute_month(rest, "2026-01", _one_day_context(rest, saturday, "15:00", "19:00", rest_ot, review=True))
    assert held["ot_pay"] == 400.0
    cleared = payroll.compute_month(rest, "2026-01", _one_day_context(rest, saturday, "15:00", "19:00", rest_ot))
    assert cleared["ot_pay"] == 800.0


def test_morning_overtime_on_a_workday_does_not_move_the_automatic_time_out():
    from app.clock import approved_overtime_close, regular_auto_out_at

    monday = date(2026, 1, 5)
    morning = [_approved_ot("2026-01-05", "08:00", "10:00")]
    assert approved_overtime_close(monday, morning) == regular_auto_out_at(monday)
    evening = [_approved_ot("2026-01-05", "17:00", "20:00")]
    assert approved_overtime_close(monday, evening).hour == 20
    # On a rest day, auto time-out follows the approved OT To time even when before 5:00 PM.
    afternoon = [_approved_ot("2026-01-05", "14:00", "15:00")]
    assert approved_overtime_close(monday, afternoon, rest_day=True).hour == 15


def _punch(employee_id: str, day: str) -> None:
    store._state.setdefault("punches", {}).setdefault(employee_id, {})[day] = {
        "time_in": f"{day}T09:00:00+08:00",
        "time_out": f"{day}T17:00:00+08:00",
        "breaks": [],
    }


def _clear_punch(employee_id: str, day: str) -> None:
    store._state.get("punches", {}).get(employee_id, {}).pop(day, None)


def _work_a_day(employee_id: str, month: str | None = None) -> tuple[str, bool]:
    """Give the employee one finished Monday in the month, so there is pay to mark paid.

    Returns the day and whether it was added (False when that day was already worked).
    """
    month = month or payroll.default_month()
    year, mon = (int(part) for part in month.split("-"))
    day = next(date(year, mon, number) for number in range(1, 8) if date(year, mon, number).weekday() == 0)
    key = day.isoformat()
    existing = store._state.get("punches", {}).get(employee_id, {}).get(key)
    if existing and existing.get("time_out"):
        return key, False
    _punch(employee_id, key)
    return key, True


def _clear_payouts(employee_id: str, month: str) -> None:
    store._state["payouts"] = [
        item
        for item in store._state.get("payouts") or []
        if not (item.get("employee_id") == employee_id and item.get("month") == month)
    ]


def test_payroll_hides_employees_who_did_not_time_in():
    admin = login("admin@fsudopay.demo")
    month = payroll.default_month()
    year, mon = (int(part) for part in month.split("-"))
    day = next(date(year, mon, number) for number in range(1, 8) if date(year, mon, number).weekday() == 0)
    key = day.isoformat()
    _punch("e-1", key)
    try:
        summary = client.get(f"/payroll?month={month}", headers=admin).json()
        ids = {row["employee_id"] for row in summary["rows"]}
        assert "e-1" in ids
        assert "e-2" not in ids
        assert all(row["days_worked"] > 0 for row in summary["rows"])
        assert summary["employee_count"] == len(summary["rows"])
    finally:
        _clear_punch("e-1", key)


def test_customizing_work_week_moves_days_between_regular_and_ot():
    admin = login("admin@fsudopay.demo")
    month = payroll.default_month()
    year, mon = (int(part) for part in month.split("-"))
    friday = next(date(year, mon, number) for number in range(1, 8) if date(year, mon, number).weekday() == 4)
    key = friday.isoformat()
    _punch("e-2", key)
    # Rest-day work is paid only inside approved overtime.
    _add_approved_ot("ot-work-week", "e-2", key, "08:00", "17:00")
    try:
        before = client.get(f"/payroll?month={month}", headers=admin).json()
        row_before = next(r for r in before["rows"] if r["employee_id"] == "e-2")

        # Remove Friday from the work week: Fridays worked become OT.
        res = client.patch("/employees/e-2", json={"work_days": [0, 1, 2, 3]}, headers=admin)
        assert res.status_code == 200
        after = client.get(f"/payroll?month={month}", headers=admin).json()
        row_after = next(r for r in after["rows"] if r["employee_id"] == "e-2")

        assert row_after["days_worked"] == row_before["days_worked"]
        assert row_after["ot_days"] >= row_before["ot_days"]
        assert row_after["total_salary"] >= row_before["total_salary"]
    finally:
        _clear_punch("e-2", key)
        _drop_request("ot-work-week")
        client.patch("/employees/e-2", json={"work_days": [0, 1, 2, 3, 4]}, headers=admin)


def test_mark_paid_and_summary_totals():
    admin = login("admin@fsudopay.demo")
    month = payroll.default_month()
    year, mon = (int(part) for part in month.split("-"))
    day = next(date(year, mon, number) for number in range(1, 8) if date(year, mon, number).weekday() == 0)
    key = day.isoformat()
    _punch("e-4", key)
    try:
        res = client.patch(f"/payroll/e-4/{month}/paid", json={"paid": True}, headers=admin)
        assert res.status_code == 200
        summary = client.get(f"/payroll?month={month}", headers=admin).json()
        assert summary["total_payroll"] == round(summary["total_paid"] + summary["total_unpaid"], 2)
        assert all(row["days_worked"] > 0 for row in summary["rows"])
        assert next(r for r in summary["rows"] if r["employee_id"] == "e-4")["paid"] is True
        locked = client.patch(f"/payroll/e-4/{month}/paid", json={"paid": False}, headers=admin)
        assert locked.status_code == 409, locked.text
    finally:
        _clear_punch("e-4", key)
        store._state["payments"][("e-4", month)] = False
        store._state.get("payroll_snapshots", {}).pop(("e-4", month), None)


def test_welcome_email_includes_hire_details():
    from app.services.mail import welcome_html

    html = welcome_html(
        name="Paul Vergara",
        email="vergarapaul343@gmail.com",
        position="Frontend Developer",
        password="tempPass1",
        work_days=[0, 1, 2, 3, 4],
        company_name="FSudoLab",
        login_url="http://localhost:3000/login",
    )
    assert "Paul Vergara" in html
    assert "Frontend Developer" in html
    assert "Payroll by FSudoLab" not in html
    assert "Per day" not in html
    assert "₱1,200.00" not in html
    assert "FSudo" in html and "Pay" in html
    assert "cid:fsudopay-mark.png" in html
    assert "data:image" not in html
    assert "tempPass1" in html
    assert "change your password as soon as you log in" in html
    assert "http://localhost:3000/login" in html


def test_status_and_paid_emails_include_details():
    from app.services.mail import paid_html

    html = paid_html(
        name="Andrea Cruz",
        company_name="FSudoLab",
        month_label="December 2026",
        total_salary="₱12,000.00",
        days_worked="12",
        work_time="80h",
        logo_src="cid:fsudopay-mark.png",
    )
    assert "Andrea Cruz" in html
    assert "December 2026" in html
    assert "₱12,000.00" in html
    assert "12" in html
    assert "80h" in html
    assert "If you have not received this payment yet, contact HR." in html
    assert "cid:fsudopay-mark.png" in html


def test_add_employee_sends_welcome_email():
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    with patch("app.routers.employees.mail.send_welcome", return_value=True) as send:
        created = client.post(
            "/employees",
            json={
                "name": "Mail Hire",
                "position": "QA Engineer",
                "per_day_fee": 950,
                "email": "mail.hire@gmail.com",
                "password": "tempPass1",
                "work_days": [0, 1, 2, 3, 4],
            },
            headers=admin,
        )
    assert created.status_code == 201, created.text
    assert created.json()["invite_sent"] is True
    send.assert_called_once()
    sent = send.call_args.kwargs
    assert sent["email"] == "mail.hire@gmail.com"
    assert sent["name"] == "Mail Hire"
    assert sent["position"] == "QA Engineer"
    assert sent["per_day_fee"] == 950
    assert sent["password"] == "tempPass1"
    pay_current_month(admin, created.json()["id"])
    employee_id = created.json()["id"]
    with patch("app.routers.employees.mail.send_inactive", return_value=True) as inactive:
        assert set_inactive(admin, employee_id).status_code == 204
    inactive.assert_called_once()
    assert inactive.call_args.kwargs["email"] == "mail.hire@gmail.com"
    assert inactive.call_args.kwargs["reason"] == "Resigned"
    with patch("app.routers.employees.mail.send_active", return_value=True) as active:
        restored = client.post(f"/employees/{employee_id}/active", headers=admin)
    assert restored.status_code == 204, restored.text
    active.assert_called_once()
    assert active.call_args.kwargs["email"] == "mail.hire@gmail.com"
    _work_a_day(employee_id)
    with patch("app.routers.payroll.mail.send_paid", return_value=True) as paid:
        pay_current_month(admin, employee_id)
    paid.assert_called_once()
    sent = paid.call_args.kwargs
    assert sent["email"] == "mail.hire@gmail.com"
    assert sent["month"] == payroll.default_month()
    assert "total_salary" in sent
    assert "days_worked" in sent
    assert "worked_hours" in sent
    pay_current_month(admin, employee_id)
    set_inactive(admin, employee_id)


def test_set_active_stays_saved_when_the_notice_fails():
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Active Again",
            "position": "QA Engineer",
            "per_day_fee": 900,
            "email": "active.again@gmail.com",
            "password": "tempPass1",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    pay_current_month(admin, employee_id)
    assert set_inactive(admin, employee_id).status_code == 204
    with patch("app.routers.employees.mail.send_active", side_effect=OSError("mail down")):
        restored = client.post(f"/employees/{employee_id}/active", headers=admin)
    assert restored.status_code == 204, restored.text
    names = [row["name"] for row in client.get("/employees", headers=admin).json()]
    assert "Active Again" in names


def test_human_resources_job_is_an_admin_who_still_gets_paid(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    monkeypatch.setattr(
        clock,
        "now_manila",
        lambda now=None: datetime.now(clock.MANILA).replace(hour=12, minute=0, second=0, microsecond=0),
    )
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "New HR",
            "position": "Human Resources",
            "department": "HR",
            "per_day_fee": 800,
            "email": "new.hr@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    assert created.json()["role"] == "admin"
    employee_id = created.json()["id"]
    signed = client.post("/auth/login", json={"email": "new.hr@gmail.com", "password": "demo1234"})
    assert signed.status_code == 200, signed.text
    body = signed.json()["user"]
    assert body["role"] == "admin"
    assert body["employee_id"] == employee_id
    headers = {"Authorization": f"Bearer {signed.json()['token']}"}
    assert client.get("/employees", headers=headers).status_code == 403
    headers = login_onboarded("new.hr@gmail.com", "demo1234", "NewHrPass1!")
    assert client.get("/employees", headers=headers).status_code == 200
    clocked = client.post("/me/time-in", headers=headers)
    assert clocked.status_code == 200, clocked.text
    today = date.today().isoformat()
    team = client.get("/attendance", params={"date": today}, headers=admin).json()
    row = next(item for item in team if item["employee_id"] == employee_id)
    assert row["time_in"]

    associate = client.post(
        "/employees",
        json={
            "name": "HR Staff",
            "position": "HR Associate",
            "department": "HR",
            "per_day_fee": 900,
            "email": "hr.staff@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert associate.status_code == 201, associate.text
    assert associate.json()["role"] == "employee"
    staff = client.post("/auth/login", json={"email": "hr.staff@gmail.com", "password": "demo1234"})
    assert staff.json()["user"]["role"] == "employee"
    staff_headers = login_onboarded("hr.staff@gmail.com", "demo1234", "HrStaffPass1!")
    assert client.get("/employees", headers=staff_headers).status_code == 403

    promoted = client.patch(
        f"/employees/{associate.json()['id']}",
        json={"position": "Human Resources"},
        headers=admin,
    )
    assert promoted.status_code == 200, promoted.text
    assert promoted.json()["role"] == "admin"
    assert client.get("/employees", headers=staff_headers).status_code == 200
    demoted = client.patch(
        f"/employees/{associate.json()['id']}",
        json={"position": "HR Associate"},
        headers=admin,
    )
    assert demoted.status_code == 200, demoted.text
    assert demoted.json()["role"] == "employee"
    assert client.get("/employees", headers=staff_headers).status_code == 403

    own = client.post(
        f"/employees/{employee_id}/inactive",
        json={"reason": "Resigned", "notes": ""},
        headers=headers,
    )
    assert own.status_code == 409, own.text
    assert "own account" in own.json()["detail"].lower()
    pay_current_month(admin, employee_id)
    assert set_inactive(admin, employee_id).status_code == 204
    assert client.post("/auth/login", json={"email": "new.hr@gmail.com", "password": "demo1234"}).status_code == 401


def test_add_and_remove_employee():
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "New Hire",
            "position": "Frontend Developer",
            "department": "IT Department",
            "per_day_fee": 800,
            "email": "new.hire@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4, 5],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    assert created.json()["department"] == "IT Department"
    assert created.json()["email"] == "new.hire@gmail.com"
    assert created.json()["work_days"] == [0, 1, 2, 3, 4, 5]
    assert created.json()["created_at"]
    employee_id = created.json()["id"]
    assert client.post(
        "/auth/login",
        json={"email": "new.hire@gmail.com", "password": "demo1234"},
    ).status_code == 200
    rejected = client.post(
        "/employees",
        json={
            "name": "Bad Email",
            "position": "Frontend Developer",
            "per_day_fee": 800,
            "email": "bad.email@fsudopay.demo",
            "password": "demo1234",
        },
        headers=admin,
    )
    assert rejected.status_code == 422
    names = [row["name"] for row in client.get("/employees", headers=admin).json()]
    assert "New Hire" in names
    hired = client.post(
        "/auth/login",
        json={"email": "new.hire@gmail.com", "password": "demo1234"},
    )
    assert hired.status_code == 200
    hired_token = {"Authorization": f"Bearer {hired.json()['token']}"}
    missing_reason = set_inactive(admin, employee_id, reason="Not a reason")
    assert missing_reason.status_code == 422
    other = set_inactive(admin, employee_id, reason="Other", notes="")
    assert other.status_code == 422
    month = payroll.default_month()
    payroll_rows = client.get(f"/payroll?month={month}", headers=admin).json()["rows"]
    assert employee_id not in {row["employee_id"] for row in payroll_rows}
    assert all(row["days_worked"] > 0 for row in payroll_rows)
    assert set_inactive(admin, employee_id).status_code == 204
    names = [row["name"] for row in client.get("/employees", headers=admin).json()]
    assert "New Hire" not in names
    removed_names = [row["name"] for row in client.get("/employees?removed=true", headers=admin).json()]
    assert "New Hire" in removed_names
    stored = store.get_employee(employee_id)
    assert stored is not None
    assert stored["deleted_at"]
    assert client.post(
        "/auth/login",
        json={"email": "new.hire@gmail.com", "password": "demo1234"},
    ).status_code == 401
    assert client.get("/auth/me", headers=hired_token).status_code == 401
    assert client.patch(
        f"/employees/{employee_id}",
        json={"per_day_fee": 900},
        headers=admin,
    ).status_code == 404
    assert client.get(f"/payroll/{employee_id}", headers=admin).status_code == 200
    assert set_inactive(admin, employee_id).status_code == 404
    assert set_inactive(admin, "missing").status_code == 404
    notes = client.get("/notifications", headers=admin).json()
    assert any("set as inactive" in row["message"].lower() for row in notes)
    active = client.post(f"/employees/{employee_id}/active", headers=admin)
    assert active.status_code == 204, active.text
    stored = store.get_employee(employee_id)
    assert stored is not None
    assert not stored["deleted_at"]
    names = [row["name"] for row in client.get("/employees", headers=admin).json()]
    assert "New Hire" in names
    assert client.post(
        "/auth/login",
        json={"email": "new.hire@gmail.com", "password": "demo1234"},
    ).status_code == 200
    notes = client.get("/notifications", headers=admin).json()
    assert any("set as active" in row["message"].lower() for row in notes)
    assert client.post(f"/employees/{employee_id}/active", headers=admin).status_code == 404
    pay_current_month(admin, employee_id)
    assert set_inactive(admin, employee_id).status_code == 204


def test_payroll_lists_only_employees_who_timed_in(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    monkeypatch.setattr(
        clock,
        "now_manila",
        lambda now=None: datetime.now(clock.MANILA).replace(hour=12, minute=0, second=0, microsecond=0),
    )
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "No Punch Yet",
            "position": "QA Engineer",
            "per_day_fee": 800,
            "email": "no.punch@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    month = payroll.default_month()
    before = client.get(f"/payroll?month={month}", headers=admin).json()["rows"]
    assert employee_id not in {row["employee_id"] for row in before}
    worker = login_onboarded("no.punch@gmail.com")
    assert client.post("/me/time-in", headers=worker).status_code == 200
    assert client.post("/me/time-out", headers=worker).status_code == 200
    after = client.get(f"/payroll?month={month}", headers=admin).json()["rows"]
    row = next(item for item in after if item["employee_id"] == employee_id)
    assert row["days_worked"] >= 1
    assert row["paid"] is False
    own = next(item for item in client.get("/me/salaries", headers=worker).json() if item["month"] == month)
    detail = client.get(f"/me/salary?month={month}", headers=worker).json()
    assert own["days_worked"] == detail["days_worked"] >= 1
    assert own["total_salary"] == detail["total_salary"]
    blocked = set_inactive(admin, employee_id)
    assert blocked.status_code == 409, blocked.text
    assert "payroll" in blocked.json()["detail"].lower()
    pay_current_month(admin, employee_id)
    assert set_inactive(admin, employee_id).status_code == 204


def test_job_roles_add_and_block_in_use():
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    assert client.get("/job-roles", headers=employee).status_code == 403
    roles = client.get("/job-roles", headers=admin)
    assert roles.status_code == 200, roles.text
    backend = next(row for row in roles.json() if row["title"] == "Backend Developer")
    assert backend["employee_count"] >= 1
    blocked = client.delete(f"/job-roles/{backend['id']}", headers=admin)
    assert blocked.status_code == 409
    created = client.post(
        "/job-roles",
        json={"title": "Night Shift Cook", "per_day_fee": 880, "work_days": [0, 2, 4]},
        headers=admin,
    )
    assert created.status_code == 201, created.text
    assert created.json()["employee_count"] == 0
    assert created.json()["per_day_fee"] == 880
    assert created.json()["work_days"] == [0, 2, 4]
    changed = client.patch(
        f"/job-roles/{created.json()['id']}",
        json={"title": "Night Cook", "per_day_fee": 920, "work_days": [1, 3, 5]},
        headers=admin,
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["title"] == "Night Cook"
    assert changed.json()["per_day_fee"] == 920
    assert changed.json()["work_days"] == [1, 3, 5]
    renamed = next(row for row in client.get("/job-roles", headers=admin).json() if row["id"] == created.json()["id"])
    assert renamed["title"] == "Night Cook"
    again = client.post("/job-roles", json={"title": "night cook", "per_day_fee": 880}, headers=admin)
    assert again.status_code == 409
    removed = client.delete(f"/job-roles/{created.json()['id']}", headers=admin)
    assert removed.status_code == 204


def test_notifications_and_company_settings():
    employee = login("employee@fsudopay.demo")
    assert client.get("/notifications", headers=employee).status_code == 403
    admin = login("admin@fsudopay.demo")
    notes = client.get("/notifications", headers=admin)
    assert notes.status_code == 200
    assert any(row["title"] == "November payroll is unpaid" for row in notes.json())
    created = client.post(
        "/employees",
        json={
            "name": "Notice Hire",
            "position": "QA Engineer",
            "per_day_fee": 900,
            "email": "notice.hire@gmail.com",
            "password": "demo1234",
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    newest = next(row for row in client.get("/notifications", headers=admin).json() if "Notice Hire" in row["message"])
    assert newest["title"] == "New employee added"
    assert newest["read"] is False
    marked = client.patch(f"/notifications/{newest['id']}/read", headers=admin)
    assert marked.status_code == 200
    assert marked.json()["read"] is True
    saved = client.patch("/settings", json={"company_name": "FSudoLab HR"}, headers=admin)
    assert saved.status_code == 200, saved.text
    assert saved.json()["company_name"] == "FSudoLab HR"
    assert saved.json()["ot_hourly_rate"] == client.get("/settings", headers=admin).json()["ot_hourly_rate"]


def test_payroll_detail_and_reports():
    employee = login("employee@fsudopay.demo")
    assert client.get("/payroll/e-1?month=2026-11", headers=employee).status_code == 403
    assert client.get("/reports", headers=employee).status_code == 404
    admin = login("admin@fsudopay.demo")
    detail = client.get("/payroll/e-1?month=2026-11", headers=admin)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["name"] == "Miguel Santos"
    assert body["days_worked"] == len(body["regular_dates"]) + len(body["ot_dates"]) + len(body["holiday_dates"])
    assert len(body["days"]) == body["days_worked"]
    for day in body["days"]:
        assert day["work_date"]
        assert day["time_in"]
        assert day["time_out"]
        assert "earnings" in day
    assert client.get("/payroll/missing?month=2026-11", headers=admin).status_code == 404
    assert client.get("/reports", headers=admin).status_code == 404


def test_legacy_leaves_route_gone():
    admin = login("admin@fsudopay.demo")
    assert client.get("/leaves", headers=admin).status_code == 404


def test_employee_time_in_and_out(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    monkeypatch.setattr(
        clock,
        "now_manila",
        lambda now=None: datetime.now(clock.MANILA).replace(hour=12, minute=0, second=0, microsecond=0),
    )
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Time Punch",
            "position": "QA Engineer",
            "department": "IT Department",
            "per_day_fee": 900,
            "email": "time.punch@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    assert created.json()["clock_status"] == "out"
    headers = login_onboarded("time.punch@gmail.com")
    assert client.post("/me/break", headers=headers).status_code == 409
    assert client.post("/me/time-out", headers=headers).status_code == 409
    hr_in = client.post("/me/time-in", headers=admin)
    assert hr_in.status_code == 200, hr_in.text
    assert hr_in.json()["time_in"]
    clocked = client.post("/me/time-in", headers=headers)
    assert clocked.status_code == 200, clocked.text
    assert clocked.json()["clock_status"] == "in"
    assert clocked.json()["time_in"]
    assert clocked.json()["time_out"] is None
    assert clocked.json()["earnings"] is None
    again = client.post("/me/time-in", headers=headers)
    assert again.json()["time_in"] == clocked.json()["time_in"]
    assert client.post("/me/break", headers=headers).status_code == 200
    assert client.post("/me/break", headers=headers).status_code == 409
    paused = client.get("/me/time", headers=headers).json()
    assert paused["on_break"] is True
    assert paused["breaks"][0]["end"] is None
    assert client.post("/me/back", headers=headers).status_code == 200
    assert client.post("/me/back", headers=headers).status_code == 409
    resumed = client.get("/me/time", headers=headers).json()
    assert resumed["on_break"] is False
    assert resumed["breaks"][0]["end"]
    listed = client.get("/employees", headers=admin).json()
    row = next(item for item in listed if item["id"] == employee_id)
    assert row["clock_status"] == "in"
    assert row["time_in"] == clocked.json()["time_in"]
    assert len(row["breaks"]) == 1
    assert row["breaks"][0]["end"]
    finished = client.post("/me/time-out", headers=headers)
    assert finished.status_code == 200, finished.text
    assert finished.json()["clock_status"] == "out"
    assert finished.json()["time_out"]
    assert finished.json()["earnings"] is not None
    assert finished.json()["earnings"] < created.json()["per_day_fee"]
    listed = client.get("/employees", headers=admin).json()
    row = next(item for item in listed if item["id"] == employee_id)
    assert row["clock_status"] == "out"
    assert row["time_out"] == finished.json()["time_out"]
    history = client.get(f"/me/time/history?year={date.today().year}", headers=headers)
    assert history.status_code == 200, history.text
    assert history.json()[0]["work_date"] == date.today().isoformat()
    assert history.json()[0]["time_out"] == finished.json()["time_out"]
    assert history.json()[0]["earnings"] == finished.json()["earnings"]
    hr_history = client.get(f"/me/time/history?year={date.today().year}", headers=admin)
    assert hr_history.status_code == 200, hr_history.text
    assert hr_history.json()[0]["work_date"] == date.today().isoformat()
    team = client.get(f"/attendance?date={date.today().isoformat()}", headers=admin)
    assert team.status_code == 200, team.text
    timed = next(item for item in team.json() if item["employee_id"] == employee_id)
    assert timed["time_in"] == clocked.json()["time_in"]
    assert client.get(f"/attendance?date={date.today().isoformat()}", headers=headers).status_code == 403
    assert client.get("/me/time/history?year=1999", headers=headers).status_code == 422


def test_time_in_blocked_while_on_leave(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Leave Punch",
            "position": "QA Engineer",
            "per_day_fee": 900,
            "email": "leave.punch@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    headers = login_onboarded("leave.punch@gmail.com")
    today = date.today().isoformat()
    filed = client.post(
        "/me/requests",
        json={"type": "leave", "start_date": today, "end_date": today, "reason": "Clinic"},
        headers=headers,
    )
    assert filed.status_code == 201, filed.text
    assert client.patch(f"/requests/{filed.json()['id']}", json={"status": "approved"}, headers=admin).status_code == 200
    blocked = client.post("/me/time-in", headers=headers)
    assert blocked.status_code == 409, blocked.text
    assert "on leave" in blocked.json()["detail"].lower()
    today_punch = client.get("/me/time", headers=headers)
    assert today_punch.status_code == 200, today_punch.text
    assert today_punch.json()["on_leave"] is True
    assert today_punch.json()["time_in"] is None


def test_time_in_blocked_before_open(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: True)
    headers = login("employee@fsudopay.demo")
    blocked = client.post("/me/time-in", headers=headers)
    assert blocked.status_code == 422, blocked.text
    assert "7:50" in blocked.json()["detail"]


def test_time_in_blocked_after_ten(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: True)
    headers = login("employee@fsudopay.demo")
    blocked = client.post("/me/time-in", headers=headers)
    assert blocked.status_code == 422, blocked.text
    assert "10:00" in blocked.json()["detail"]


def _freeze_manila(monkeypatch, hour: int, minute: int) -> None:
    monkeypatch.setattr(
        clock,
        "now_manila",
        lambda now=None, hour=hour, minute=minute: datetime.now(clock.MANILA).replace(
            hour=hour, minute=minute, second=0, microsecond=0
        ),
    )


def test_auto_timeout_at_five_for_employee_and_hr(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    _freeze_manila(monkeypatch, 12, 0)
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    today = date.today().isoformat()
    store._state.get("punches", {}).get("e-1", {}).pop(today, None)
    assert client.post("/me/time-in", headers=employee).status_code == 200
    assert client.post("/me/time-in", headers=admin).status_code == 200
    _freeze_manila(monkeypatch, 17, 5)
    for headers in (employee, admin):
        punch = client.get("/me/time", headers=headers)
        assert punch.status_code == 200, punch.text
        assert punch.json()["time_out"]
        assert "T17:00:00" in punch.json()["time_out"]
        later = client.post("/me/time-out", headers=headers)
        assert later.status_code == 200, later.text
        assert later.json()["time_out"] == punch.json()["time_out"]


def test_approved_overtime_delays_auto_timeout(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    today = date.today().isoformat()
    store._state.get("punches", {}).get("e-1", {}).pop(today, None)
    filed = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": today,
            "end_date": today,
            "reason": "Release",
            "schedule": [{"work_date": today, "time_from": "17:00", "time_to": "22:00"}],
        },
        headers=employee,
    )
    assert filed.status_code == 201, filed.text
    request_id = filed.json()["id"]
    notifications_before = list(store._state.get("notifications", []))
    try:
        _freeze_manila(monkeypatch, 12, 0)
        assert client.post("/me/time-in", headers=employee).status_code == 200
        _freeze_manila(monkeypatch, 17, 5)
        pending = client.get("/me/time", headers=employee)
        assert pending.status_code == 200, pending.text
        assert "T17:00:00" in pending.json()["time_out"]

        store._state.get("punches", {}).get("e-1", {}).pop(today, None)
        approved = client.patch(f"/requests/{request_id}", json={"status": "approved"}, headers=admin)
        assert approved.status_code == 200, approved.text
        _freeze_manila(monkeypatch, 12, 0)
        assert client.post("/me/time-in", headers=employee).status_code == 200
        _freeze_manila(monkeypatch, 17, 5)
        staying = client.get("/me/time", headers=employee)
        assert staying.status_code == 200, staying.text
        assert staying.json()["time_out"] is None
        _freeze_manila(monkeypatch, 22, 5)
        closed = client.get("/me/time", headers=employee)
        assert closed.status_code == 200, closed.text
        assert "T22:00:00" in closed.json()["time_out"]

        saved = next(row for row in store._state["employee_requests"] if row["id"] == request_id)
        saved["schedule"][0]["time_to"] = "20:00"
        store._state.get("punches", {}).get("e-1", {}).pop(today, None)
        _freeze_manila(monkeypatch, 12, 0)
        assert client.post("/me/time-in", headers=employee).status_code == 200
        _freeze_manila(monkeypatch, 17, 5)
        until_eight = client.get("/me/time", headers=employee)
        assert until_eight.json()["time_out"] is None
        _freeze_manila(monkeypatch, 20, 5)
        eight = client.get("/me/time", headers=employee)
        assert "T20:00:00" in eight.json()["time_out"]
    finally:
        store._state.get("punches", {}).get("e-1", {}).pop(today, None)
        store._state["employee_requests"] = [
            row for row in store._state.get("employee_requests", []) if row.get("id") != request_id
        ]
        store._state["notifications"] = notifications_before


def test_profile_photo_and_password():
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Photo User",
            "position": "Designer",
            "department": "IT Department",
            "per_day_fee": 800,
            "email": "photo.user@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    headers = login("photo.user@gmail.com")
    rejected = client.patch("/auth/photo", json={"photo": "not-an-image"}, headers=headers)
    assert rejected.status_code == 422
    saved = client.patch("/auth/photo", json={"photo": "data:image/jpeg;base64,aaa"}, headers=headers)
    assert saved.status_code == 200, saved.text
    assert saved.json()["photo"] == "data:image/jpeg;base64,aaa"
    me = client.get("/auth/me", headers=headers)
    assert me.json()["photo"] == "data:image/jpeg;base64,aaa"
    listed = client.get("/employees", headers=admin).json()
    row = next(item for item in listed if item["id"] == employee_id)
    assert row["photo"] == "data:image/jpeg;base64,aaa"
    wrong = client.post(
        "/auth/password",
        json={"current_password": "wrong", "new_password": "Newpass1!"},
        headers=headers,
    )
    assert wrong.status_code == 401
    changed = client.post(
        "/auth/password",
        json={"current_password": "demo1234", "new_password": "Newpass1!"},
        headers=headers,
    )
    assert changed.status_code == 200, changed.text
    fresh_token = changed.json()["token"]
    assert fresh_token
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {fresh_token}"}).status_code == 200
    assert client.post("/auth/login", json={"email": "photo.user@gmail.com", "password": "demo1234"}).status_code == 401
    assert client.post("/auth/login", json={"email": "photo.user@gmail.com", "password": "Newpass1!"}).status_code == 200


def test_new_password_must_be_strong():
    headers = login("employee@fsudopay.demo")
    weak = client.post(
        "/auth/password",
        json={"current_password": "demo1234", "new_password": "Paul"},
        headers=headers,
    )
    assert weak.status_code == 422


def test_password_reset_with_otp():
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Otp User",
            "position": "QA Engineer",
            "per_day_fee": 800,
            "email": "otp.user@gmail.com",
            "password": "demo1234",
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    headers = login("otp.user@gmail.com")
    with patch("app.store.secrets.randbelow", return_value=123456):
        sent = client.post("/auth/password/otp", headers=headers)
    assert sent.status_code == 200, sent.text
    assert sent.json()["sent"] is True
    bad = client.post("/auth/password/otp/verify", json={"code": "000000"}, headers=headers)
    assert bad.status_code == 400
    ok = client.post("/auth/password/otp/verify", json={"code": "123456"}, headers=headers)
    assert ok.status_code == 200, ok.text
    reset = client.post(
        "/auth/password/otp/reset",
        json={"code": "123456", "new_password": "Freshpass1!"},
        headers=headers,
    )
    assert reset.status_code == 200, reset.text
    fresh_token = reset.json()["token"]
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {fresh_token}"}).status_code == 200
    assert client.post("/auth/login", json={"email": "otp.user@gmail.com", "password": "demo1234"}).status_code == 401
    fresh = client.post("/auth/login", json={"email": "otp.user@gmail.com", "password": "Freshpass1!"})
    assert fresh.status_code == 200
    assert fresh.json()["user"]["must_change_password"] is False
    assert fresh.json()["user"]["must_complete_profile"] is True


def test_new_employee_must_finish_setup():
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Setup User",
            "position": "QA Engineer",
            "per_day_fee": 800,
            "email": "setup.user@gmail.com",
            "password": "demo1234",
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    signed = client.post("/auth/login", json={"email": "setup.user@gmail.com", "password": "demo1234"})
    assert signed.status_code == 200
    user = signed.json()["user"]
    assert user["must_change_password"] is True
    assert user["must_complete_profile"] is True
    headers = {"Authorization": f"Bearer {signed.json()['token']}"}
    blocked = client.patch(
        "/auth/profile",
        json={"name": "Setup User", "email": "setup.user@gmail.com", "location": ""},
        headers=headers,
    )
    assert blocked.status_code == 422
    client.post("/auth/password", json={"current_password": "demo1234", "new_password": "Newpass1!"}, headers=headers)
    filled = client.patch(
        "/auth/profile",
        json={
            "name": "Setup User",
            "email": "setup.user@gmail.com",
            "location": "Quezon City",
            "phone": "09171234567",
        },
        headers=headers,
    )
    assert filled.status_code == 200, filled.text
    assert filled.json()["must_change_password"] is False
    assert filled.json()["must_complete_profile"] is False
    assert filled.json()["phone"] == "09171234567"
    demo = client.post("/auth/login", json={"email": "employee@fsudopay.demo", "password": "demo1234"})
    assert demo.json()["user"]["must_change_password"] is False
    assert demo.json()["user"]["must_complete_profile"] is False


def test_new_human_resources_must_finish_setup():
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "New Admin",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "new.admin.setup@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    assert created.json()["role"] == "admin"
    signed = client.post("/auth/login", json={"email": "new.admin.setup@gmail.com", "password": "demo1234"})
    assert signed.status_code == 200, signed.text
    user = signed.json()["user"]
    assert user["role"] == "admin"
    assert user["must_change_password"] is True
    assert user["must_complete_profile"] is True
    headers = {"Authorization": f"Bearer {signed.json()['token']}"}
    blocked = client.patch(
        "/auth/profile",
        json={"name": "New Admin", "email": "new.admin.setup@gmail.com", "location": "Quezon City"},
        headers=headers,
    )
    assert blocked.status_code == 422, blocked.text
    changed = client.post(
        "/auth/password",
        json={"current_password": "demo1234", "new_password": "Newpass1!"},
        headers=headers,
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["user"]["must_change_password"] is False
    assert changed.json()["user"]["must_complete_profile"] is True
    filled = client.patch(
        "/auth/profile",
        json={
            "name": "New Admin",
            "email": "new.admin.setup@gmail.com",
            "location": "Quezon City",
            "phone": "09181234567",
        },
        headers={"Authorization": f"Bearer {changed.json()['token']}"},
    )
    assert filled.status_code == 200, filled.text
    assert filled.json()["must_complete_profile"] is False
    assert filled.json()["location"] == "Quezon City"
    assert filled.json()["phone"] == "09181234567"


def test_employee_edits_name_email_and_address():
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Edit Me",
            "position": "Designer",
            "department": "IT Department",
            "per_day_fee": 800,
            "email": "edit.me@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    headers = login("edit.me@gmail.com")
    me = client.get("/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["joined_at"]
    admin_me = client.get("/auth/me", headers=admin)
    assert admin_me.json()["joined_at"]
    renamed = client.patch(
        "/auth/profile",
        json={"name": "Hanna Reyes", "email": "other@gmail.com", "location": "Somewhere"},
        headers=admin,
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Hanna Reyes"
    assert renamed.json()["email"] == "admin@fsudopay.demo"
    assert renamed.json()["location"] == "Somewhere"
    restored = client.patch(
        "/auth/profile",
        json={"name": "Hannah Reyes", "email": "admin@fsudopay.demo", "location": ""},
        headers=admin,
    )
    assert restored.status_code == 200, restored.text
    kept = client.patch(
        "/auth/profile",
        json={"name": "Edited Name", "email": "edit.me@gmail.com", "location": "Quezon City", "phone": "09170000000"},
        headers=headers,
    )
    assert kept.status_code == 200, kept.text
    assert kept.json()["name"] == "Edited Name"
    assert kept.json()["email"] == "edit.me@gmail.com"
    assert kept.json()["location"] == "Quezon City"
    assert kept.json()["position"] == "Designer"
    listed = client.get("/employees", headers=admin).json()
    row = next(item for item in listed if item["id"] == employee_id)
    assert row["name"] == "Edited Name"
    assert row["location"] == "Quezon City"
    other = client.patch(
        "/auth/profile",
        json={"name": "Edited Name", "email": "not-gmail@yahoo.com", "location": "Quezon City", "phone": "09170000000"},
        headers=headers,
    )
    assert other.status_code == 422
    used = client.post(
        "/employees",
        json={
            "name": "Already Used",
            "position": "Designer",
            "department": "IT Department",
            "per_day_fee": 800,
            "email": "already.used@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert used.status_code == 201, used.text
    taken = client.patch(
        "/auth/profile",
        json={"name": "Edited Name", "email": "already.used@gmail.com", "location": "Quezon City", "phone": "09170000000"},
        headers=headers,
    )
    assert taken.status_code == 409
    changed = client.patch(
        "/auth/profile",
        json={"name": "Edited Name", "email": "edited.me@gmail.com", "location": "Quezon City", "phone": "09170000000"},
        headers=headers,
    )
    assert changed.status_code == 200, changed.text
    assert client.post("/auth/login", json={"email": "edit.me@gmail.com", "password": "demo1234"}).status_code == 401
    assert client.post("/auth/login", json={"email": "edited.me@gmail.com", "password": "demo1234"}).status_code == 200


def test_job_change_email_lists_from_and_to():
    from app.services.mail import job_change_html

    html = job_change_html(
        name="Andrea Cruz",
        company_name="FSudoLab",
        old_position="Backend Developer",
        old_fee="₱800.00",
        new_position="Frontend Developer",
        new_fee="₱1,200.00",
    )
    assert "Andrea Cruz" in html
    assert "Old employment" in html
    assert "Current employment" in html
    assert "Backend Developer" in html
    assert "Frontend Developer" in html
    assert "₱800.00" in html
    assert "₱1,200.00" in html
    assert "→" not in html


def test_updating_job_emails_the_employee():
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    with patch("app.routers.employees.mail.send_job_change", return_value=True) as send:
        changed = client.patch(
            "/employees/e-1",
            json={"position": "Backend Developer", "per_day_fee": 800},
            headers=admin,
        )
    assert changed.status_code == 200, changed.text
    send.assert_called_once()
    sent = send.call_args.kwargs
    assert sent["email"] == "employee@fsudopay.demo"
    assert sent["old_position"] == "Frontend Developer"
    assert sent["new_position"] == "Backend Developer"
    assert sent["old_fee"] == "₱1,200.00"
    assert sent["new_fee"] == "₱800.00"
    notes = client.get("/notifications", headers=admin).json()
    assert any(row["title"] == "Employee updated" and "Backend Developer" in row["message"] for row in notes)
    client.patch("/employees/e-1", json={"position": "Frontend Developer", "per_day_fee": 1200}, headers=admin)
    with patch("app.routers.employees.mail.send_job_change", return_value=True) as send_week:
        week = client.patch("/employees/e-1", json={"work_days": [0, 1, 2, 3, 4]}, headers=admin)
    assert week.status_code == 200, week.text
    send_week.assert_not_called()


def test_updating_daily_rate_notifies_hr():
    admin = login("admin@fsudopay.demo")
    changed = client.patch("/employees/e-1", json={"per_day_fee": 1250}, headers=admin)
    assert changed.status_code == 200, changed.text
    assert changed.json()["per_day_fee"] == 1250
    notes = client.get("/notifications", headers=admin).json()
    assert any(row["title"] == "Employee updated" and "1,250.00" in row["message"] for row in notes)
    client.patch("/employees/e-1", json={"per_day_fee": 1200}, headers=admin)


def test_past_payroll_keeps_the_old_daily_rate():
    emp = store.get_employee("e-1")
    monday = date(2026, 1, 5)
    punch = {
        "time_in": "2026-01-05T08:00:00+08:00",
        "time_out": "2026-01-05T17:00:00+08:00",
        "breaks": [],
        "per_day_fee": 1200,
    }
    cheaper = {**emp, "per_day_fee": 800}
    row = payroll.compute_month(
        cheaper,
        "2026-01",
        {
            "days": {emp["id"]: [monday]},
            "holidays": set(),
            "hourly": 200.0,
            "holiday_rate": 2.0,
            "paid": {},
            "punches": {emp["id"]: {monday: punch}},
        },
    )
    assert row["regular_pay"] == 1200
    assert row["per_day_fee"] == 800


def test_hr_can_override_month_total():
    admin = login("admin@fsudopay.demo")
    month = payroll.default_month()
    worked, added = _work_a_day("e-1")
    before = client.get(f"/payroll/e-1?month={month}", headers=admin)
    assert before.status_code == 200, before.text
    original = before.json()["total_salary"]
    changed = client.patch(f"/payroll/e-1/{month}/total", json={"total_salary": 12345.67}, headers=admin)
    assert changed.status_code == 200, changed.text
    assert changed.json()["total_salary"] == 12345.67
    after = client.get(f"/payroll/e-1?month={month}", headers=admin)
    assert after.status_code == 200, after.text
    assert after.json()["total_salary"] == 12345.67
    notes = client.get("/notifications", headers=admin)
    assert notes.status_code == 200, notes.text
    assert any(
        row["title"] == "Salary updated" and ("12,345.67" in row["message"] or "12345.67" in row["message"])
        for row in notes.json()
    )
    if original > 0:
        restore = client.patch(f"/payroll/e-1/{month}/total", json={"total_salary": original}, headers=admin)
        assert restore.status_code == 200, restore.text
    else:
        with store._lock:
            store._state.get("salary_overrides", {}).pop(("e-1", month), None)
            store._save()
    if added:
        _clear_punch("e-1", worked)


def test_validation():
    admin = login("admin@fsudopay.demo")
    assert client.get("/payroll?month=2026-13", headers=admin).status_code == 422
    assert client.patch("/employees/e-1", json={"work_days": []}, headers=admin).status_code == 422
    assert client.patch("/employees/e-1", json={"work_days": [9]}, headers=admin).status_code == 422
    assert client.patch("/employees/e-1", json={"per_day_fee": -5}, headers=admin).status_code == 422
    assert client.patch("/employees/nope", json={"per_day_fee": 900}, headers=admin).status_code == 404
    assert client.patch("/settings", json={"ot_hourly_rate": 0}, headers=admin).status_code == 422


def test_employee_request_is_saved_for_hr():
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    base = date.today() + timedelta(days=30)

    def on(days: int) -> str:
        return (base + timedelta(days=days)).isoformat()

    assert client.get("/requests", headers=employee).status_code == 403
    assert client.get("/me/requests", headers=admin).status_code == 403
    created = client.post(
        "/me/requests",
        json={
            "type": "leave",
            "start_date": on(0),
            "end_date": on(4),
            "reason": "Vacation",
        },
        headers=employee,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["name"] == "Miguel Santos"
    assert body["status"] == "pending"
    assert body["end_date"] == on(4)
    assert body["schedule"] == []
    mine = client.get("/me/requests", headers=employee)
    assert mine.status_code == 200, mine.text
    assert any(row["id"] == body["id"] for row in mine.json())
    listed = client.get("/requests", headers=admin)
    assert listed.status_code == 200, listed.text
    assert any(row["id"] == body["id"] and row["reason"] == "Vacation" for row in listed.json())
    assert client.patch(f"/requests/{body['id']}", json={"status": "rejected"}, headers=admin).status_code == 422
    rejected = client.patch(
        f"/requests/{body['id']}",
        json={"status": "rejected", "decision_note": "Team is short that week"},
        headers=admin,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["decision_note"] == "Team is short that week"
    assert rejected.json()["decided_at"]
    assert client.delete(f"/me/requests/{body['id']}", headers=employee).status_code == 409
    again = client.post(
        "/me/requests",
        json={"type": "overtime", "start_date": on(10), "end_date": on(9), "reason": "Release"},
        headers=employee,
    )
    assert again.status_code == 422
    overtime = client.post(
        "/me/requests",
        json={"type": "overtime", "start_date": on(10), "end_date": on(10), "reason": "Release"},
        headers=employee,
    )
    assert overtime.status_code == 422
    overtime = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": on(20),
            "end_date": on(22),
            "reason": "Release",
            "schedule": [
                {"work_date": on(20), "time_from": "17:00", "time_to": "20:00"},
                {"work_date": on(21), "time_from": "17:30", "time_to": "19:30"},
                {"work_date": on(22), "time_from": "18:00", "time_to": "21:00"},
            ],
        },
        headers=employee,
    )
    assert overtime.status_code == 201, overtime.text
    assert len(overtime.json()["schedule"]) == 3
    assert overtime.json()["schedule"][0]["time_from"] == "17:00"
    assert client.delete(f"/me/requests/{overtime.json()['id']}", headers=employee).status_code == 204
    remaining = client.get("/requests", headers=admin).json()
    assert all(row["id"] != overtime.json()["id"] for row in remaining)


def test_employee_cannot_file_a_request_on_a_day_that_already_has_one():
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    start = date.today() + timedelta(days=40)
    while start.weekday() != 0:
        start += timedelta(days=1)
    inside = (start + timedelta(days=2)).isoformat()
    after = (start + timedelta(days=7)).isoformat()
    leave = client.post(
        "/me/requests",
        json={
            "type": "leave",
            "start_date": start.isoformat(),
            "end_date": (start + timedelta(days=6)).isoformat(),
            "reason": "Family trip",
        },
        headers=employee,
    )
    assert leave.status_code == 201, leave.text
    clash = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": inside,
            "end_date": inside,
            "reason": "Release",
            "schedule": [{"work_date": inside, "time_from": "17:00", "time_to": "19:00"}],
        },
        headers=employee,
    )
    assert clash.status_code == 409, clash.text
    assert inside in clash.json()["detail"]
    hr_clash = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": inside, "time_from": "17:00", "time_to": "19:00", "reason": "Cover"},
        headers=admin,
    )
    assert hr_clash.status_code == 409, hr_clash.text
    free = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": after,
            "end_date": after,
            "reason": "Release",
            "schedule": [{"work_date": after, "time_from": "17:00", "time_to": "19:00"}],
        },
        headers=employee,
    )
    assert free.status_code == 201, free.text
    assert client.delete(f"/me/requests/{free.json()['id']}", headers=employee).status_code == 204
    rejected = client.patch(
        f"/requests/{leave.json()['id']}",
        json={"status": "rejected", "decision_note": "Need you that week"},
        headers=admin,
    )
    assert rejected.status_code == 200, rejected.text
    again = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": start.isoformat(),
            "end_date": start.isoformat(),
            "reason": "Release",
            "schedule": [{"work_date": start.isoformat(), "time_from": "17:00", "time_to": "19:00"}],
        },
        headers=employee,
    )
    assert again.status_code == 201, again.text
    assert client.delete(f"/me/requests/{again.json()['id']}", headers=employee).status_code == 204


def test_half_day_request_keeps_morning_or_afternoon():
    employee = login("employee@fsudopay.demo")
    missing = client.post(
        "/me/requests",
        json={"type": "half-day", "start_date": "2027-05-04", "end_date": "2027-05-05", "reason": "Clinic"},
        headers=employee,
    )
    assert missing.status_code == 422
    created = client.post(
        "/me/requests",
        json={
            "type": "half-day",
            "start_date": "2027-05-04",
            "end_date": "2027-05-05",
            "reason": "Clinic",
            "schedule": [
                {"work_date": "2027-05-04", "period": "morning"},
                {"work_date": "2027-05-05", "period": "afternoon"},
            ],
        },
        headers=employee,
    )
    assert created.status_code == 201, created.text
    assert [row["period"] for row in created.json()["schedule"]] == ["morning", "afternoon"]
    assert client.delete(f"/me/requests/{created.json()['id']}", headers=employee).status_code == 204


def test_approved_leave_sets_on_leave_status_for_those_days():
    admin = login("admin@fsudopay.demo")
    hired = client.post(
        "/employees",
        json={
            "name": "Leave Status",
            "position": "QA Engineer",
            "per_day_fee": 900,
            "email": "leave.status@gmail.com",
            "password": "demo1234",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert hired.status_code == 201, hired.text
    employee_id = hired.json()["id"]
    employee = login_onboarded("leave.status@gmail.com")
    today = date.today().isoformat()
    created = client.post(
        "/me/requests",
        json={"type": "leave", "start_date": today, "end_date": today, "reason": "Clinic"},
        headers=employee,
    )
    assert created.status_code == 201, created.text
    active = client.get("/employees", headers=admin).json()
    person = next(row for row in active if row["id"] == employee_id)
    assert person["status"] == "active"
    on_leave = client.get("/employees?status=on_leave", headers=admin).json()
    assert all(row["id"] != employee_id for row in on_leave)
    approved = client.patch(f"/requests/{created.json()['id']}", json={"status": "approved"}, headers=admin)
    assert approved.status_code == 200, approved.text
    active = client.get("/employees", headers=admin).json()
    assert all(row["id"] != employee_id for row in active)
    on_leave = client.get("/employees?status=on_leave", headers=admin).json()
    person = next(row for row in on_leave if row["id"] == employee_id)
    assert person["status"] == "on_leave"


def test_hr_overtime_reaches_the_employee():
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    assert client.get("/overtime-requests", headers=employee).status_code == 403
    assert client.get("/me/overtime-requests", headers=admin).status_code == 403
    assert client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": "2026-12-20", "day_length": "whole", "reason": "Release"},
        headers=employee,
    ).status_code == 403
    day = date.fromordinal(date.today().toordinal() + 1).isoformat()
    created = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1", "e-2"], "work_date": day, "time_from": "18:00", "time_to": "21:00", "reason": "Need you on site"},
        headers=admin,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert {row["employee_id"] for row in body["created"]} == {"e-1", "e-2"}
    assert body["created"][0]["time_from"] == "18:00"
    assert body["created"][0]["time_to"] == "21:00"
    mine = client.get("/me/overtime-requests", headers=employee)
    assert mine.status_code == 200, mine.text
    assert [row for row in mine.json() if row["reason"] == "Need you on site" and row["employee_id"] == "e-1"]
    listed = client.get("/overtime-requests", headers=admin)
    assert any(row["name"] == "Miguel Santos" and row["work_date"] == day for row in listed.json())
    again = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": day, "time_from": "18:00", "time_to": "20:00", "reason": "Again"},
        headers=admin,
    )
    assert again.status_code == 409
    partial = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1", "e-3"], "work_date": day, "time_from": "18:00", "time_to": "20:00", "reason": "Cover"},
        headers=admin,
    )
    assert partial.status_code == 201, partial.text
    assert [row["employee_id"] for row in partial.json()["created"]] == ["e-3"]
    assert partial.json()["skipped"] == ["e-1"]
    assert client.post(
        "/overtime-requests",
        json={"employee_ids": ["missing"], "work_date": day, "time_from": "18:00", "time_to": "20:00", "reason": "Nobody"},
        headers=admin,
    ).status_code == 404
    assert client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": "2020-01-01", "time_from": "18:00", "time_to": "20:00", "reason": "Old"},
        headers=admin,
    ).status_code == 422
    mine_id = next(row["id"] for row in mine.json() if row["reason"] == "Need you on site")
    assert client.patch(f"/me/overtime-requests/{mine_id}", json={"status": "rejected"}, headers=employee).status_code == 422
    assert client.patch(f"/me/overtime-requests/{mine_id}", json={"status": "accepted"}, headers=admin).status_code == 403
    accepted = client.patch(f"/me/overtime-requests/{mine_id}", json={"status": "accepted"}, headers=employee)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "accepted"
    assert accepted.json()["decided_at"]
    assert client.patch(f"/me/overtime-requests/{mine_id}", json={"status": "rejected", "decision_note": "Changed my mind"}, headers=employee).status_code == 409
    later = date.fromordinal(date.today().toordinal() + 2).isoformat()
    second = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": later, "time_from": "18:00", "time_to": "20:00", "reason": "Cover the release"},
        headers=admin,
    )
    assert second.status_code == 201, second.text
    second_id = second.json()["created"][0]["id"]
    rejected = client.patch(
        f"/me/overtime-requests/{second_id}",
        json={"status": "rejected", "decision_note": "I am on leave"},
        headers=employee,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["decision_note"] == "I am on leave"
    assert rejected.json()["decided_at"]
    listed_again = client.get("/overtime-requests", headers=admin).json()
    assert any(row["id"] == mine_id and row["status"] == "accepted" for row in listed_again)
    assert any(row["id"] == second_id and row["status"] == "rejected" for row in listed_again)


def test_forgot_password_is_generic_whether_or_not_the_email_exists():
    missing = client.post("/auth/forgot-password", json={"email": "nobody-random@gmail.com"})
    existing = client.post("/auth/forgot-password", json={"email": "employee@fsudopay.demo"})
    assert missing.status_code == 200, missing.text
    assert existing.status_code == 200, existing.text
    assert missing.json()["message"] == existing.json()["message"]
    assert "account exists" in missing.json()["message"].lower()


def test_new_employee_forgot_password_still_must_complete_profile():
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Forgot First",
            "position": "QA Engineer",
            "per_day_fee": 800,
            "email": "forgot.first@gmail.com",
            "password": "temp-pass",
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    issued: dict[str, str] = {}
    original = store.issue_password_otp

    def capture(user_id: str) -> str:
        issued["code"] = original(user_id)
        return issued["code"]

    with patch("app.store.issue_password_otp", side_effect=capture), patch(
        "app.services.mail.send_otp", return_value=True
    ):
        assert client.post("/auth/forgot-password", json={"email": "forgot.first@gmail.com"}).status_code == 200
    code = issued["code"]
    assert client.post("/auth/forgot-password/verify", json={"email": "forgot.first@gmail.com", "code": code}).status_code == 200
    reset = client.post(
        "/auth/forgot-password/reset",
        json={"email": "forgot.first@gmail.com", "code": code, "new_password": "AfterForgot1!"},
    )
    assert reset.status_code == 204, reset.text
    signed = client.post("/auth/login", json={"email": "forgot.first@gmail.com", "password": "AfterForgot1!"})
    assert signed.status_code == 200, signed.text
    assert signed.json()["user"]["must_change_password"] is False
    assert signed.json()["user"]["must_complete_profile"] is True


def test_forgot_password_json_reset_replaces_the_old_password():
    from unittest.mock import patch

    email = "employee@fsudopay.demo"
    issued: dict[str, str] = {}
    original = store.issue_password_otp

    def capture(user_id: str) -> str:
        issued["code"] = original(user_id)
        return issued["code"]

    with patch("app.store.issue_password_otp", side_effect=capture), patch(
        "app.services.mail.send_otp", return_value=True
    ):
        sent = client.post("/auth/forgot-password", json={"email": email})
    assert sent.status_code == 200, sent.text
    code = issued["code"]
    verify = client.post("/auth/forgot-password/verify", json={"email": email, "code": code})
    assert verify.status_code == 200, verify.text
    reset = client.post(
        "/auth/forgot-password/reset",
        json={"email": email, "code": code, "new_password": "Newpass1!"},
    )
    assert reset.status_code == 204, reset.text
    assert client.post("/auth/login", json={"email": email, "password": "demo1234"}).status_code == 401
    assert client.post("/auth/login", json={"email": email, "password": "Newpass1!"}).status_code == 200
    store.set_password(store.find_user_by_email(email), "demo1234")


def test_audit_log_records_changes_and_cannot_be_edited():
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    assert client.get("/audit", headers=employee).status_code == 403
    before = client.get("/audit", headers=admin)
    assert before.status_code == 200, before.text
    client.post("/me/time-in", headers=employee)
    notes = client.get("/notifications", headers=admin).json()
    if notes:
        client.patch(f"/notifications/{notes[0]['id']}/read", headers=admin)
    assert [row["id"] for row in client.get("/audit", headers=admin).json()] == [row["id"] for row in before.json()]

    created = client.post(
        "/employees",
        json={
            "name": "Audit Subject",
            "position": "QA Engineer",
            "per_day_fee": 900,
            "email": "audit.subject@gmail.com",
            "password": "SecretPass1",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    listed = client.get("/audit", headers=admin)
    assert listed.status_code == 200, listed.text
    assert "SecretPass1" not in listed.text
    assert "password" not in listed.text.lower()
    added = next(row for row in listed.json() if row["action"] == "employee.added" and row["subject_name"] == "Audit Subject")
    assert added["actor_name"] == "Hannah Reyes"
    assert added["actor_role"] == "admin"
    assert added["after"]["email"] == "audit.subject@gmail.com"
    assert added["after"]["position"] == "QA Engineer"
    assert added["before"] is None

    edited = client.patch(f"/employees/{employee_id}", json={"per_day_fee": 1100}, headers=admin)
    assert edited.status_code == 200, edited.text
    fee = _audit_for("Audit Subject", "employee.updated")
    assert fee["before"]["per_day_fee"] == 900
    assert fee["after"]["per_day_fee"] == 1100

    hired = login_onboarded("audit.subject@gmail.com", "SecretPass1")
    filed = client.post(
        "/me/requests",
        json={"type": "leave", "start_date": "2027-03-01", "end_date": "2027-03-02", "reason": "Trip"},
        headers=hired,
    )
    assert filed.status_code == 201, filed.text
    assert client.delete(f"/me/requests/{filed.json()['id']}", headers=hired).status_code == 204
    cancelled = _audit_for("Audit Subject", "request.cancelled")
    assert cancelled["actor_role"] == "employee"
    assert cancelled["before"]["type"] == "leave"
    assert cancelled["after"]["status"] == "cancelled"
    second = client.post(
        "/me/requests",
        json={
            "type": "half-day",
            "start_date": "2027-04-01",
            "end_date": "2027-04-01",
            "reason": "Errand",
            "schedule": [{"work_date": "2027-04-01", "period": "morning"}],
        },
        headers=hired,
    )
    assert second.status_code == 201, second.text
    approved = client.patch(f"/requests/{second.json()['id']}", json={"status": "approved"}, headers=admin)
    assert approved.status_code == 200, approved.text
    assert _audit_for("Audit Subject", "request.approved")["actor_role"] == "admin"

    day = "2027-06-15"
    sent = client.post(
        "/overtime-requests",
        json={"employee_ids": [employee_id], "work_date": day, "time_from": "18:00", "time_to": "21:00", "reason": "Launch"},
        headers=admin,
    )
    assert sent.status_code == 201, sent.text
    overtime_id = sent.json()["created"][0]["id"]
    rejected = client.patch(
        f"/me/overtime-requests/{overtime_id}",
        json={"status": "rejected", "decision_note": "Out of town"},
        headers=hired,
    )
    assert rejected.status_code == 200, rejected.text
    assert _audit_for("Audit Subject", "overtime.sent")["actor_role"] == "admin"
    assert _audit_for("Audit Subject", "overtime.rejected")["actor_role"] == "employee"

    role = client.patch(f"/employees/{employee_id}", json={"position": "Human Resources"}, headers=admin)
    assert role.status_code == 200, role.text
    changed = _audit_for("Audit Subject", "employee.role_changed")
    assert changed["before"]["role"] == "employee"
    assert changed["after"]["role"] == "admin"
    _work_a_day(employee_id)
    pay_current_month(admin, employee_id)
    paid = _audit_for("Audit Subject", "payroll.paid")
    assert paid["after"]["paid"] is True
    keeper = client.post(
        "/employees",
        json={
            "name": "HR Keeper",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "hr.keeper@gmail.com",
            "password": "SecretPass1",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert keeper.status_code == 201, keeper.text
    moved = client.patch(f"/employees/{employee_id}", json={"position": "QA Engineer"}, headers=admin)
    assert moved.status_code == 200, moved.text

    assert set_inactive(admin, employee_id).status_code == 204
    removed = _audit_for("Audit Subject", "employee.deleted")
    assert removed["before"]["name"] == "Audit Subject"
    assert removed["before"]["email"] == "audit.subject@gmail.com"
    assert removed["after"]["status"] == "inactive"

    today = date.today().isoformat()
    filtered = client.get(
        "/audit",
        params={"person": "Audit Subject", "actor_role": "admin", "action": "employee.deleted", "date": today},
        headers=admin,
    )
    assert filtered.status_code == 200, filtered.text
    assert [row["action"] for row in filtered.json()] == ["employee.deleted"]
    people = client.get("/audit", params={"person": "Audit Subject"}, headers=admin).json()
    assert people[0]["action"] == "employee.deleted"
    employee_rows = client.get(
        "/audit",
        params={"actor_role": "employee", "action": "request.cancelled", "person": "Audit Subject"},
        headers=admin,
    ).json()
    assert employee_rows and employee_rows[0]["actor_role"] == "employee"
    assert client.patch(f"/audit/{removed['id']}", json={"summary": "changed"}, headers=admin).status_code == 404
    assert client.delete(f"/audit/{removed['id']}", headers=admin).status_code == 404
    kept = _audit_for("Audit Subject", "employee.deleted")
    assert kept["summary"] == removed["summary"]
    assert kept["before"] == removed["before"]

    settings = client.get("/settings", headers=admin).json()
    updated = client.patch("/settings", json={"ot_hourly_rate": settings["ot_hourly_rate"] + 1}, headers=admin)
    assert updated.status_code == 200, updated.text
    change = next(row for row in client.get("/audit", headers=admin).json() if row["action"] == "settings.updated")
    assert change["before"]["ot_hourly_rate"] == settings["ot_hourly_rate"]
    assert change["after"]["ot_hourly_rate"] == settings["ot_hourly_rate"] + 1
    assert "password" not in str(change).lower()
    client.patch("/settings", json={"ot_hourly_rate": settings["ot_hourly_rate"]}, headers=admin)


def test_the_company_keeps_one_human_resources_admin():
    admin = login("admin@fsudopay.demo")
    kept = client.post(
        "/employees",
        json={
            "name": "Guard HR",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "guard.hr@gmail.com",
            "password": "SecretPass1",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert kept.status_code == 201, kept.text
    kept_id = kept.json()["id"]
    extra = client.post(
        "/employees",
        json={
            "name": "Second HR",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "second.hr@gmail.com",
            "password": "SecretPass1",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert extra.status_code == 201, extra.text
    roles = client.get("/job-roles", headers=admin).json()
    role = next(row for row in roles if row["title"].strip().casefold() == "human resources")
    renamed = client.patch(f"/job-roles/{role['id']}", json={"title": "People Team"}, headers=admin)
    assert renamed.status_code == 422, renamed.text
    assert "per day fee" in renamed.json()["detail"].lower()
    days = client.patch(f"/job-roles/{role['id']}", json={"work_days": [6]}, headers=admin)
    assert days.status_code == 422, days.text
    fee = client.patch(f"/job-roles/{role['id']}", json={"per_day_fee": role["per_day_fee"]}, headers=admin)
    assert fee.status_code == 200, fee.text
    assert fee.json()["title"] == role["title"]
    assert client.delete(f"/job-roles/{role['id']}", headers=admin).status_code == 409
    people = client.get("/employees", headers=admin).json()
    for person in people:
        if person["id"] == kept_id or person["position"].strip().casefold() != "human resources":
            continue
        moved = client.patch(f"/employees/{person['id']}", json={"position": "QA Engineer"}, headers=admin)
        assert moved.status_code == 200, moved.text
    blocked = client.patch(f"/employees/{kept_id}", json={"position": "QA Engineer"}, headers=admin)
    assert blocked.status_code == 409, blocked.text
    assert "at least one" in blocked.json()["detail"].lower()
    signed_headers = login_onboarded("guard.hr@gmail.com", "SecretPass1", "GuardHrPass1!")
    own = client.post(
        f"/employees/{kept_id}/inactive",
        json={"reason": "Resigned", "notes": ""},
        headers=signed_headers,
    )
    assert own.status_code == 409, own.text
    assert "own account" in own.json()["detail"].lower()
    pay_current_month(admin, kept_id)
    assert set_inactive(admin, kept_id).status_code == 204


def test_mark_paid_succeeds_when_the_paid_email_step_fails():
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    month = "2030-01"
    worked, _ = _work_a_day("e-2", month)
    try:
        with patch("app.routers.payroll.mail.send_paid", side_effect=RuntimeError("mail server down")):
            paid = client.patch(f"/payroll/e-2/{month}/paid", json={"paid": True}, headers=admin)
        assert paid.status_code == 200, paid.text
        assert client.get(f"/payroll/e-2?month={month}", headers=admin).json()["paid"] is True
        rows = client.get("/audit", params={"action": "payroll.paid"}, headers=admin).json()
        assert any(row["target_id"] == f"e-2:{month}" for row in rows)
    finally:
        _clear_payouts("e-2", month)
        _clear_punch("e-2", worked)


def test_salary_change_keeps_its_audit_record_past_1000_audit_rows():
    admin = login("admin@fsudopay.demo")
    fee = store.get_employee("e-2")["per_day_fee"]
    filler = [
        store.audit_row({"id": "u-filler", "name": "Filler", "role": "admin"}, action="settings.updated", summary="x")
        for _ in range(1100)
    ]
    with store._lock:
        added = store._append_audit(filler)
    try:
        changed = client.patch("/employees/e-2", json={"per_day_fee": fee + 77}, headers=admin)
        assert changed.status_code == 200, changed.text
        rows = client.get("/audit", params={"action": "employee.updated"}, headers=admin).json()
        row = next(item for item in rows if item["target_id"] == "e-2" and item["after"].get("per_day_fee") == fee + 77)
        assert int(row["id"][2:]) > int(added[-1]["id"][2:])
    finally:
        ids = {item["id"] for item in added}
        store._state["audit_log"] = [item for item in store._state["audit_log"] if item["id"] not in ids]
        client.patch("/employees/e-2", json={"per_day_fee": fee}, headers=admin)


def test_hr_can_answer_overtime_from_another_hr_but_not_send_it_to_themselves():
    admin = login("admin@fsudopay.demo")
    ids = {}
    for key, name in (("sender", "Sender OT HR"), ("receiver", "Receiver OT HR")):
        made = client.post(
            "/employees",
            json={
                "name": name,
                "position": "Human Resources",
                "per_day_fee": 800,
                "email": f"{key}.ot.hr@gmail.com",
                "password": "SecretPass1",
                "work_days": [0, 1, 2, 3, 4],
            },
            headers=admin,
        )
        assert made.status_code == 201, made.text
        ids[key] = made.json()["id"]
    sender = login_onboarded("sender.ot.hr@gmail.com", "SecretPass1")
    receiver = login_onboarded("receiver.ot.hr@gmail.com", "SecretPass1")
    day = (clock.today_manila() + timedelta(days=7)).isoformat()
    body = {"work_date": day, "time_from": "17:00", "time_to": "19:00", "reason": "Month-end close"}

    own = client.post("/overtime-requests", json={**body, "employee_ids": [ids["sender"]]}, headers=sender)
    assert own.status_code == 403, own.text
    assert "yourself" in own.json()["detail"]

    sent = client.post("/overtime-requests", json={**body, "employee_ids": [ids["receiver"]]}, headers=sender)
    assert sent.status_code == 201, sent.text
    request_id = sent.json()["created"][0]["id"]

    mine = client.get("/me/overtime-requests", headers=receiver)
    assert mine.status_code == 200, mine.text
    assert [row["id"] for row in mine.json()] == [request_id]

    accepted = client.patch(f"/me/overtime-requests/{request_id}", json={"status": "accepted"}, headers=receiver)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "accepted"

    # The sender cannot answer a request that was sent to someone else.
    other = client.patch(f"/me/overtime-requests/{request_id}", json={"status": "rejected", "decision_note": "No"}, headers=sender)
    assert other.status_code in {404, 409}, other.text


def test_hr_cannot_change_own_salary():
    admin = login("admin@fsudopay.demo")
    ids = {}
    for key, name in (("self", "Self Pay HR"), ("other", "Other Pay HR")):
        made = client.post(
            "/employees",
            json={
                "name": name,
                "position": "Human Resources",
                "per_day_fee": 800,
                "email": f"{key}.pay.hr@gmail.com",
                "password": "SecretPass1",
                "work_days": [0, 1, 2, 3, 4],
            },
            headers=admin,
        )
        assert made.status_code == 201, made.text
        ids[key] = made.json()["id"]
    hannah = login_onboarded("self.pay.hr@gmail.com", "SecretPass1")
    other_hr = login_onboarded("other.pay.hr@gmail.com", "SecretPass1")
    own_id = ids["self"]
    month = payroll.default_month()

    fee = client.patch(f"/employees/{own_id}", json={"per_day_fee": 1500}, headers=hannah)
    assert fee.status_code == 403, fee.text
    assert fee.json()["detail"] == store.OWN_SALARY_LOCKED
    week = client.patch(f"/employees/{own_id}", json={"work_days": [0, 1, 2, 3]}, headers=hannah)
    assert week.status_code == 403, week.text
    total = client.patch(f"/payroll/{own_id}/{month}/total", json={"total_salary": 99999}, headers=hannah)
    assert total.status_code == 403, total.text
    assert total.json()["detail"] == store.OWN_SALARY_LOCKED

    kept = store.get_employee(own_id)
    assert kept["per_day_fee"] == 800
    assert kept["work_days"] == [0, 1, 2, 3, 4]
    assert client.get(f"/payroll/{own_id}?month={month}", headers=admin).json()["total_salary"] != 99999

    blocked = _audit_for("Self Pay HR", "salary.self_change_blocked")
    assert blocked["actor_name"] == "Self Pay HR"
    assert blocked["subject_employee_id"] == own_id
    assert blocked["after"]["total_salary"] == 99999

    same_fee = client.patch(f"/employees/{own_id}", json={"per_day_fee": 800}, headers=hannah)
    assert same_fee.status_code == 200, same_fee.text

    raised = client.patch(f"/employees/{own_id}", json={"per_day_fee": 1500}, headers=other_hr)
    assert raised.status_code == 200, raised.text
    assert raised.json()["per_day_fee"] == 1500
    _work_a_day(own_id)
    override = client.patch(f"/payroll/{own_id}/{month}/total", json={"total_salary": 1234}, headers=other_hr)
    assert override.status_code == 200, override.text


def test_paid_payroll_keeps_its_snapshot():
    admin = login("admin@fsudopay.demo")
    month = "2026-11"
    fee = store.get_employee("e-1")["per_day_fee"]
    week = list(store.get_employee("e-1")["work_days"])
    settings = client.get("/settings", headers=admin).json()
    hourly = settings["ot_hourly_rate"]

    def punch(employee_id: str, day: str) -> None:
        store._state.setdefault("punches", {}).setdefault(employee_id, {})[day] = {
            "time_in": f"{day}T09:00:00+08:00",
            "time_out": f"{day}T17:00:00+08:00",
            "breaks": [],
        }

    other_week = list(store.get_employee("e-2")["work_days"])
    punch("e-1", "2026-11-02")
    punch("e-2", "2026-11-02")
    try:
        before = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert before["total_salary"] > 0
        assert before["days_worked"] >= 1
        paid = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert paid.status_code == 200, paid.text
        changed = client.patch("/settings", json={"ot_hourly_rate": hourly + 50}, headers=admin)
        assert changed.status_code == 200, changed.text
        edited = client.patch(
            "/employees/e-1",
            json={"per_day_fee": fee + 500, "work_days": [6]},
            headers=admin,
        )
        assert edited.status_code == 200, edited.text
        after = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert after["paid"] is True
        assert after["total_salary"] == before["total_salary"]
        assert after["regular_pay"] == before["regular_pay"]
        assert after["ot_pay"] == before["ot_pay"]
        assert after["holiday_pay"] == before["holiday_pay"]
        assert after["days_worked"] == before["days_worked"]
        assert after["worked_hours"] == before["worked_hours"]
        assert after["per_day_fee"] == before["per_day_fee"]
        assert after["ot_hourly_rate"] == before["ot_hourly_rate"]
        assert after["work_days"] == before["work_days"]
        blocked = client.patch(
            f"/payroll/e-1/{month}/total",
            json={"total_salary": before["total_salary"] + 1000},
            headers=admin,
        )
        assert blocked.status_code == 409, blocked.text
        assert "nothing is unpaid" in blocked.json()["detail"].lower()
        still = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert still["paid"] is True
        assert still["total_salary"] == before["total_salary"]
        unpaid_before = client.get(f"/payroll/e-2?month={month}", headers=admin).json()
        assert unpaid_before["paid"] is False
        assert unpaid_before["total_salary"] > 0
        flipped = [day for day in other_week if day != 0] or [1]
        if 0 not in other_week:
            flipped = sorted(set(other_week + [0]))
        moved = client.patch("/employees/e-2", json={"work_days": flipped}, headers=admin)
        assert moved.status_code == 200, moved.text
        unpaid_after = client.get(f"/payroll/e-2?month={month}", headers=admin).json()
        assert unpaid_after["paid"] is False
        assert unpaid_after["total_salary"] != unpaid_before["total_salary"]
        frozen = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert frozen["paid"] is True
        assert frozen["total_salary"] == before["total_salary"]
    finally:
        store._state.get("punches", {}).get("e-1", {}).pop("2026-11-02", None)
        store._state.get("punches", {}).get("e-2", {}).pop("2026-11-02", None)
        store._state["payments"][("e-1", month)] = False
        store._state.get("payroll_snapshots", {}).pop(("e-1", month), None)
        _clear_payouts("e-1", month)
        client.patch("/settings", json={"ot_hourly_rate": hourly}, headers=admin)
        client.patch("/employees/e-1", json={"per_day_fee": fee, "work_days": week}, headers=admin)
        client.patch("/employees/e-2", json={"work_days": other_week}, headers=admin)


def _audit_for(person: str, action: str) -> dict:
    admin = login("admin@fsudopay.demo")
    rows = client.get("/audit", params={"person": person, "action": action}, headers=admin).json()
    assert rows, action
    return rows[0]


def test_auto_timeout_is_flagged_for_review(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    today = date.today().isoformat()
    store._state.get("punches", {}).get("e-1", {}).pop(today, None)
    try:
        _freeze_manila(monkeypatch, 12, 0)
        assert client.post("/me/time-in", headers=employee).status_code == 200
        open_row = client.get("/me/time", headers=employee).json()
        assert open_row["needs_review"] is False
        _freeze_manila(monkeypatch, 17, 5)
        closed = client.get("/me/time", headers=employee).json()
        assert "T17:00:00" in closed["time_out"]
        assert closed["needs_review"] is True
        team = client.get(f"/attendance?date={today}", headers=admin).json()
        mine = next(row for row in team if row["employee_id"] == "e-1")
        assert mine["needs_review"] is True
        detail = client.get(f"/payroll/e-1?month={today[:7]}", headers=admin).json()
        day = next(row for row in detail["days"] if row["work_date"] == today)
        assert day["needs_review"] is True
    finally:
        store._state.get("punches", {}).get("e-1", {}).pop(today, None)


def test_hr_corrects_auto_timeout_and_payroll_uses_it():
    admin = login("admin@fsudopay.demo")
    day = "2026-01-05"
    store._state["payments"].pop(("e-2", "2026-01"), None)
    store._state.setdefault("punches", {}).setdefault("e-2", {})[day] = {
        "time_in": f"{day}T08:00:00+08:00",
        "time_out": f"{day}T17:00:00+08:00",
        "breaks": [{"start": f"{day}T18:00:00+08:00", "end": f"{day}T22:00:00+08:00"}],
        "needs_review": True,
    }
    overtime = {
        "id": "ot-test-032",
        "employee_id": "e-2",
        **_approved_ot(day, "17:00", "20:00"),
    }
    store._state["employee_requests"].append(overtime)
    try:
        before = client.get("/payroll/e-2?month=2026-01", headers=admin).json()
        assert before["extra_ot_hours"] == 0.0
        assert next(row for row in before["days"] if row["work_date"] == day)["needs_review"] is True

        bad = client.patch(f"/attendance/e-2/{day}/time-out", json={"time_out": "07:00"}, headers=admin)
        assert bad.status_code == 422, bad.text
        late = client.patch(f"/attendance/e-2/{day}/time-out", json={"time_out": "22:30"}, headers=admin)
        assert late.status_code == 422, late.text

        fixed = client.patch(f"/attendance/e-2/{day}/time-out", json={"time_out": "21:00"}, headers=admin)
        assert fixed.status_code == 200, fixed.text
        assert "T21:00:00" in fixed.json()["time_out"]
        assert fixed.json()["needs_review"] is False
        assert fixed.json()["breaks"] == [{"start": f"{day}T18:00:00+08:00", "end": f"{day}T21:00:00+08:00"}]

        after = client.get("/payroll/e-2?month=2026-01", headers=admin).json()
        assert after["extra_ot_hours"] == 1.0  # 17:00-18:00; 18:00-20:00 was a break, 20:00-21:00 not approved
        assert next(row for row in after["days"] if row["work_date"] == day)["needs_review"] is False

        audit_rows = client.get("/audit?action=attendance.time_out_corrected", headers=admin)
        assert audit_rows.status_code == 200, audit_rows.text
        assert any(item.get("target_id") == f"e-2:{day}" for item in audit_rows.json())

        store._state["payments"][("e-2", "2026-01")] = True
        locked = client.patch(f"/attendance/e-2/{day}/time-out", json={"time_out": "18:00"}, headers=admin)
        assert locked.status_code == 409, locked.text
    finally:
        store._state["payments"].pop(("e-2", "2026-01"), None)
        store._state["punches"]["e-2"].pop(day, None)
        store._state["employee_requests"] = [
            row for row in store._state["employee_requests"] if row.get("id") != "ot-test-032"
        ]


def test_mark_paid_waits_until_auto_timeouts_are_reviewed():
    admin = login("admin@fsudopay.demo")
    month = "2031-05"
    flagged, clean = "2031-05-05", "2031-05-06"  # Monday, Tuesday
    _punch_at("e-1", clean)
    _punch_at("e-1", flagged)
    store._state["punches"]["e-1"][flagged]["needs_review"] = True
    try:
        blocked = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert blocked.status_code == 409, blocked.text
        assert "review the automatic time-outs" in blocked.json()["detail"].lower()
        assert flagged in blocked.json()["detail"]
        assert clean not in blocked.json()["detail"]
        assert client.get(f"/payroll/e-1?month={month}", headers=admin).json()["payouts"] == []

        reviewed = client.post(f"/attendance/e-1/{flagged}/reviewed", headers=admin)
        assert reviewed.status_code == 200, reviewed.text
        paid = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert paid.status_code == 200, paid.text
    finally:
        _clear_payouts("e-1", month)
        for day in (flagged, clean):
            store._state["punches"]["e-1"].pop(day, None)
        store._save()


def test_hr_marks_auto_timeout_reviewed_even_after_payment():
    admin = login("admin@fsudopay.demo")
    day = "2026-01-06"
    store._state["payments"].pop(("e-2", "2026-01"), None)
    store._state.get("payroll_snapshots", {}).pop(("e-2", "2026-01"), None)
    store._state.setdefault("punches", {}).setdefault("e-2", {})[day] = {
        "time_in": f"{day}T08:00:00+08:00",
        "time_out": f"{day}T17:00:00+08:00",
        "breaks": [],
    }
    try:
        paid = client.patch("/payroll/e-2/2026-01/paid", json={"paid": True}, headers=admin)
        assert paid.status_code == 200, paid.text
        # Like data paid before the review flag existed: the paid day is flagged afterwards.
        store._state["punches"]["e-2"][day]["needs_review"] = True
        before = client.get("/payroll/e-2?month=2026-01", headers=admin).json()
        assert next(row for row in before["days"] if row["work_date"] == day)["needs_review"] is True

        # The time out can't be edited on a paid month, but it can be marked reviewed.
        locked = client.patch(f"/attendance/e-2/{day}/time-out", json={"time_out": "18:00"}, headers=admin)
        assert locked.status_code == 409, locked.text
        reviewed = client.post(f"/attendance/e-2/{day}/reviewed", headers=admin)
        assert reviewed.status_code == 200, reviewed.text
        assert reviewed.json()["needs_review"] is False
        assert "T17:00:00" in reviewed.json()["time_out"]

        after = client.get("/payroll/e-2?month=2026-01", headers=admin).json()
        assert after["total_salary"] == before["total_salary"]
        assert after["ot_pay"] == before["ot_pay"]
        assert next(row for row in after["days"] if row["work_date"] == day)["needs_review"] is False

        again = client.post(f"/attendance/e-2/{day}/reviewed", headers=admin)
        assert again.status_code == 409, again.text
        empty = client.post("/attendance/e-2/2026-01-31/reviewed", headers=admin)
        assert empty.status_code == 422, empty.text

        audit_rows = client.get("/audit?action=attendance.time_out_reviewed", headers=admin)
        assert audit_rows.status_code == 200, audit_rows.text
        assert any(item.get("target_id") == f"e-2:{day}" for item in audit_rows.json())

        employee = login("employee@fsudopay.demo")
        refused = client.post(f"/attendance/e-2/{day}/reviewed", headers=employee)
        assert refused.status_code == 403, refused.text
    finally:
        store._state["payments"].pop(("e-2", "2026-01"), None)
        store._state.get("payroll_snapshots", {}).pop(("e-2", "2026-01"), None)
        store._state["punches"]["e-2"].pop(day, None)


def test_hr_cannot_mark_their_own_time_out_reviewed():
    admin = login("admin@fsudopay.demo")
    user = next(row for row in store._state["users"] if row["email"] == "admin@fsudopay.demo")
    previous = user.get("employee_id")
    user["employee_id"] = "e-6"
    try:
        res = client.post("/attendance/e-6/2026-01-05/reviewed", headers=admin)
        assert res.status_code == 403, res.text
    finally:
        user["employee_id"] = previous


def test_hr_cannot_correct_their_own_time_out():
    admin = login("admin@fsudopay.demo")
    user = next(row for row in store._state["users"] if row["email"] == "admin@fsudopay.demo")
    previous = user.get("employee_id")
    user["employee_id"] = "e-6"
    try:
        res = client.patch("/attendance/e-6/2026-01-05/time-out", json={"time_out": "17:00"}, headers=admin)
        assert res.status_code == 403, res.text
    finally:
        user["employee_id"] = previous


def test_employee_cannot_correct_time_out():
    employee = login("employee@fsudopay.demo")
    res = client.patch("/attendance/e-1/2026-01-05/time-out", json={"time_out": "17:00"}, headers=employee)
    assert res.status_code == 403, res.text


def test_time_in_closed_after_auto_timeout(monkeypatch):
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    employee = login("employee@fsudopay.demo")
    today = date.today().isoformat()
    store._state.get("punches", {}).get("e-1", {}).pop(today, None)
    try:
        _freeze_manila(monkeypatch, 18, 0)
        blocked = client.post("/me/time-in", headers=employee)
        assert blocked.status_code == 422, blocked.text
        assert "5:00 PM" in blocked.json()["detail"]
        assert not store._state.get("punches", {}).get("e-1", {}).get(today)
    finally:
        store._state.get("punches", {}).get("e-1", {}).pop(today, None)


def test_auto_timeout_never_before_time_in():
    day = date(2026, 1, 5)
    row = {"time_in": "2026-01-05T18:30:00+08:00", "time_out": None, "breaks": []}
    after = datetime(2026, 1, 6, 1, 0, tzinfo=clock.MANILA)
    assert clock.close_open_punch(row, day, now=after)
    assert row["time_out"] == "2026-01-05T18:30:00+08:00"
    assert row["needs_review"] is True


def test_cloud_skips_auto_timeout_when_overtime_cannot_be_read():
    from app.cloud_store import CloudStore

    cloud = object.__new__(CloudStore)
    calls = []
    cloud._approved_overtime_by_employee = lambda: None
    cloud._attendance_rows = lambda employee_id=None: calls.append("read") or []
    cloud._persist_auto_out = lambda *args, **kwargs: calls.append("close")
    cloud._auto_close_today()
    assert calls == []


def test_t036_self_signup_metadata_cannot_grant_admin_or_link():
    """T-023a: CloudStore._account ignores client-supplied role/employee_id metadata."""
    from app.cloud_store import CloudStore

    cloud = object.__new__(CloudStore)
    cloud._profile = lambda uid: {"name": "Attacker", "role": "employee", "employee_id": None}
    account = cloud._account(
        "u-attacker",
        "attacker@gmail.com",
        {"role": "admin", "employee_id": "e-1", "name": "Attacker"},
    )
    assert account["role"] == "employee"
    assert account["employee_id"] is None


def test_t036_profile_update_rejects_employee_id_and_role():
    """N5: An employee trying to change their own employee_id or role is rejected."""
    employee = login("employee@fsudopay.demo")
    bad_link = client.patch(
        "/auth/profile",
        json={"name": "Miguel Santos", "email": "employee@fsudopay.demo", "location": "", "employee_id": "e-2"},
        headers=employee,
    )
    assert bad_link.status_code == 422, bad_link.text
    bad_role = client.patch(
        "/auth/profile",
        json={"name": "Miguel Santos", "email": "employee@fsudopay.demo", "location": "", "role": "admin"},
        headers=employee,
    )
    assert bad_role.status_code == 422, bad_role.text


def test_t036_renaming_job_to_human_resources_blocked_even_when_hr_role_missing():
    """B2: Renaming any job to Human Resources is rejected even if the HR job record is missing."""
    admin = login("admin@fsudopay.demo")
    clerk = client.post(
        "/job-roles",
        json={"title": "Office Clerk", "per_day_fee": 700, "work_days": [0, 1, 2, 3, 4]},
        headers=admin,
    )
    assert clerk.status_code == 201, clerk.text
    clerk_id = clerk.json()["id"]
    saved_roles = list(store._state.get("job_roles", []))
    try:
        # Simulate the HR job record missing from job_roles
        store._state["job_roles"] = [
            row for row in store._state.get("job_roles", []) if not store.is_human_resources_job(str(row.get("title") or ""))
        ]
        renamed = client.patch(
            f"/job-roles/{clerk_id}",
            json={"title": "Human Resources"},
            headers=admin,
        )
        assert renamed.status_code == 422, renamed.text
        assert "protected" in renamed.json()["detail"].lower()
    finally:
        store._state["job_roles"] = saved_roles
        client.delete(f"/job-roles/{clerk_id}", headers=admin)


def test_t036_moving_hr_to_non_hr_removes_admin_access():
    """B7: Moving an HR user to a non-HR job immediately removes their admin access."""
    admin = login("admin@fsudopay.demo")
    # Ensure at least two active HR employees so one can be moved away from HR
    keeper = client.post(
        "/employees",
        json={
            "name": "Keeper HR",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "keeper.hr.t036@gmail.com",
            "password": "TempPass1!",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert keeper.status_code == 201, keeper.text
    mover = client.post(
        "/employees",
        json={
            "name": "Mover HR",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "mover.hr.t036@gmail.com",
            "password": "TempPass1!",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert mover.status_code == 201, mover.text
    mover_id = mover.json()["id"]
    mover_headers = login_onboarded("mover.hr.t036@gmail.com", "TempPass1!", "MoverPass1!")
    assert client.get("/employees", headers=mover_headers).status_code == 200

    demoted = client.patch(f"/employees/{mover_id}", json={"position": "QA Engineer"}, headers=admin)
    assert demoted.status_code == 200, demoted.text
    assert demoted.json()["role"] == "employee"
    # Existing token immediately loses admin access
    assert client.get("/employees", headers=mover_headers).status_code == 403
    assert client.get("/auth/me", headers=mover_headers).json()["role"] == "employee"


def test_t036_deactivated_user_rejected_immediately_local_and_cloud():
    """B6: A deactivated user's next request is rejected immediately (no 45s cache window)."""
    import threading
    from app.cloud_store import CloudStore

    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Deactivate Fast",
            "position": "QA Engineer",
            "per_day_fee": 900,
            "email": "deactivate.fast@gmail.com",
            "password": "TempPass1!",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    emp_id = created.json()["id"]
    emp_headers = login_onboarded("deactivate.fast@gmail.com", "TempPass1!", "FastPass1!")
    assert client.get("/auth/me", headers=emp_headers).status_code == 200

    assert set_inactive(admin, emp_id).status_code == 204
    # Very next request with the existing token must be rejected immediately
    assert client.get("/auth/me", headers=emp_headers).status_code == 401
    assert client.get("/me/time", headers=emp_headers).status_code == 401

    # Also verify CloudStore checks live active status even when token identity is cached
    cloud = object.__new__(CloudStore)
    cloud._lock = threading.Lock()
    cloud._cache = {}
    cloud._inflight = {}
    active_flag = {"deleted": False}
    cloud._load_token_identity = lambda tok: ("u-1", "u@gmail.com", {})
    cloud._profile = lambda uid: {"name": "Cloud Emp", "role": "employee", "employee_id": "e-99"}
    cloud._account_may_sign_in = lambda u: not active_flag["deleted"]

    assert cloud.user_from_access_token("fake.jwt.token") is not None
    active_flag["deleted"] = True
    assert cloud.user_from_access_token("fake.jwt.token") is None


def test_t036_new_hr_account_blocked_until_password_changed():
    """B8: A new HR account cannot use any HR feature until it changes its temporary password."""
    admin = login("admin@fsudopay.demo")
    created = client.post(
        "/employees",
        json={
            "name": "Onboarding HR",
            "position": "Human Resources",
            "per_day_fee": 1000,
            "email": "onboarding.hr.t036@gmail.com",
            "password": "TempPass1!",
            "work_days": [0, 1, 2, 3, 4],
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    temp_headers = login("onboarding.hr.t036@gmail.com", "TempPass1!")

    # Onboarding-safe routes still work
    me = client.get("/auth/me", headers=temp_headers)
    assert me.status_code == 200
    assert me.json()["must_change_password"] is True

    # All HR features are blocked until temporary password is changed
    assert client.get("/employees", headers=temp_headers).status_code == 403
    assert client.get("/payroll", headers=temp_headers).status_code == 403
    assert client.get("/job-roles", headers=temp_headers).status_code == 403
    assert client.get("/notifications", headers=temp_headers).status_code == 403

    # After changing the temporary password, HR features unlock
    changed = client.post(
        "/auth/password",
        json={"current_password": "TempPass1!", "new_password": "StrongNew1!"},
        headers=temp_headers,
    )
    assert changed.status_code == 200, changed.text
    unlocked = {"Authorization": f"Bearer {changed.json()['token']}"}
    assert client.get("/employees", headers=unlocked).status_code == 200
    assert client.get("/job-roles", headers=unlocked).status_code == 200


def test_manila_work_date_during_utc_previous_day(monkeypatch):
    """7:55 AM Asia/Manila (11:55 PM previous day UTC) must save under the Manila date."""
    from datetime import datetime, timezone
    from app import clock
    from app.services import payroll as payroll_service

    # Dec 10, 07:55 Manila == Dec 9, 23:55 UTC
    utc_instant = datetime(2026, 12, 9, 23, 55, 0, tzinfo=timezone.utc)
    fixed_manila = clock.now_manila(utc_instant)
    assert fixed_manila.isoformat(timespec="seconds") == "2026-12-10T07:55:00+08:00"
    assert clock.today_manila(utc_instant) == date(2026, 12, 10)
    assert clock.today_manila_iso(utc_instant) == "2026-12-10"

    monkeypatch.setattr(clock, "now_manila", lambda now=None: clock.now_manila(now) if now is not None else fixed_manila)
    monkeypatch.setattr(store, "today_manila", lambda now=None: fixed_manila.date())
    monkeypatch.setattr(store, "today_manila_iso", lambda now=None: fixed_manila.date().isoformat())
    monkeypatch.setattr(store, "now_manila_iso", lambda now=None: fixed_manila.isoformat(timespec="seconds"))
    monkeypatch.setattr(payroll_service, "today_manila", lambda now=None: fixed_manila.date())

    assert payroll_service.default_month() == "2026-12"
    try:
        saved = store.time_in("e-1")
        assert isinstance(saved, dict)
        assert saved["time_in"] == "2026-12-10T07:55:00+08:00"
        assert "2026-12-10" in store._state.get("punches", {}).get("e-1", {})
        assert "2026-12-09" not in store._state.get("punches", {}).get("e-1", {})
        assert date(2026, 12, 10) in store._state["attendance"]["e-1"]
    finally:
        store._state.get("punches", {}).get("e-1", {}).pop("2026-12-10", None)
        store._state.get("attendance", {}).get("e-1", set()).discard(date(2026, 12, 10))
        store._save()


def test_manila_midnight_and_year_boundaries(monkeypatch):
    """Right after midnight, right before midnight, and New Year Manila land on the right day/month."""
    from datetime import datetime, timezone
    from app import clock
    from app.services import payroll as payroll_service

    just_after_midnight = datetime(2026, 12, 9, 16, 5, 0, tzinfo=timezone.utc)  # Dec 10 00:05 PHT
    just_before_midnight = datetime(2026, 12, 10, 15, 55, 0, tzinfo=timezone.utc)  # Dec 10 23:55 PHT
    new_year_manila = datetime(2026, 12, 31, 16, 30, 0, tzinfo=timezone.utc)  # Jan 1 2027 00:30 PHT

    assert clock.today_manila_iso(just_after_midnight) == "2026-12-10"
    assert clock.today_manila_iso(just_before_midnight) == "2026-12-10"
    assert clock.today_manila_iso(new_year_manila) == "2027-01-01"

    monkeypatch.setattr(payroll_service, "today_manila", lambda now=None: clock.today_manila(new_year_manila))
    assert payroll_service.default_month() == "2027-01"


def test_punch_date_mismatch_detects_utc_misdated_records():
    """Identify existing records whose work_date disagrees with time_in in Asia/Manila."""
    from app import clock

    # Saved under Dec 9 in UTC when it was actually Dec 10 07:55 AM Manila
    assert clock.punch_date_mismatch("2026-12-09", {"time_in": "2026-12-09T23:55:00+00:00"}) is True
    assert clock.punch_date_mismatch("2026-12-09", {"time_in": "2026-12-10T07:55:00+08:00"}) is True
    # Correctly saved under Dec 10 Manila
    assert clock.punch_date_mismatch("2026-12-10", {"time_in": "2026-12-10T07:55:00+08:00"}) is False
    assert clock.punch_date_mismatch("2026-12-10", {"time_in": "2026-12-09T23:55:00+00:00"}) is False
    assert clock.punch_date_mismatch("2026-12-10", {"time_in": None}) is False


def _future_saturday(weeks_ahead: int) -> date:
    today = date.today()
    return today + timedelta(days=(5 - today.weekday()) % 7 + 7 * weeks_ahead)


def test_time_in_blocked_on_rest_day(monkeypatch):
    monkeypatch.setattr(store, "rest_day_block", _real_rest_day_block)
    saturday = _future_saturday(3)
    assert store.rest_day_block("e-1", saturday + timedelta(days=2)) is None
    assert store.rest_day_block("e-1", saturday) == store.REST_DAY_MESSAGE
    real_get_employee = store.get_employee
    monkeypatch.setattr(
        store,
        "get_employee",
        lambda employee_id: {"work_days": [0, 1, 2, 3, 4, 5]} if employee_id == "works-saturday" else real_get_employee(employee_id),
    )
    assert store.rest_day_block("works-saturday", saturday) is None
    assert store.rest_day_block(None, saturday) is None

    monkeypatch.setattr(store, "rest_day_block", lambda employee_id, day=None: _real_rest_day_block(employee_id, saturday))
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)
    _freeze_manila(monkeypatch, 9, 0)
    employee = login("employee@fsudopay.demo")
    today = date.today().isoformat()
    store._state.get("punches", {}).get("e-1", {}).pop(today, None)
    try:
        blocked = client.post("/me/time-in", headers=employee)
        assert blocked.status_code == 422, blocked.text
        assert "not on your work schedule" in blocked.json()["detail"]
        assert not store._state.get("punches", {}).get("e-1", {}).get(today)
    finally:
        store._state.get("punches", {}).get("e-1", {}).pop(today, None)


def test_approved_overtime_opens_time_in_on_that_rest_day_only(monkeypatch):
    monkeypatch.setattr(store, "rest_day_block", _real_rest_day_block)
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    saturday = _future_saturday(4)
    sunday = saturday + timedelta(days=1)
    filed = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": saturday.isoformat(),
            "end_date": sunday.isoformat(),
            "reason": "Weekend release",
            "schedule": [
                {"work_date": saturday.isoformat(), "time_from": "08:00", "time_to": "16:00"},
                {"work_date": sunday.isoformat(), "time_from": "08:00", "time_to": "12:00"},
            ],
        },
        headers=employee,
    )
    assert filed.status_code == 201, filed.text
    request_id = filed.json()["id"]
    try:
        assert store.rest_day_block("e-1", saturday) == store.REST_DAY_MESSAGE
        approved = client.patch(f"/requests/{request_id}", json={"status": "approved"}, headers=admin)
        assert approved.status_code == 200, approved.text
        assert store.rest_day_block("e-1", saturday) is None
        assert store.rest_day_block("e-1", sunday) is None
        assert store.rest_day_block("e-1", saturday + timedelta(days=7)) == store.REST_DAY_MESSAGE
    finally:
        store._state["employee_requests"] = [row for row in store._state["employee_requests"] if row["id"] != request_id]


def test_accepted_hr_overtime_opens_time_in_on_rest_day(monkeypatch):
    monkeypatch.setattr(store, "rest_day_block", _real_rest_day_block)
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    saturday = _future_saturday(5)
    sent = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": saturday.isoformat(), "time_from": "08:00", "time_to": "16:00", "reason": "Inventory"},
        headers=admin,
    )
    assert sent.status_code == 201, sent.text
    request_id = sent.json()["created"][0]["id"]
    try:
        assert store.rest_day_block("e-1", saturday) == store.REST_DAY_MESSAGE
        accepted = client.patch(f"/me/overtime-requests/{request_id}", json={"status": "accepted"}, headers=employee)
        assert accepted.status_code == 200, accepted.text
        assert store.rest_day_block("e-1", saturday) is None
        assert store.rest_day_block("e-1", saturday + timedelta(days=7)) == store.REST_DAY_MESSAGE
    finally:
        store._state["hr_overtime_requests"] = [row for row in store._state["hr_overtime_requests"] if row["id"] != request_id]


def test_hr_overtime_on_a_holiday_is_marked_for_both_sides():
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    holiday = _future_saturday(6) + timedelta(days=2)
    regular = holiday + timedelta(days=1)
    before = client.get("/settings", headers=admin).json()["holidays"]
    saved = client.patch("/settings", json={"holidays": [*before, holiday.isoformat()]}, headers=admin)
    assert saved.status_code == 200, saved.text
    ids: list[str] = []
    try:
        for day in (holiday, regular):
            sent = client.post(
                "/overtime-requests",
                json={"employee_ids": ["e-1"], "work_date": day.isoformat(), "time_from": "18:00", "time_to": "20:00", "reason": "Cover"},
                headers=admin,
            )
            assert sent.status_code == 201, sent.text
            ids.append(sent.json()["created"][0]["id"])
            assert sent.json()["created"][0]["holiday"] is (day == holiday)
        for headers, path in ((admin, "/overtime-requests"), (employee, "/me/overtime-requests")):
            rows = {row["id"]: row for row in client.get(path, headers=headers).json()}
            assert rows[ids[0]]["holiday"] is True
            assert rows[ids[1]]["holiday"] is False
        accepted = client.patch(f"/me/overtime-requests/{ids[0]}", json={"status": "accepted"}, headers=employee)
        assert accepted.status_code == 200, accepted.text
        assert accepted.json()["holiday"] is True
    finally:
        client.patch("/settings", json={"holidays": before}, headers=admin)
        store._state["hr_overtime_requests"] = [row for row in store._state["hr_overtime_requests"] if row["id"] not in ids]


def test_backfill_freezes_paid_months_saved_before_snapshots():
    admin = login("admin@fsudopay.demo")
    month = "2026-10"
    hourly = client.get("/settings", headers=admin).json()["ot_hourly_rate"]
    day = "2026-10-03"  # a Saturday: rest-day hours are paid at the OT rate
    store._state.setdefault("punches", {}).setdefault("e-1", {})[day] = {
        "time_in": f"{day}T09:00:00+08:00",
        "time_out": f"{day}T17:00:00+08:00",
        "breaks": [],
    }
    _add_approved_ot("ot-backfill", "e-1", day, "09:00", "17:00")
    was_paid = store._state["payments"].get(("e-1", month), False)
    old_snapshot = store._state.get("payroll_snapshots", {}).pop(("e-1", month), None)
    # Paid before snapshots existed: paid flag only, nothing frozen.
    store._state["payments"][("e-1", month)] = True
    try:
        before = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert before["paid"] is True and before["ot_pay"] > 0
        assert ("e-1", month) in store.paid_without_snapshot()

        listed = payroll.backfill_paid_snapshots(apply=False)
        assert any(row["employee_id"] == "e-1" and row["month"] == month for row in listed)
        assert ("e-1", month) in store.paid_without_snapshot()

        notes = len(store._state.get("notifications", []))
        saved = payroll.backfill_paid_snapshots(apply=True)
        assert any(row["employee_id"] == "e-1" and row["month"] == month for row in saved)
        assert ("e-1", month) not in store.paid_without_snapshot()
        assert len(store._state.get("notifications", [])) == notes
        assert all((row["employee_id"], row["month"]) != ("e-1", month) for row in payroll.backfill_paid_snapshots(apply=True))

        changed = client.patch("/settings", json={"ot_hourly_rate": hourly + 75}, headers=admin)
        assert changed.status_code == 200, changed.text
        after = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert after["paid"] is True
        assert after["total_salary"] == before["total_salary"]
        assert after["ot_pay"] == before["ot_pay"]
        assert after["ot_hourly_rate"] == before["ot_hourly_rate"]
    finally:
        client.patch("/settings", json={"ot_hourly_rate": hourly}, headers=admin)
        store._state.get("punches", {}).get("e-1", {}).pop(day, None)
        store._state["payments"][("e-1", month)] = was_paid
        store._state.get("payroll_snapshots", {}).pop(("e-1", month), None)
        if old_snapshot is not None:
            store._state["payroll_snapshots"][("e-1", month)] = old_snapshot
        _drop_request("ot-backfill")


def test_pending_requests_past_their_date_are_rejected():
    employee = login("employee@fsudopay.demo")
    admin = login("admin@fsudopay.demo")
    today = date.today()
    yesterday = (today - timedelta(days=1)).isoformat()
    past_leave = {
        "id": "r-expire-past", "employee_id": "e-1", "type": "leave", "start_date": yesterday, "end_date": yesterday,
        "reason": "Old", "attachment_name": "", "attachment_data": "", "schedule": [], "status": "pending",
        "decision_note": "", "created_at": f"{yesterday}T08:00:00", "decided_at": "",
    }
    running_leave = {**past_leave, "id": "r-expire-today", "end_date": today.isoformat(), "created_at": f"{yesterday}T08:01:00"}
    past_overtime = {
        "id": "ot-expire-past", "employee_id": "e-1", "work_date": yesterday, "day_length": "whole",
        "reason": "Old", "status": "pending", "decision_note": "", "created_at": f"{yesterday}T08:00:00", "decided_at": "",
    }
    store._state["employee_requests"][:0] = [past_leave, running_leave]
    store._state["hr_overtime_requests"].insert(0, past_overtime)
    try:
        rows = {row["id"]: row for row in client.get("/requests", headers=admin).json()}
        assert rows["r-expire-past"]["status"] == "rejected"
        assert rows["r-expire-past"]["decision_note"] == store.EXPIRED_REQUEST_NOTE
        assert rows["r-expire-past"]["decided_at"]
        assert rows["r-expire-today"]["status"] == "pending"
        late = client.patch("/requests/r-expire-past", json={"status": "approved"}, headers=admin)
        assert late.status_code == 409, late.text

        sent = {row["id"]: row for row in client.get("/me/overtime-requests", headers=employee).json()}
        assert sent["ot-expire-past"]["status"] == "rejected"
        assert sent["ot-expire-past"]["decision_note"] == store.EXPIRED_REQUEST_NOTE
        late_accept = client.patch("/me/overtime-requests/ot-expire-past", json={"status": "accepted"}, headers=employee)
        assert late_accept.status_code == 409, late_accept.text
    finally:
        store._state["employee_requests"] = [r for r in store._state["employee_requests"] if not r["id"].startswith("r-expire-")]
        store._state["hr_overtime_requests"] = [r for r in store._state["hr_overtime_requests"] if r["id"] != "ot-expire-past"]


def test_t038_overtime_time_validation_both_forms():
    """T-038: Reject invalid times on both HR and employee overtime requests."""
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    saturday = _future_saturday(8)
    monday = saturday + timedelta(days=2)  # regular work day for e-1 (Mon-Fri, shift ends 5:00 PM)

    bad_workday_cases = [
        ("06:00", "08:00"),  # before 8:00 AM
        ("20:00", "23:00"),  # after 10:00 PM
        ("18:15", "20:00"),  # not on 30-min step
        ("18:00", "18:30"),  # under 1 hour
        ("16:00", "18:00"),  # before 5:00 PM shift end
        ("19:00", "19:00"),  # To == From
    ]
    for t_from, t_to in bad_workday_cases:
        hr_res = client.post(
            "/overtime-requests",
            json={"employee_ids": ["e-1"], "work_date": monday.isoformat(), "time_from": t_from, "time_to": t_to, "reason": "Test"},
            headers=admin,
        )
        assert hr_res.status_code == 422, f"HR should reject {t_from}-{t_to}: {hr_res.text}"
        emp_res = client.post(
            "/me/requests",
            json={
                "type": "overtime",
                "start_date": monday.isoformat(),
                "end_date": monday.isoformat(),
                "reason": "Test",
                "schedule": [{"work_date": monday.isoformat(), "time_from": t_from, "time_to": t_to}],
            },
            headers=employee,
        )
        assert emp_res.status_code == 422, f"Employee should reject {t_from}-{t_to}: {emp_res.text}"

    # 9-hour rest-day overtime is rejected on both HR and employee forms
    assert client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": saturday.isoformat(), "time_from": "08:00", "time_to": "17:00", "reason": "Too long"},
        headers=admin,
    ).status_code == 422
    assert client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": saturday.isoformat(),
            "end_date": saturday.isoformat(),
            "reason": "Too long",
            "schedule": [{"work_date": saturday.isoformat(), "time_from": "08:00", "time_to": "17:00"}],
        },
        headers=employee,
    ).status_code == 422

    # Company holiday on a weekday follows rest-day rules: 8:00 AM start allowed up to 8 hours, >8h rejected
    holiday_date = monday + timedelta(days=1)
    saved_holidays = set(store._state["settings"]["holidays"])
    store._state["settings"]["holidays"].add(holiday_date)
    try:
        assert client.post(
            "/overtime-requests",
            json={"employee_ids": ["e-1"], "work_date": holiday_date.isoformat(), "time_from": "08:00", "time_to": "17:00", "reason": "Holiday >8h"},
            headers=admin,
        ).status_code == 422
        holiday_ok = client.post(
            "/overtime-requests",
            json={"employee_ids": ["e-1"], "work_date": holiday_date.isoformat(), "time_from": "08:00", "time_to": "16:00", "reason": "Holiday cover"},
            headers=admin,
        )
        assert holiday_ok.status_code == 201, holiday_ok.text
        for row in holiday_ok.json()["created"]:
            client.patch(
                f"/me/overtime-requests/{row['id']}",
                json={"status": "rejected", "decision_note": "Test cleanup"},
                headers=employee,
            )
    finally:
        store._state["settings"]["holidays"] = saved_holidays
        store._save()

    # Morning To time (8:00 AM to 9:00 AM on rest day) saves 09:00, not 21:00,
    # and shows the 12-hour window in both the HR notification and the audit log summary.
    morning = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": saturday.isoformat(),
            "end_date": saturday.isoformat(),
            "reason": "Morning patch",
            "schedule": [{"work_date": saturday.isoformat(), "time_from": "08:00", "time_to": "09:00"}],
        },
        headers=employee,
    )
    assert morning.status_code == 201, morning.text
    assert morning.json()["schedule"][0]["time_to"] == "09:00"
    notes = client.get("/notifications", headers=admin).json()
    assert any("8:00 AM to 9:00 AM" in row["message"] for row in notes)
    filed_audit = _audit_for("Miguel Santos", "request.filed")
    assert "8:00 AM to 9:00 AM" in filed_audit["summary"]
    client.delete(f"/me/requests/{morning.json()['id']}", headers=employee)


def test_t038_hr_overtime_auto_timeout_notifications_audit_and_legacy(monkeypatch):
    """T-038: Accepted HR OT controls auto time-out; 12h format in notifications/audit; legacy rows kept."""
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)

    today_str = clock.today_manila_iso()
    # Clear any existing HR OT on today for e-1
    saved_hr = list(store._state.get("hr_overtime_requests", []))
    store._state["hr_overtime_requests"] = [
        r for r in saved_hr if not (r.get("employee_id") == "e-1" and r.get("work_date") == today_str)
    ]
    store._state.get("punches", {}).get("e-1", {}).pop(today_str, None)
    try:
        sent = client.post(
            "/overtime-requests",
            json={"employee_ids": ["e-1"], "work_date": today_str, "time_from": "18:00", "time_to": "20:00", "reason": "Deploy"},
            headers=admin,
        )
        assert sent.status_code == 201, sent.text
        req_id = sent.json()["created"][0]["id"]

        # Notification & audit log show 12-hour format "6:00 PM to 8:00 PM"
        notes = client.get("/notifications", headers=admin).json()
        assert any("6:00 PM to 8:00 PM" in row["message"] for row in notes)
        sent_audit = _audit_for("Miguel Santos", "overtime.sent")
        assert "6:00 PM to 8:00 PM" in sent_audit["summary"]

        accepted = client.patch(f"/me/overtime-requests/{req_id}", json={"status": "accepted"}, headers=employee)
        assert accepted.status_code == 200, accepted.text

        # Auto time-out follows accepted HR overtime To time (8:00 PM)
        _freeze_manila(monkeypatch, 12, 0)
        assert client.post("/me/time-in", headers=employee).status_code == 200
        _freeze_manila(monkeypatch, 17, 5)
        still_in = client.get("/me/time", headers=employee).json()
        assert still_in["time_out"] is None
        _freeze_manila(monkeypatch, 20, 5)
        closed = client.get("/me/time", headers=employee).json()
        assert closed["time_out"] and "T20:00:00" in closed["time_out"]

        # Legacy Whole day / Half day records still return their original day_length
        legacy = {
            "id": "ot-legacy-t038",
            "employee_id": "e-1",
            "work_date": "2026-10-10",
            "day_length": "half",
            "time_from": "",
            "time_to": "",
            "reason": "Old request",
            "status": "accepted",
            "decision_note": "",
            "created_at": "2026-10-09T09:00:00+08:00",
            "decided_at": "2026-10-09T10:00:00+08:00",
        }
        store._state["hr_overtime_requests"].append(legacy)
        mine = {row["id"]: row for row in client.get("/me/overtime-requests", headers=employee).json()}
        assert mine["ot-legacy-t038"]["day_length"] == "half"
        assert mine["ot-legacy-t038"]["time_from"] == ""
    finally:
        store._state["hr_overtime_requests"] = saved_hr
        store._state.get("punches", {}).get("e-1", {}).pop(today_str, None)
        store._save()


def test_t038_multi_employee_hr_overtime_uses_latest_shift_end():
    """T-038: Multi-employee HR overtime starts at the latest shift end, and APIs expose shift_end."""
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    monday = _future_saturday(10) + timedelta(days=2)
    e1 = store._state["employees"]["e-1"]
    e2 = store._state["employees"]["e-2"]
    old_e1_shift = e1.get("shift_end")
    old_e2_shift = e2.get("shift_end")
    saved_hr = list(store._state.get("hr_overtime_requests", []))
    try:
        e1["shift_end"] = "16:00"
        e2["shift_end"] = "17:00"
        listed = {row["id"]: row for row in client.get("/employees", headers=admin).json()}
        assert listed["e-1"]["shift_end"] == "16:00"
        assert listed["e-2"]["shift_end"] == "17:00"
        salaries = client.get("/me/salaries", headers=employee).json()
        assert salaries and salaries[0]["shift_end"] == "16:00"
        too_early = client.post(
            "/overtime-requests",
            json={
                "employee_ids": ["e-1", "e-2"],
                "work_date": monday.isoformat(),
                "time_from": "16:00",
                "time_to": "18:00",
                "reason": "Too early for e-2",
            },
            headers=admin,
        )
        assert too_early.status_code == 422, too_early.text
        ok = client.post(
            "/overtime-requests",
            json={
                "employee_ids": ["e-1", "e-2"],
                "work_date": monday.isoformat(),
                "time_from": "17:00",
                "time_to": "19:00",
                "reason": "Fits both",
            },
            headers=admin,
        )
        assert ok.status_code == 201, ok.text
        assert {row["employee_id"] for row in ok.json()["created"]} == {"e-1", "e-2"}
    finally:
        if old_e1_shift is None:
            e1.pop("shift_end", None)
        else:
            e1["shift_end"] = old_e1_shift
        if old_e2_shift is None:
            e2.pop("shift_end", None)
        else:
            e2["shift_end"] = old_e2_shift
        store._state["hr_overtime_requests"] = saved_hr
        store._save()


def _punch_at(employee_id: str, day: str, time_out: str = "17:00") -> None:
    store._state.setdefault("punches", {}).setdefault(employee_id, {})[day] = {
        "time_in": f"{day}T09:00:00+08:00",
        "time_out": f"{day}T{time_out}:00+08:00",
        "breaks": [],
    }


def test_work_after_payment_starts_a_new_unpaid_balance():
    admin = login("admin@fsudopay.demo")
    month = "2031-03"
    first, second, third = "2031-03-03", "2031-03-04", "2031-03-05"  # Monday to Wednesday
    hourly = client.get("/settings", headers=admin).json()["ot_hourly_rate"]
    _punch_at("e-1", first)
    try:
        paid = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert paid.status_code == 200, paid.text
        first_amount = paid.json()["total_salary"]
        assert paid.json()["payout_id"].startswith("p-")
        assert paid.json()["paid_at"]

        again = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert again.status_code == 409, again.text
        assert "nothing to pay" in again.json()["detail"].lower()

        # The employee works again after being paid: that day is a new unpaid balance.
        _punch_at("e-1", second)
        row = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert row["paid"] is False
        assert row["paid_total"] == first_amount
        assert len(row["payouts"]) == 1
        assert [day["work_date"] for day in row["payouts"][0]["days"]] == [first]
        assert row["balance"]["days_worked"] == 1
        assert [day["work_date"] for day in row["balance"]["days"]] == [second]
        assert row["unpaid_total"] == row["balance"]["total_salary"] > 0
        assert row["total_salary"] == round(first_amount + row["unpaid_total"], 2)
        assert row["days_worked"] == 2

        summary = client.get(f"/payroll?month={month}", headers=admin).json()
        listed = next(item for item in summary["rows"] if item["employee_id"] == "e-1")
        assert listed["paid"] is False
        assert summary["total_unpaid"] >= row["unpaid_total"]

        # A paid day is locked; the new unpaid day can still be corrected.
        locked = client.patch(f"/attendance/e-1/{first}/time-out", json={"time_out": "16:00"}, headers=admin)
        assert locked.status_code == 409, locked.text
        _punch_at("e-1", third)
        fixed = client.patch(f"/attendance/e-1/{third}/time-out", json={"time_out": "16:00"}, headers=admin)
        assert fixed.status_code == 200, fixed.text

        # HR's edited total applies to the unpaid balance and is cleared once it is paid.
        edited = client.patch(f"/payroll/e-1/{month}/total", json={"total_salary": 1500}, headers=admin)
        assert edited.status_code == 200, edited.text
        before_second = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert before_second["unpaid_total"] == 1500
        assert before_second["paid_total"] == first_amount

        second_pay = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert second_pay.status_code == 200, second_pay.text
        assert second_pay.json()["total_salary"] == 1500
        after = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert after["paid"] is True
        assert len(after["payouts"]) == 2
        assert [day["work_date"] for day in after["payouts"][1]["days"]] == [second, third]
        assert after["paid_total"] == round(first_amount + 1500, 2)
        assert after["unpaid_total"] == 0
        assert after["last_paid_at"] == after["payouts"][1]["paid_at"]
        assert store._state.get("salary_overrides", {}).get(("e-1", month)) is None

        # Payments keep their amounts when rates change later.
        client.patch("/settings", json={"ot_hourly_rate": hourly + 75}, headers=admin)
        frozen = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert frozen["paid_total"] == after["paid_total"]
        assert [p["total_salary"] for p in frozen["payouts"]] == [p["total_salary"] for p in after["payouts"]]

        # The employee sees both payments and an empty balance.
        mine = client.get(f"/me/salary?month={month}", headers=login("employee@fsudopay.demo")).json()
        assert [p["id"] for p in mine["payouts"]] == [p["id"] for p in after["payouts"]]
        assert mine["balance"]["days_worked"] == 0

        rows = client.get("/audit", params={"action": "payroll.paid"}, headers=admin).json()
        mine_rows = [r for r in rows if r["target_id"] == f"e-1:{month}"]
        assert len(mine_rows) == 2
        assert any(r["after"].get("work_dates") == [first] for r in mine_rows)
    finally:
        client.patch("/settings", json={"ot_hourly_rate": hourly}, headers=admin)
        _clear_payouts("e-1", month)
        store._state.get("salary_overrides", {}).pop(("e-1", month), None)
        for day in (first, second, third):
            _clear_punch("e-1", day)


def test_month_paid_before_payouts_counts_as_one_payment():
    admin = login("admin@fsudopay.demo")
    month = "2031-04"
    old_day, new_day = "2031-04-07", "2031-04-08"  # Monday, Tuesday
    _punch_at("e-1", old_day)
    try:
        legacy = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        snapshot = payroll.paid_snapshot(legacy, legacy["work_days"])
        store._state["payments"][("e-1", month)] = True
        store._state.setdefault("payroll_snapshots", {})[("e-1", month)] = snapshot

        paid = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert paid["paid"] is True
        assert len(paid["payouts"]) == 1
        assert paid["payouts"][0]["paid_at"] is None
        assert paid["total_salary"] == legacy["total_salary"]

        _punch_at("e-1", new_day)
        grown = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert grown["paid"] is False
        assert grown["paid_total"] == legacy["total_salary"]
        assert [day["work_date"] for day in grown["balance"]["days"]] == [new_day]

        pay = client.patch(f"/payroll/e-1/{month}/paid", json={"paid": True}, headers=admin)
        assert pay.status_code == 200, pay.text
        done = client.get(f"/payroll/e-1?month={month}", headers=admin).json()
        assert done["paid"] is True
        assert len(done["payouts"]) == 2
        unpaid_months = store.unpaid_payroll_months("e-1")
        assert month not in unpaid_months
    finally:
        store._state["payments"].pop(("e-1", month), None)
        store._state.get("payroll_snapshots", {}).pop(("e-1", month), None)
        _clear_payouts("e-1", month)
        for day in (old_day, new_day):
            _clear_punch("e-1", day)


def test_t039_payday_setting_validation_auth_effective_date_and_audit():
    """T-039: Only HR can save 15/30 payday schedule, starts 1st of next month, audited, exact 28/29/30/31d months."""
    from app.services import pay_periods

    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    saved_settings = {
        "payday_frequency": store._state["settings"].get("payday_frequency"),
        "payday_effective_from": store._state["settings"].get("payday_effective_from"),
        "payday_history": list(store._state["settings"].get("payday_history") or []),
    }
    try:
        assert client.patch("/settings", json={"payday_frequency": "15"}, headers=employee).status_code == 403
        for bad in ("7", "14", "biweekly", "0", ""):
            assert client.patch("/settings", json={"payday_frequency": bad}, headers=admin).status_code == 422

        expected_start = pay_periods.next_month_first(clock.today_manila()).isoformat()
        res15 = client.patch("/settings", json={"payday_frequency": "15"}, headers=admin)
        assert res15.status_code == 200, res15.text
        assert res15.json()["payday_frequency"] == "15"
        assert res15.json()["payday_effective_from"] == expected_start

        res30 = client.patch("/settings", json={"payday_frequency": "30"}, headers=admin)
        assert res30.status_code == 200, res30.text
        assert res30.json()["payday_frequency"] == "30"
        assert res30.json()["payday_effective_from"] == expected_start

        audit_rows = client.get("/audit", params={"action": "settings.updated"}, headers=admin).json()
        assert any(
            (r.get("before") or {}).get("payday_frequency") == "15"
            and (r.get("after") or {}).get("payday_frequency") == "30"
            for r in audit_rows
        )

        # Period boundaries across 28, 29 (leap), 30, and 31-day months
        hist15 = [{"frequency": "15", "effective_from": "2027-01-01"}]
        for month, last_day in (("2027-02", "28"), ("2028-02", "29"), ("2027-04", "30"), ("2027-01", "31")):
            p1, p2 = pay_periods.periods_for_month(month, hist15, today=date(2028, 5, 1))
            assert p1["start_date"] == f"{month}-01" and p1["end_date"] == f"{month}-15" and p1["payday"] == f"{month}-16"
            assert p2["start_date"] == f"{month}-16" and p2["end_date"] == f"{month}-{last_day}"
            assert p2["payday"].endswith("-01")
    finally:
        store._state["settings"].update(saved_settings)
        store._save()


def test_t039_pay_period_splitting_due_status_early_review_and_email(monkeypatch):
    """T-039: Jan 1-15 vs Jan 16-31 splitting, Upcoming/Due/Overdue, not-started block, early pay, period-scoped review."""
    from unittest.mock import patch

    admin = login("admin@fsudopay.demo")
    month = "2027-01"
    p1_day1, p1_day2 = "2027-01-04", "2027-01-12"
    p2_day1, p2_day2 = "2027-01-18", "2027-01-19"
    saved_settings = {
        "payday_frequency": store._state["settings"].get("payday_frequency"),
        "payday_effective_from": store._state["settings"].get("payday_effective_from"),
        "payday_history": list(store._state["settings"].get("payday_history") or []),
    }
    store._state["settings"]["payday_frequency"] = "15"
    store._state["settings"]["payday_effective_from"] = "2027-01-01"
    store._state["settings"]["payday_history"] = [{"frequency": "15", "effective_from": "2027-01-01"}]
    _punch_at("e-1", p1_day1)
    _punch_at("e-1", p2_day1)
    _punch_at("e-1", p2_day2)
    store._state["punches"]["e-1"][p2_day1]["needs_review"] = True
    try:
        # On Jan 10: p1 is Upcoming & early (started=True, ended=False); p2 has NOT started -> 422
        monkeypatch.setattr("app.routers.payroll.today_manila", lambda: date(2027, 1, 10))
        sum_p1_early = client.get(f"/payroll?month={month}&period={month}-p1", headers=admin).json()
        assert sum_p1_early["due_status"] == "upcoming"
        assert sum_p1_early["period_started"] is True
        assert sum_p1_early["period_ended"] is False

        not_started = client.patch(
            f"/payroll/e-1/{month}/paid",
            json={"paid": True, "period": f"{month}-p2"},
            headers=admin,
        )
        assert not_started.status_code == 422, not_started.text

        # Paying p1 early succeeds even though p2 has an unreviewed auto time-out!
        sent_emails = []
        with patch("app.routers.payroll.mail.send_paid", side_effect=lambda **kw: sent_emails.append(kw) or True):
            paid_early = client.patch(
                f"/payroll/e-1/{month}/paid",
                json={"paid": True, "period": f"{month}-p1"},
                headers=admin,
            )
        assert paid_early.status_code == 200, paid_early.text
        assert sent_emails and sent_emails[0]["period_label"] == "January 1–15, 2027"

        # Later day worked in p1 (Jan 12) stays unpaid in p1; Jan 18-19 stays unpaid in p2
        _punch_at("e-1", p1_day2)
        monkeypatch.setattr("app.routers.payroll.today_manila", lambda: date(2027, 1, 16))
        sum_due = client.get(f"/payroll?month={month}&period={month}-p1", headers=admin).json()
        assert sum_due["due_status"] == "due"
        e1_p1 = next(r for r in sum_due["rows"] if r["employee_id"] == "e-1")
        assert [d["work_date"] for d in e1_p1["balance"]["days"]] == [p1_day2]

        # On Jan 18: p1 is Overdue and appears in older_unpaid when viewing p2
        monkeypatch.setattr("app.routers.payroll.today_manila", lambda: date(2027, 1, 18))
        sum_p2 = client.get(f"/payroll?month={month}&period={month}-p2", headers=admin).json()
        assert sum_p2["due_status"] == "upcoming"
        assert any(item["period_key"] == f"{month}-p1" and item["due_status"] == "overdue" for item in sum_p2["older_unpaid"])
        e1_p2 = next(r for r in sum_p2["rows"] if r["employee_id"] == "e-1")
        assert [d["work_date"] for d in e1_p2["balance"]["days"]] == [p2_day1, p2_day2]
        # Paying p2 is blocked by p2's own unreviewed time-out
        blocked_p2 = client.patch(
            f"/payroll/e-1/{month}/paid",
            json={"paid": True, "period": f"{month}-p2"},
            headers=admin,
        )
        assert blocked_p2.status_code == 409
    finally:
        store._state["settings"].update(saved_settings)
        _clear_payouts("e-1", month)
        for day in (p1_day1, p1_day2, p2_day1, p2_day2):
            _clear_punch("e-1", day)
        store._save()


def test_t039_period_edit_total_isolation_drop_on_new_work_and_employee_next_payday(monkeypatch):
    """T-039: Edit total applies to one period, drops when new work is added, monthly report sums both, next payday works."""
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    month = "2027-03"
    p1_day1, p1_day2 = "2027-03-01", "2027-03-02"
    p2_day1 = "2027-03-17"
    saved_settings = {
        "payday_frequency": store._state["settings"].get("payday_frequency"),
        "payday_effective_from": store._state["settings"].get("payday_effective_from"),
        "payday_history": list(store._state["settings"].get("payday_history") or []),
    }
    store._state["settings"]["payday_frequency"] = "15"
    store._state["settings"]["payday_effective_from"] = "2027-03-01"
    store._state["settings"]["payday_history"] = [{"frequency": "15", "effective_from": "2027-03-01"}]
    _punch_at("e-1", p1_day1)
    _punch_at("e-1", p2_day1)
    try:
        monkeypatch.setattr("app.routers.payroll.today_manila", lambda: date(2027, 3, 10))
        p2_before = client.get(f"/payroll/e-1?month={month}&period={month}-p2", headers=admin).json()["unpaid_total"]

        # Edit p1 total -> does not affect p2
        edited = client.patch(
            f"/payroll/e-1/{month}/total",
            json={"total_salary": 2500, "period": f"{month}-p1"},
            headers=admin,
        )
        assert edited.status_code == 200, edited.text
        p1_after = client.get(f"/payroll/e-1?month={month}&period={month}-p1", headers=admin).json()
        p2_after = client.get(f"/payroll/e-1?month={month}&period={month}-p2", headers=admin).json()
        assert p1_after["unpaid_total"] == 2500.0
        assert p1_after["balance"]["override_dropped"] is False
        assert p2_after["unpaid_total"] == p2_before

        # Employee next payday shows p1 (March 1-15, payday March 16) with unpaid total 2500
        next_pd = client.get("/me/next-payday", headers=employee).json()
        assert next_pd["period_key"] == f"{month}-p1"
        assert next_pd["payday"] == "2027-03-16"
        assert next_pd["unpaid_total"] == 2500.0

        # Add new finished work to p1 -> edited total is dropped, computed pay returns, override_dropped is True
        _punch_at("e-1", p1_day2)
        p1_grown = client.get(f"/payroll/e-1?month={month}&period={month}-p1", headers=admin).json()
        assert p1_grown["balance"]["override_dropped"] is True
        assert p1_grown["unpaid_total"] != 2500.0

        # Monthly report (no period param) matches sum of payments + unpaid balances across both periods
        monthly = client.get(f"/payroll?month={month}", headers=admin).json()
        e1_month = next(r for r in monthly["rows"] if r["employee_id"] == "e-1")
        assert round(e1_month["total_salary"], 2) == round(p1_grown["unpaid_total"] + p2_after["unpaid_total"], 2)
    finally:
        store._state["settings"].update(saved_settings)
        store._state.get("period_totals", {}).pop(("e-1", f"{month}-p1"), None)
        store._state.get("period_totals", {}).pop(("e-1", f"{month}-p2"), None)
        _clear_payouts("e-1", month)
        for day in (p1_day1, p1_day2, p2_day1):
            _clear_punch("e-1", day)
        store._save()


def test_t038_rest_day_hr_overtime_auto_timeout_before_5pm(monkeypatch):
    """T-038 QA revision: On a rest day, accepted HR OT ending at 3:00 PM auto-times out at 3:00 PM (not 5:00 PM)."""
    admin = login("admin@fsudopay.demo")
    employee = login("employee@fsudopay.demo")
    monkeypatch.setattr(store, "time_in_too_early", lambda now=None: False)
    monkeypatch.setattr(store, "time_window_closed", lambda now=None: False)

    today = clock.today_manila()
    today_str = today.isoformat()
    emp = store._state["employees"]["e-1"]
    old_work_days = list(emp["work_days"])
    saved_hr = list(store._state.get("hr_overtime_requests", []))
    store._state["hr_overtime_requests"] = [
        r for r in saved_hr if not (r.get("employee_id") == "e-1" and r.get("work_date") == today_str)
    ]
    store._state.get("punches", {}).get("e-1", {}).pop(today_str, None)
    try:
        # Make today a rest day for e-1
        emp["work_days"] = [d for d in range(7) if d != today.weekday()]
        sent = client.post(
            "/overtime-requests",
            json={"employee_ids": ["e-1"], "work_date": today_str, "time_from": "14:00", "time_to": "15:00", "reason": "Rest day cover"},
            headers=admin,
        )
        assert sent.status_code == 201, sent.text
        req_id = sent.json()["created"][0]["id"]
        assert client.patch(f"/me/overtime-requests/{req_id}", json={"status": "accepted"}, headers=employee).status_code == 200

        _freeze_manila(monkeypatch, 13, 43)
        assert client.post("/me/time-in", headers=employee).status_code == 200
        _freeze_manila(monkeypatch, 14, 55)
        still_in = client.get("/me/time", headers=employee).json()
        assert still_in["time_out"] is None
        _freeze_manila(monkeypatch, 15, 17)
        closed = client.get("/me/time", headers=employee).json()
        assert closed["time_out"] and "T15:00:00" in closed["time_out"]
    finally:
        emp["work_days"] = old_work_days
        store._state["hr_overtime_requests"] = saved_hr
        store._state.get("punches", {}).get("e-1", {}).pop(today_str, None)
        store._save()
