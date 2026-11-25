"""Sample data for the local JSON database.

`store.py` reads and writes `backend/data/fsudopay.json`. This module only
builds that file when it is missing. Demo credentials below are public on
purpose and match the accounts already filled in on the login page.
"""

from __future__ import annotations

import json
import random
from datetime import date, timedelta
from pathlib import Path

# Python weekday(): Monday = 0 ... Sunday = 6
DEFAULT_WORK_DAYS = [0, 1, 2, 3, 4]  # Monday to Friday
DEFAULT_OT_HOURLY_RATE = 200.0  # PHP per hour. An outside-schedule day is this rate × 8 hours.
DEFAULT_HOLIDAY_DAY_RATE = 2.0  # 2 = double the per day fee on a holiday.

DEMO_PASSWORD = "demo1234"

# role: "admin" | "employee"
USERS = [
    {
        "id": "u-admin",
        "email": "admin@fsudopay.demo",
        "password": DEMO_PASSWORD,
        "name": "Hannah Reyes",
        "role": "admin",
        "employee_id": None,
    },
    {
        "id": "u-emp-1",
        "email": "employee@fsudopay.demo",
        "password": DEMO_PASSWORD,
        "name": "Miguel Santos",
        "role": "employee",
        "employee_id": "e-1",
    },
]

# per_day_fee is in PHP
EMPLOYEES = [
    {"id": "e-1", "name": "Miguel Santos", "position": "Frontend Developer", "per_day_fee": 1200.0},
    {"id": "e-2", "name": "Andrea Cruz", "position": "Backend Developer", "per_day_fee": 1350.0},
    {"id": "e-3", "name": "Paolo Mendoza", "position": "UI/UX Designer", "per_day_fee": 1100.0},
    {"id": "e-4", "name": "Camille Navarro", "position": "QA Engineer", "per_day_fee": 1000.0},
    {"id": "e-5", "name": "Joshua Ramos", "position": "Project Manager", "per_day_fee": 1500.0},
    {"id": "e-6", "name": "Bianca Villanueva", "position": "HR Associate", "per_day_fee": 950.0},
]


def month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def _months_back(today: date, count: int) -> list[date]:
    """First day of each of the last `count` months, oldest first."""
    result: list[date] = []
    y, m = today.year, today.month
    for _ in range(count):
        result.append(date(y, m, 1))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    return list(reversed(result))


def build_attendance(today: date | None = None) -> dict[str, set[date]]:
    """Deterministic attendance: employee_id -> set of dates worked.

    Mostly weekdays with a few absences, and the occasional Saturday or
    Sunday (which the payroll service treats as OT when the day is not part of
    the employee's work week).
    """
    today = today or date.today()
    attendance: dict[str, set[date]] = {}
    for emp in EMPLOYEES:
        rng = random.Random(emp["id"])  # same data every start
        worked: set[date] = set()
        for first in _months_back(today, 4):
            day = first
            while day.month == first.month and day <= today:
                wd = day.weekday()
                if wd < 5:
                    if rng.random() < 0.92:
                        worked.add(day)
                elif rng.random() < 0.12:
                    worked.add(day)
                day += timedelta(days=1)
        attendance[emp["id"]] = worked
    return attendance


def build_paid_status(today: date | None = None) -> dict[tuple[str, str], bool]:
    """(employee_id, 'YYYY-MM') -> paid. Older months paid, current month unpaid."""
    today = today or date.today()
    current = month_key(today)
    paid: dict[tuple[str, str], bool] = {}
    for emp in EMPLOYEES:
        for first in _months_back(today, 4):
            key = month_key(first)
            paid[(emp["id"], key)] = key != current
    # Make the previous month mixed so the admin view has something to click.
    prev = month_key(_months_back(today, 2)[0])
    paid[("e-3", prev)] = False
    paid[("e-5", prev)] = False
    return paid


def to_document(today: date | None = None) -> dict:
    """JSON-ready sample: accounts, employees, attendance, and payments."""
    today = today or date.today()
    attendance = build_attendance(today)
    paid = build_paid_status(today)
    payments: dict[str, dict[str, bool]] = {}
    for (employee_id, month), is_paid in paid.items():
        payments.setdefault(employee_id, {})[month] = is_paid
    return {
        "note": (
            "Local database for FSudoPay. The login page is already filled in "
            "with the admin account below. Both demo passwords are demo1234."
        ),
        "settings": {
            "ot_hourly_rate": DEFAULT_OT_HOURLY_RATE,
            "holiday_day_rate": DEFAULT_HOLIDAY_DAY_RATE,
            "holidays": [],
        },
        "users": USERS,
        "employees": [{**emp, "work_days": list(DEFAULT_WORK_DAYS)} for emp in EMPLOYEES],
        "attendance": {
            emp["id"]: sorted(d.isoformat() for d in attendance[emp["id"]]) for emp in EMPLOYEES
        },
        "payments": {emp["id"]: dict(sorted(payments[emp["id"]].items())) for emp in EMPLOYEES},
    }


def write_sample(path: Path, today: date | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(to_document(today), indent=2) + "\n", encoding="utf-8")
