"""Time-in window, 10:00 PM auto time-out, and after-hours OT hours."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

MANILA = timezone(timedelta(hours=8))
TIME_IN_OPENS = (7, 50)
TIME_IN_OPENS_MESSAGE = "Time in opens at 7:50 AM."
WORKDAY_ENDS = (17, 0)
TIME_OUT_CLOSES = (22, 0)
TIME_WINDOW_CLOSED_MESSAGE = "Time out is automatic at 10:00 PM."
FULL_DAY_HOURS = 8
LUNCH_HOURS = 1.0
LUNCH_START = (12, 0)
LUNCH_END = (13, 0)
LUNCH_AFTER_HOURS = 5.0


def now_manila(now: datetime | None = None) -> datetime:
    stamp = now or datetime.now(timezone.utc)
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp.astimezone(MANILA)


def time_in_too_early(now: datetime | None = None) -> bool:
    """True before 7:50 AM in the Philippines. Time in is closed until then."""
    local = now_manila(now)
    opens = local.replace(hour=TIME_IN_OPENS[0], minute=TIME_IN_OPENS[1], second=0, microsecond=0)
    return local < opens


def time_window_closed(now: datetime | None = None) -> bool:
    """True from 10:00 PM Manila. Time in and time out are closed; auto-out applies."""
    local = now_manila(now)
    closes = local.replace(hour=TIME_OUT_CLOSES[0], minute=TIME_OUT_CLOSES[1], second=0, microsecond=0)
    return local >= closes


def auto_out_at(work_date: date) -> datetime:
    return datetime(
        work_date.year,
        work_date.month,
        work_date.day,
        TIME_OUT_CLOSES[0],
        TIME_OUT_CLOSES[1],
        0,
        tzinfo=MANILA,
    )


def workday_end_at(work_date: date) -> datetime:
    return datetime(
        work_date.year,
        work_date.month,
        work_date.day,
        WORKDAY_ENDS[0],
        WORKDAY_ENDS[1],
        0,
        tzinfo=MANILA,
    )


def parse_punch_time(value: str) -> datetime:
    stamp = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=MANILA)
    return stamp.astimezone(MANILA)


def _as_date(work_date: date | str) -> date:
    if isinstance(work_date, date) and not isinstance(work_date, datetime):
        return work_date
    return date.fromisoformat(str(work_date)[:10])


def should_auto_out(work_date: date | str, now: datetime | None = None) -> bool:
    day = _as_date(work_date)
    local = now_manila(now)
    return day < local.date() or (day == local.date() and local >= auto_out_at(day))


def close_open_punch(row: dict | None, work_date: date | str, now: datetime | None = None) -> bool:
    """Stamp 10:00 PM when still timed in after closing. Returns True if the row changed."""
    if not row or not row.get("time_in") or row.get("time_out"):
        return False
    if not should_auto_out(work_date, now):
        return False
    stamp = auto_out_at(_as_date(work_date)).isoformat(timespec="seconds")
    breaks = row.get("breaks")
    if isinstance(breaks, list) and breaks:
        last = breaks[-1]
        if isinstance(last, dict) and last.get("start") and not last.get("end"):
            last["end"] = stamp
    row["time_out"] = stamp
    return True


def punch_complete(row: dict | None) -> bool:
    """A day is payable only after both time in and time out are saved."""
    return bool(row and row.get("time_in") and row.get("time_out"))


def punch_day_fee(punch: dict | None, fallback: float) -> float:
    """Rate locked on the punch, otherwise the employee's current daily fee."""
    if punch is not None:
        raw = punch.get("per_day_fee")
        try:
            value = float(raw)
            if value > 0:
                return value
        except (TypeError, ValueError):
            pass
    return float(fallback)


def lunch_window(work_date: date) -> tuple[datetime, datetime]:
    start = datetime(work_date.year, work_date.month, work_date.day, LUNCH_START[0], LUNCH_START[1], tzinfo=MANILA)
    end = datetime(work_date.year, work_date.month, work_date.day, LUNCH_END[0], LUNCH_END[1], tzinfo=MANILA)
    return start, end


def _overlap_seconds(start: datetime, end: datetime, other_start: datetime, other_end: datetime) -> float:
    return max(0.0, (min(end, other_end) - max(start, other_start)).total_seconds())


def interval_seconds(punch: dict, start: datetime, end: datetime) -> float:
    """On-duty seconds in [start, end], minus recorded breaks."""
    if end <= start:
        return 0.0
    seconds = (end - start).total_seconds()
    for item in punch.get("breaks") or []:
        if not isinstance(item, dict) or not item.get("start"):
            continue
        begin = parse_punch_time(str(item["start"]))
        stop = parse_punch_time(str(item["end"])) if item.get("end") else end
        overlap = _overlap_seconds(start, end, begin, stop)
        if overlap > 0:
            seconds -= overlap
    return max(0.0, seconds)


def _auto_lunch_seconds(punch: dict, inn: datetime, finish: datetime, work_date: date) -> float:
    clock_hours = (finish - inn).total_seconds() / 3600.0
    lunch0, lunch1 = lunch_window(work_date)
    spans_lunch = _overlap_seconds(inn, finish, lunch0, lunch1) > 0
    if not spans_lunch and clock_hours < LUNCH_AFTER_HOURS:
        return 0.0
    broken = 0.0
    for item in punch.get("breaks") or []:
        if not isinstance(item, dict) or not item.get("start"):
            continue
        begin = parse_punch_time(str(item["start"]))
        stop = parse_punch_time(str(item["end"])) if item.get("end") else finish
        broken += _overlap_seconds(max(inn, lunch0), min(finish, lunch1), begin, stop)
    return max(0.0, LUNCH_HOURS * 3600.0 - broken)


def regular_work_hours(punch: dict | None, work_date: date) -> float:
    """Paid regular hours before 5:00 PM, minus breaks and the 1-hour lunch, capped at 8."""
    if not punch_complete(punch):
        return 0.0
    assert punch is not None
    inn = parse_punch_time(str(punch["time_in"]))
    out = min(parse_punch_time(str(punch["time_out"])), auto_out_at(work_date))
    finish = min(out, workday_end_at(work_date))
    if finish <= inn:
        return 0.0
    on_duty = interval_seconds(punch, inn, finish)
    on_duty -= _auto_lunch_seconds(punch, inn, finish, work_date)
    return round(min(FULL_DAY_HOURS, max(0.0, on_duty / 3600.0)), 2)


def shift_hours(punch: dict | None, work_date: date) -> float:
    """Paid hours for the whole shift through 10:00 PM, minus breaks and lunch."""
    if not punch_complete(punch):
        return 0.0
    assert punch is not None
    inn = parse_punch_time(str(punch["time_in"]))
    finish = min(parse_punch_time(str(punch["time_out"])), auto_out_at(work_date))
    if finish <= inn:
        return 0.0
    on_duty = interval_seconds(punch, inn, finish)
    on_duty -= _auto_lunch_seconds(punch, inn, finish, work_date)
    return round(max(0.0, on_duty / 3600.0), 2)


def day_earnings(
    punch: dict | None,
    work_date: date,
    *,
    per_day_fee: float,
    ot_hourly_rate: float,
    rest_day: bool,
    holiday: bool = False,
    holiday_rate: float = 2.0,
) -> float | None:
    """Pay for one completed day. None until time out is saved."""
    if not punch_complete(punch):
        return None
    regular_h = regular_work_hours(punch, work_date)
    extra_h = extra_ot_hours(punch, work_date)
    if holiday:
        return round(regular_h / FULL_DAY_HOURS * per_day_fee * holiday_rate + extra_h * ot_hourly_rate, 2)
    if rest_day:
        return round(shift_hours(punch, work_date) * ot_hourly_rate, 2)
    return round(regular_h / FULL_DAY_HOURS * per_day_fee + extra_h * ot_hourly_rate, 2)


def extra_ot_hours(punch: dict | None, work_date: date) -> float:
    """Paid overtime hours after 5:00 PM, capped at 10:00 PM. Breaks in that window are unpaid."""
    if not punch or not punch.get("time_out"):
        return 0.0
    finish = min(parse_punch_time(str(punch["time_out"])), auto_out_at(work_date))
    start = workday_end_at(work_date)
    if punch.get("time_in"):
        start = max(start, parse_punch_time(str(punch["time_in"])))
    if finish <= start:
        return 0.0
    seconds = (finish - start).total_seconds()
    for item in punch.get("breaks") or []:
        if not isinstance(item, dict) or not item.get("start"):
            continue
        begin = parse_punch_time(str(item["start"]))
        end = parse_punch_time(str(item["end"])) if item.get("end") else finish
        overlap = (min(finish, end) - max(start, begin)).total_seconds()
        if overlap > 0:
            seconds -= overlap
    return round(max(0.0, seconds) / 3600.0, 2)
