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
        "position": "HR",
        "location": "",
        "created_at": "2026-08-01T09:00:00",
    },
    {
        "id": "u-emp-1",
        "email": "employee@fsudopay.demo",
        "password": DEMO_PASSWORD,
        "name": "Miguel Santos",
        "role": "employee",
        "employee_id": "e-1",
        "position": "Frontend Developer",
        "location": "",
    },
]

# per_day_fee is in PHP
EMPLOYEES = [
    {"id": "e-1", "name": "Miguel Santos", "position": "Frontend Developer", "department": "IT Department", "per_day_fee": 1200.0, "created_at": "2026-08-03T09:00:00"},
    {"id": "e-2", "name": "Andrea Cruz", "position": "Backend Developer", "department": "IT Department", "per_day_fee": 1350.0, "created_at": "2026-08-10T09:00:00"},
    {"id": "e-3", "name": "Paolo Mendoza", "position": "UI/UX Designer", "department": "Design Department", "per_day_fee": 1100.0, "created_at": "2026-08-20T09:00:00"},
    {"id": "e-4", "name": "Camille Navarro", "position": "QA Engineer", "department": "IT Department", "per_day_fee": 1000.0, "created_at": "2026-09-14T09:00:00"},
    {"id": "e-5", "name": "Joshua Ramos", "position": "Project Manager", "department": "Project Management", "per_day_fee": 1500.0, "created_at": "2026-10-06T09:00:00"},
    {"id": "e-6", "name": "Bianca Villanueva", "position": "HR Associate", "department": "HR", "per_day_fee": 950.0, "created_at": "2026-11-24T09:15:00"},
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
            "company_name": "FSudoLab",
        },
        "notifications": [
            {
                "id": "n-1",
                "title": "New employee added",
                "message": "Bianca Villanueva was added as HR Associate.",
                "kind": "employee",
                "created_at": "2026-11-24T09:15:00",
                "read": False,
            },
            {
                "id": "n-2",
                "title": "November payroll is unpaid",
                "message": "6 employees are still unpaid for November 2026.",
                "kind": "payroll",
                "created_at": "2026-11-25T08:00:00",
                "read": False,
            },
            {
                "id": "n-3",
                "title": "Employee updated",
                "message": "Miguel Santos remains a Frontend Developer at ₱1,200.00 per day.",
                "kind": "employee",
                "created_at": "2026-11-18T14:20:00",
                "read": True,
            },
            {
                "id": "n-4",
                "title": "Holiday pay saved",
                "message": "Holiday pay stays at 2 × the daily fee.",
                "kind": "settings",
                "created_at": "2026-11-10T11:00:00",
                "read": True,
            },
        ],
        "reports": [
            {
                "id": "r-1",
                "title": "November 2026 payroll",
                "period": "November 2026",
                "summary": "Total payroll for the month, split into paid and unpaid.",
                "lines": [
                    {"label": "Total payroll", "value": "₱123,550.00"},
                    {"label": "Paid", "value": "₱0.00"},
                    {"label": "Unpaid", "value": "₱123,550.00"},
                    {"label": "Employees paid", "value": "0 / 6"},
                ],
            },
            {
                "id": "r-2",
                "title": "Unpaid employees",
                "period": "November 2026",
                "summary": "Everyone on the November payroll is still unpaid.",
                "lines": [
                    {"label": "Miguel Santos", "value": "₱20,400.00"},
                    {"label": "Andrea Cruz", "value": "₱21,600.00"},
                    {"label": "Paolo Mendoza", "value": "₱21,900.00"},
                    {"label": "Camille Navarro", "value": "₱18,000.00"},
                    {"label": "Joshua Ramos", "value": "₱25,500.00"},
                    {"label": "Bianca Villanueva", "value": "₱16,150.00"},
                ],
            },
            {
                "id": "r-3",
                "title": "Overtime days",
                "period": "November 2026",
                "summary": "Days worked outside an employee's schedule.",
                "lines": [
                    {"label": "Paolo Mendoza", "value": "2 overtime days"},
                    {"label": "Everyone else", "value": "0 overtime days"},
                ],
            },
            {
                "id": "r-4",
                "title": "Employees by job",
                "period": "Current list",
                "summary": "One person in each job.",
                "lines": [
                    {"label": "Frontend Developer", "value": "1"},
                    {"label": "Backend Developer", "value": "1"},
                    {"label": "UI/UX Designer", "value": "1"},
                    {"label": "QA Engineer", "value": "1"},
                    {"label": "Project Manager", "value": "1"},
                    {"label": "HR Associate", "value": "1"},
                ],
            },
        ],
        "leaves": [
            {
                "id": "l-1",
                "employee_id": "e-4",
                "type": "sick",
                "start_date": "2026-11-27",
                "end_date": "2026-11-28",
                "note": "Fever",
                "status": "pending",
                "decision_note": "",
                "created_at": "2026-11-26T08:30:00",
            },
            {
                "id": "l-2",
                "employee_id": "e-5",
                "type": "vacation",
                "start_date": "2026-12-15",
                "end_date": "2026-12-16",
                "note": "Year-end leave",
                "status": "approved",
                "decision_note": "Enjoy the break.",
                "created_at": "2026-11-20T10:00:00",
            },
            {
                "id": "l-3",
                "employee_id": "e-1",
                "type": "vacation",
                "start_date": "2026-12-22",
                "end_date": "2026-12-24",
                "note": "Going home to the province",
                "status": "pending",
                "decision_note": "",
                "created_at": "2026-11-25T09:00:00",
            },
            {
                "id": "l-4",
                "employee_id": "e-2",
                "type": "sick",
                "start_date": "2026-11-12",
                "end_date": "2026-11-13",
                "note": "Migraine",
                "status": "approved",
                "decision_note": "Approved. Rest well.",
                "created_at": "2026-11-11T08:10:00",
            },
            {
                "id": "l-5",
                "employee_id": "e-3",
                "type": "emergency",
                "start_date": "2026-11-30",
                "end_date": "2026-11-30",
                "note": "Family emergency",
                "status": "pending",
                "decision_note": "",
                "created_at": "2026-11-26T07:45:00",
            },
            {
                "id": "l-6",
                "employee_id": "e-6",
                "type": "vacation",
                "start_date": "2026-12-29",
                "end_date": "2026-12-30",
                "note": "Holiday with family",
                "status": "pending",
                "decision_note": "",
                "created_at": "2026-11-25T14:20:00",
            },
        ],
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
