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

from datetime import date  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from app import store  # noqa: E402
from app.main import app  # noqa: E402
from app.services import payroll  # noqa: E402

client = TestClient(app)


def login(email: str, password: str = "demo1234") -> dict:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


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
            raise CloudUnavailable("Cannot reach the database. Check your network and try again.")

    with patch.object(store, "_cloud", return_value=FakeCloud()):
        res = client.post("/auth/login", json={"email": "admin@fsudopay.demo", "password": "demo1234"})
    assert res.status_code == 503
    assert "database" in res.json()["detail"].lower()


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
    fee, hourly = emp["per_day_fee"], store.get_ot_hourly_rate()
    assert row["regular_pay"] == round(row["regular_days"] * fee, 2)
    assert row["ot_pay"] == round(row["ot_days"] * hourly * row["ot_hours"], 2)
    assert row["regular_days"] + row["ot_days"] == row["days_worked"]
    # Every OT date must fall outside the work week (default Saturday/Sunday)
    for d in row["ot_dates"]:
        assert date.fromisoformat(d).weekday() in (5, 6)


def test_customizing_work_week_moves_days_between_regular_and_ot():
    admin = login("admin@fsudopay.demo")
    month = payroll.default_month()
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

    client.patch("/employees/e-2", json={"work_days": [0, 1, 2, 3, 4]}, headers=admin)


def test_mark_paid_and_summary_totals():
    admin = login("admin@fsudopay.demo")
    month = payroll.default_month()
    res = client.patch(f"/payroll/e-4/{month}/paid", json={"paid": True}, headers=admin)
    assert res.status_code == 200
    summary = client.get(f"/payroll?month={month}", headers=admin).json()
    assert summary["total_payroll"] == round(summary["total_paid"] + summary["total_unpaid"], 2)
    assert next(r for r in summary["rows"] if r["employee_id"] == "e-4")["paid"] is True
    client.patch(f"/payroll/e-4/{month}/paid", json={"paid": False}, headers=admin)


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
    client.delete(f"/employees/{created.json()['id']}", headers=admin)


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
    assert client.delete(f"/employees/{employee_id}", headers=admin).status_code == 204
    names = [row["name"] for row in client.get("/employees", headers=admin).json()]
    assert "New Hire" not in names
    assert client.delete("/employees/missing", headers=admin).status_code == 404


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
    created = client.post("/job-roles", json={"title": "Night Shift Cook", "per_day_fee": 880}, headers=admin)
    assert created.status_code == 201, created.text
    assert created.json()["employee_count"] == 0
    assert created.json()["per_day_fee"] == 880
    changed = client.patch(f"/job-roles/{created.json()['id']}", json={"per_day_fee": 920}, headers=admin)
    assert changed.status_code == 200, changed.text
    assert changed.json()["per_day_fee"] == 920
    again = client.post("/job-roles", json={"title": "night shift cook", "per_day_fee": 880}, headers=admin)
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
    assert client.get("/reports", headers=employee).status_code == 403
    admin = login("admin@fsudopay.demo")
    detail = client.get("/payroll/e-1?month=2026-11", headers=admin)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["name"] == "Miguel Santos"
    assert body["days_worked"] == len(body["regular_dates"]) + len(body["ot_dates"]) + len(body["holiday_dates"])
    assert client.get("/payroll/missing?month=2026-11", headers=admin).status_code == 404
    reports = client.get("/reports", headers=admin)
    assert reports.status_code == 200
    assert reports.json()[0]["title"] == "November 2026 payroll"


def test_leave_management():
    employee = login("employee@fsudopay.demo")
    assert client.get("/leaves", headers=employee).status_code == 403
    admin = login("admin@fsudopay.demo")
    listed = client.get("/leaves", headers=admin)
    assert listed.status_code == 200, listed.text
    assert any(row["employee_id"] == "e-4" for row in listed.json())
    created = client.post(
        "/leaves",
        json={
            "employee_id": "e-4",
            "type": "sick",
            "start_date": "2026-12-01",
            "end_date": "2026-12-02",
            "note": "Checkup",
        },
        headers=admin,
    )
    assert created.status_code == 201, created.text
    assert created.json()["name"] == "Camille Navarro"
    assert created.json()["status"] == "pending"
    approved = client.patch(f"/leaves/{created.json()['id']}", json={"status": "approved"}, headers=admin)
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    again = client.post(
        "/leaves",
        json={"employee_id": "e-5", "type": "vacation", "start_date": "2026-12-20", "end_date": "2026-12-21"},
        headers=admin,
    )
    assert client.patch(f"/leaves/{again.json()['id']}", json={"status": "rejected"}, headers=admin).status_code == 422
    rejected = client.patch(
        f"/leaves/{again.json()['id']}",
        json={"status": "rejected", "decision_note": "Schedule conflict"},
        headers=admin,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["decision_note"] == "Schedule conflict"
    assert client.post(
        "/leaves",
        json={"employee_id": "e-4", "type": "sick", "start_date": "2026-12-05", "end_date": "2026-12-01"},
        headers=admin,
    ).status_code == 422
    assert client.post(
        "/leaves",
        json={"employee_id": "missing", "type": "vacation", "start_date": "2026-12-01", "end_date": "2026-12-02"},
        headers=admin,
    ).status_code == 404


def test_employee_time_in_and_out():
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
    headers = login("time.punch@gmail.com")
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
    listed = client.get("/employees", headers=admin).json()
    row = next(item for item in listed if item["id"] == employee_id)
    assert row["clock_status"] == "out"
    assert row["time_out"] == finished.json()["time_out"]
    history = client.get(f"/me/time/history?year={date.today().year}", headers=headers)
    assert history.status_code == 200, history.text
    assert history.json()[0]["work_date"] == date.today().isoformat()
    assert history.json()[0]["time_out"] == finished.json()["time_out"]
    hr_history = client.get(f"/me/time/history?year={date.today().year}", headers=admin)
    assert hr_history.status_code == 200, hr_history.text
    assert hr_history.json()[0]["work_date"] == date.today().isoformat()
    team = client.get(f"/attendance?date={date.today().isoformat()}", headers=admin)
    assert team.status_code == 200, team.text
    timed = next(item for item in team.json() if item["employee_id"] == employee_id)
    assert timed["time_in"] == clocked.json()["time_in"]
    assert client.get(f"/attendance?date={date.today().isoformat()}", headers=headers).status_code == 403
    assert client.get("/me/time/history?year=1999", headers=headers).status_code == 422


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
    assert renamed.json()["location"] == ""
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
    assert client.get("/requests", headers=employee).status_code == 403
    assert client.get("/me/requests", headers=admin).status_code == 403
    created = client.post(
        "/me/requests",
        json={
            "type": "leave",
            "start_date": "2026-12-10",
            "end_date": "2026-12-14",
            "reason": "Vacation",
        },
        headers=employee,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["name"] == "Miguel Santos"
    assert body["status"] == "pending"
    assert body["end_date"] == "2026-12-14"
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
        json={"type": "overtime", "start_date": "2026-12-20", "end_date": "2026-12-19", "reason": "Release"},
        headers=employee,
    )
    assert again.status_code == 422
    overtime = client.post(
        "/me/requests",
        json={"type": "overtime", "start_date": "2026-12-20", "end_date": "2026-12-20", "reason": "Release"},
        headers=employee,
    )
    assert overtime.status_code == 422
    overtime = client.post(
        "/me/requests",
        json={
            "type": "overtime",
            "start_date": "2026-12-02",
            "end_date": "2026-12-04",
            "reason": "Release",
            "schedule": [
                {"work_date": "2026-12-02", "time_from": "08:00", "time_to": "12:00"},
                {"work_date": "2026-12-03", "time_from": "08:00", "time_to": "11:00"},
                {"work_date": "2026-12-04", "time_from": "13:00", "time_to": "17:00"},
            ],
        },
        headers=employee,
    )
    assert overtime.status_code == 201, overtime.text
    assert len(overtime.json()["schedule"]) == 3
    assert overtime.json()["schedule"][0]["time_from"] == "08:00"
    assert client.delete(f"/me/requests/{overtime.json()['id']}", headers=employee).status_code == 204
    remaining = client.get("/requests", headers=admin).json()
    assert all(row["id"] != overtime.json()["id"] for row in remaining)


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
    day = date.today().isoformat()
    created = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1", "e-2"], "work_date": day, "day_length": "half", "reason": "Need you on site"},
        headers=admin,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert {row["employee_id"] for row in body["created"]} == {"e-1", "e-2"}
    assert body["created"][0]["day_length"] == "half"
    mine = client.get("/me/overtime-requests", headers=employee)
    assert mine.status_code == 200, mine.text
    assert [row for row in mine.json() if row["reason"] == "Need you on site" and row["employee_id"] == "e-1"]
    listed = client.get("/overtime-requests", headers=admin)
    assert any(row["name"] == "Miguel Santos" and row["work_date"] == day for row in listed.json())
    again = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": day, "day_length": "whole", "reason": "Again"},
        headers=admin,
    )
    assert again.status_code == 409
    partial = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1", "e-3"], "work_date": day, "day_length": "whole", "reason": "Cover"},
        headers=admin,
    )
    assert partial.status_code == 201, partial.text
    assert [row["employee_id"] for row in partial.json()["created"]] == ["e-3"]
    assert partial.json()["skipped"] == ["e-1"]
    assert client.post(
        "/overtime-requests",
        json={"employee_ids": ["missing"], "work_date": day, "day_length": "whole", "reason": "Nobody"},
        headers=admin,
    ).status_code == 404
    assert client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": "2020-01-01", "day_length": "whole", "reason": "Old"},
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
    later = date.fromordinal(date.today().toordinal() + 1).isoformat()
    second = client.post(
        "/overtime-requests",
        json={"employee_ids": ["e-1"], "work_date": later, "day_length": "whole", "reason": "Cover the release"},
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
