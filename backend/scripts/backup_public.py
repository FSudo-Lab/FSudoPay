"""Dump public tables to JSON via the API (no pg_dump)."""

from __future__ import annotations

import json
import os
from datetime import date, datetime
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")

TABLES = [
    "attendance",
    "company_settings",
    "employee_requests",
    "employees",
    "holidays",
    "hr_overtime_requests",
    "job_roles",
    "leaves",
    "notifications",
    "payments",
    "profiles",
    "report_lines",
    "reports",
    "staff_attendance",
]


def json_ok(value):
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def main() -> None:
    url = os.environ.get("SUPABASE_URL", "").strip()
    secret = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    if not url or not secret:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SECRET_KEY in backend/.env")

    client = create_client(url, secret)
    dump: dict[str, list] = {}
    for name in TABLES:
        try:
            rows = client.table(name).select("*").execute().data or []
            dump[name] = [{key: json_ok(val) for key, val in row.items()} for row in rows]
            print(f"{name}: {len(rows)} rows")
        except Exception as exc:
            dump[name] = []
            print(f"{name}: skipped ({exc})")

    out = Path.home() / "Downloads" / "fsudopay-backup.json"
    out.write_text(json.dumps(dump, indent=2, default=str) + "\n", encoding="utf-8")
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
