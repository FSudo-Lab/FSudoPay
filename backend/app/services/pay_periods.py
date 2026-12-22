"""Pay period calculation and payday schedule helpers (Asia/Manila)."""

from __future__ import annotations

import calendar
import re
from datetime import date

from ..clock import today_manila

PAYDAY_FREQUENCIES = ("15", "30")
PAYDAY_30_LEGAL_NOTE = (
    "Philippine law generally requires pay at least twice a month, no more than 16 days apart. "
    "Check with your accountant before using this."
)

_PERIOD_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])(?:-p([12]))?$")


def next_month_first(today: date | None = None) -> date:
    """First day of the calendar month after `today` (in Philippine time when omitted)."""
    ref = today or today_manila()
    if ref.month == 12:
        return date(ref.year + 1, 1, 1)
    return date(ref.year, ref.month + 1, 1)


def normalize_history(
    history: list[dict] | None,
    frequency: str | None = None,
    effective_from: str | None = None,
) -> list[dict]:
    """Return sorted, deduplicated payday history entries: [{'frequency': '15'|'30', 'effective_from': 'YYYY-MM-DD'}]."""
    by_start: dict[str, str] = {}
    for entry in history or []:
        if not isinstance(entry, dict):
            continue
        freq = str(entry.get("frequency") or "").strip()
        eff = str(entry.get("effective_from") or "").strip()[:10]
        if freq in PAYDAY_FREQUENCIES and _is_iso_date(eff):
            by_start[eff] = freq
    if frequency in PAYDAY_FREQUENCIES and effective_from and _is_iso_date(str(effective_from)[:10]):
        by_start.setdefault(str(effective_from)[:10], str(frequency))
    return [{"frequency": by_start[eff], "effective_from": eff} for eff in sorted(by_start)]


def record_schedule_change(
    history: list[dict] | None,
    frequency: str,
    today: date | None = None,
) -> tuple[list[dict], date]:
    """Append or replace the next-month schedule entry and return (new_history, effective_from)."""
    eff = next_month_first(today)
    eff_iso = eff.isoformat()
    entries = {item["effective_from"]: item["frequency"] for item in normalize_history(history)}
    entries[eff_iso] = frequency
    cleaned = [{"frequency": entries[key], "effective_from": key} for key in sorted(entries)]
    return cleaned, eff


def frequency_for_month(month: str, history: list[dict] | None) -> str | None:
    """Active payday frequency ('15' or '30') for `YYYY-MM`, or None if before any saved setting."""
    year, num = _split_month(month)
    month_start = date(year, num, 1).isoformat()
    active: str | None = None
    for entry in normalize_history(history):
        if entry["effective_from"] <= month_start:
            active = entry["frequency"]
        else:
            break
    return active


def periods_for_month(month: str, history: list[dict] | None, today: date | None = None) -> list[dict]:
    """All pay periods inside `YYYY-MM`, ordered chronologically."""
    ref = today or today_manila()
    year, num = _split_month(month)
    last_day = calendar.monthrange(year, num)[1]
    next_first = next_month_first(date(year, num, 1))
    freq = frequency_for_month(month, history)
    if freq == "15":
        return [
            _build_period(
                key=f"{month}-p1",
                month=month,
                start=date(year, num, 1),
                end=date(year, num, 15),
                payday=date(year, num, 16),
                frequency="15",
                today=ref,
            ),
            _build_period(
                key=f"{month}-p2",
                month=month,
                start=date(year, num, 16),
                end=date(year, num, last_day),
                payday=next_first,
                frequency="15",
                today=ref,
            ),
        ]
    return [
        _build_period(
            key=month,
            month=month,
            start=date(year, num, 1),
            end=date(year, num, last_day),
            payday=next_first,
            frequency=freq,
            today=ref,
        )
    ]


def resolve_period(period_key: str, history: list[dict] | None, today: date | None = None) -> dict | None:
    """Resolve a period key (`YYYY-MM`, `YYYY-MM-p1`, or `YYYY-MM-p2`) to its period descriptor."""
    match = _PERIOD_RE.match(str(period_key or "").strip())
    if not match:
        return None
    year, num, part = int(match.group(1)), int(match.group(2)), match.group(3)
    month = f"{year:04d}-{num:02d}"
    for item in periods_for_month(month, history, today):
        if item["key"] == period_key:
            return item
    # Allow explicit monthly lookup even on a 15-day month if someone asks for YYYY-MM directly
    if part is None:
        ref = today or today_manila()
        last_day = calendar.monthrange(year, num)[1]
        return _build_period(
            key=month,
            month=month,
            start=date(year, num, 1),
            end=date(year, num, last_day),
            payday=next_month_first(date(year, num, 1)),
            frequency=frequency_for_month(month, history),
            today=ref,
        )
    return None


def period_for_date(day: date, history: list[dict] | None, today: date | None = None) -> dict:
    """Return the pay period containing `day`."""
    month = f"{day.year:04d}-{day.month:02d}"
    for item in periods_for_month(month, history, today):
        if item["start_date"] <= day.isoformat() <= item["end_date"]:
            return item
    return periods_for_month(month, history, today)[0]


def preview_next_schedule(frequency: str, today: date | None = None) -> dict:
    """Preview start date, first period, and first payday for saving `frequency` today."""
    eff = next_month_first(today)
    month = f"{eff.year:04d}-{eff.month:02d}"
    first = periods_for_month(month, [{"frequency": frequency, "effective_from": eff.isoformat()}], today)[0]
    return {
        "frequency": frequency,
        "effective_from": eff.isoformat(),
        "first_period_key": first["key"],
        "first_period_label": first["label"],
        "first_payday": first["payday"],
        "first_payday_label": format_date_long(date.fromisoformat(first["payday"])),
    }


def due_status_for(payday: date, today: date | None = None) -> str:
    ref = today or today_manila()
    if ref < payday:
        return "upcoming"
    if ref == payday:
        return "due"
    return "overdue"


def format_period_label(start: date, end: date, configured: bool) -> str:
    if not configured:
        return start.strftime("%B %Y")
    month_name = start.strftime("%B")
    return f"{month_name} {start.day}–{end.day}, {start.year}"


def format_date_long(day: date) -> str:
    return f"{day.strftime('%B')} {day.day}, {day.year}"


def _build_period(
    *,
    key: str,
    month: str,
    start: date,
    end: date,
    payday: date,
    frequency: str | None,
    today: date,
) -> dict:
    configured = frequency in PAYDAY_FREQUENCIES
    return {
        "key": key,
        "month": month,
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "payday": payday.isoformat(),
        "payday_label": format_date_long(payday),
        "label": format_period_label(start, end, configured),
        "frequency": frequency,
        "due_status": due_status_for(payday, today),
        "started": today >= start,
        "ended": today > end,
    }


def _split_month(month: str) -> tuple[int, int]:
    year, num = month.split("-")
    return int(year), int(num)


def _is_iso_date(value: str) -> bool:
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False
