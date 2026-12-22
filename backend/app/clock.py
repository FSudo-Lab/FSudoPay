"""Time-in window, 5:00 PM auto time-out, and approved after-hours OT hours."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

try:
    MANILA = ZoneInfo("Asia/Manila")
except ZoneInfoNotFoundError:
    MANILA = timezone(timedelta(hours=8))
TIME_IN_OPENS = (7, 50)
TIME_IN_OPENS_MESSAGE = "Time in opens at 7:50 AM."
WORKDAY_ENDS = (17, 0)
TIME_OUT_CLOSES = (22, 0)
OT_EARLIEST = (8, 0)
OT_LATEST_START = (21, 0)
OT_LATEST_END = (22, 0)
OT_MIN_MINUTES = 60
OT_REST_DAY_MAX_MINUTES = 8 * 60
OT_STEP_MINUTES = 30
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


def today_manila(now: datetime | None = None) -> date:
    """Today's calendar date in Philippine time (Asia/Manila)."""
    return now_manila(now).date()


def today_manila_iso(now: datetime | None = None) -> str:
    """Today's YYYY-MM-DD work date in Philippine time (Asia/Manila)."""
    return today_manila(now).isoformat()


def now_manila_iso(now: datetime | None = None) -> str:
    """Current ISO-8601 timestamp in Philippine time (Asia/Manila)."""
    return now_manila(now).isoformat(timespec="seconds")


def punch_date_mismatch(work_date: date | str, punch: dict | None) -> bool:
    """True when time_in converted to Asia/Manila falls on a different date than work_date."""
    if not punch or not punch.get("time_in"):
        return False
    return parse_punch_time(str(punch["time_in"])).date() != _as_date(work_date)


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


def regular_auto_out_at(work_date: date) -> datetime:
    """5:00 PM, when someone with no approved overtime is timed out."""
    return workday_end_at(work_date)


def approved_overtime_windows(work_date: date | str, requests: list[dict] | None) -> list[tuple[datetime, datetime]]:
    """Approved overtime hours that day, from 8:00 AM to 10:00 PM, merged.

    On a workday or holiday only the part after 5:00 PM is paid as overtime (`extra_ot_hours`).
    On a rest day the whole approved time is paid (`rest_day_hours`).
    """
    day = _as_date(work_date)
    floor = datetime(day.year, day.month, day.day, OT_EARLIEST[0], OT_EARLIEST[1], tzinfo=MANILA)
    ceiling = auto_out_at(day)
    key = day.isoformat()
    spans: list[tuple[datetime, datetime]] = []
    for item in requests or []:
        if str(item.get("type") or "") != "overtime" or str(item.get("status") or "") != "approved":
            continue
        for slot in item.get("schedule") or []:
            if not isinstance(slot, dict) or str(slot.get("work_date") or "")[:10] != key:
                continue
            end = _clock_on(day, slot.get("time_to"))
            if end is None:
                continue
            start = _clock_on(day, slot.get("time_from")) or floor
            start = max(start, floor)
            end = min(end, ceiling)
            if end > start:
                spans.append((start, end))
    spans.sort()
    merged: list[tuple[datetime, datetime]] = []
    for start, end in spans:
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def approved_overtime_close(
    work_date: date | str,
    requests: list[dict] | None,
    *,
    rest_day: bool = False,
) -> datetime:
    """5:00 PM on a workday (or later approved OT end); on a rest day, the approved OT end (never after 10:00 PM)."""
    day = _as_date(work_date)
    windows = approved_overtime_windows(day, requests)
    regular = regular_auto_out_at(day)
    if not windows:
        return regular
    if rest_day:
        return windows[-1][1]
    return max(windows[-1][1], regular)


def time_in_closed(work_date: date | str, now: datetime | None = None, close_at: datetime | None = None) -> bool:
    """True once the auto time-out for today has passed. A time in then would end before it starts."""
    day = _as_date(work_date)
    local = now_manila(now)
    deadline = close_at or regular_auto_out_at(day)
    return local.date() == day and local >= deadline


def _clock_on(day: date, value: object) -> datetime | None:
    parts = str(value or "").strip().split(":")
    if len(parts) < 2:
        return None
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError:
        return None
    if hour < 0 or hour > 23 or minute < 0 or minute > 59:
        return None
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=MANILA)


def should_auto_out(work_date: date | str, now: datetime | None = None, close_at: datetime | None = None) -> bool:
    day = _as_date(work_date)
    local = now_manila(now)
    deadline = close_at or regular_auto_out_at(day)
    return day < local.date() or (day == local.date() and local >= deadline)


def close_open_punch(
    row: dict | None,
    work_date: date | str,
    now: datetime | None = None,
    close_at: datetime | None = None,
) -> bool:
    """Stamp the auto time-out when still timed in after it, and flag it for HR review.

    The stamp is never earlier than the time in. Returns True if the row changed.
    """
    if not row or not row.get("time_in") or row.get("time_out"):
        return False
    day = _as_date(work_date)
    deadline = close_at or regular_auto_out_at(day)
    if not should_auto_out(work_date, now, deadline):
        return False
    if parse_punch_time(str(row["time_in"])) > deadline:
        deadline = parse_punch_time(str(row["time_in"]))
    stamp = deadline.isoformat(timespec="seconds")
    breaks = row.get("breaks")
    if isinstance(breaks, list) and breaks:
        last = breaks[-1]
        if isinstance(last, dict) and last.get("start") and not last.get("end"):
            last["end"] = stamp
    row["time_out"] = stamp
    row["needs_review"] = True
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
    ot_windows: list[tuple[datetime, datetime]] | None = None,
) -> float | None:
    """Pay for one completed day. None until time out is saved.

    Hours after 5:00 PM on a workday or holiday are paid only inside approved overtime (`ot_windows`).
    """
    if not punch_complete(punch):
        return None
    regular_h = regular_work_hours(punch, work_date)
    extra_h = extra_ot_hours(punch, work_date, ot_windows)
    if holiday:
        return round(regular_h / FULL_DAY_HOURS * per_day_fee * holiday_rate + extra_h * ot_hourly_rate, 2)
    if rest_day:
        return round(rest_day_hours(punch, work_date, ot_windows) * ot_hourly_rate, 2)
    return round(regular_h / FULL_DAY_HOURS * per_day_fee + extra_h * ot_hourly_rate, 2)


def payable_ot_windows(
    punch: dict | None,
    work_date: date,
    ot_windows: list[tuple[datetime, datetime]] | None,
) -> list[tuple[datetime, datetime]]:
    """The approved overtime that can be paid now.

    An automatic time-out is flagged `needs_review`. Until HR reviews it, the time out may be wrong,
    so nothing after 5:00 PM is paid that day.
    """
    windows = list(ot_windows or [])
    if not (punch or {}).get("needs_review"):
        return windows
    cutoff = workday_end_at(work_date)
    return [(start, min(end, cutoff)) for start, end in windows if min(end, cutoff) > start]


def rest_day_hours(
    punch: dict | None,
    work_date: date,
    ot_windows: list[tuple[datetime, datetime]] | None = None,
) -> float:
    """Paid hours on a rest day: only the time inside approved overtime, minus breaks and lunch.

    With no approved overtime that day, this is 0.
    """
    if not punch_complete(punch):
        return 0.0
    assert punch is not None
    windows = payable_ot_windows(punch, work_date, ot_windows)
    if not windows:
        return 0.0
    inn = parse_punch_time(str(punch["time_in"]))
    finish = min(parse_punch_time(str(punch["time_out"])), auto_out_at(work_date))
    if finish <= inn:
        return 0.0
    lunch0, lunch1 = lunch_window(work_date)
    takes_lunch = _auto_lunch_seconds(punch, inn, finish, work_date) > 0
    seconds = 0.0
    for window_start, window_end in windows:
        start, end = max(inn, window_start), min(finish, window_end)
        seconds += interval_seconds(punch, start, end)
        if takes_lunch:
            seconds -= interval_seconds(punch, max(start, lunch0), min(end, lunch1))
    return round(max(0.0, seconds) / 3600.0, 2)


def extra_ot_hours(
    punch: dict | None,
    work_date: date,
    ot_windows: list[tuple[datetime, datetime]] | None = None,
) -> float:
    """Paid overtime hours after 5:00 PM, only inside approved overtime, capped at 10:00 PM.

    Breaks in that time are unpaid. With no approved overtime that day, this is 0.
    While the day still needs HR review, hours after 5:00 PM are not paid.
    """
    ot_windows = payable_ot_windows(punch, work_date, ot_windows)
    if not punch or not punch.get("time_out") or not ot_windows:
        return 0.0
    finish = min(parse_punch_time(str(punch["time_out"])), auto_out_at(work_date))
    start = workday_end_at(work_date)
    if punch.get("time_in"):
        start = max(start, parse_punch_time(str(punch["time_in"])))
    seconds = 0.0
    for window_start, window_end in ot_windows:
        seconds += interval_seconds(punch, max(start, window_start), min(finish, window_end))
    return round(max(0.0, seconds) / 3600.0, 2)


def correct_time_out(row: dict | None, work_date: date | str, value: str) -> str | None:
    """HR sets the real time out (HH:MM, Philippine time) on one day.

    Breaks after the new time out are trimmed and the review flag is cleared.
    Returns an error message, or None when the row was changed.
    """
    if not row or not row.get("time_in"):
        return "This day has no time in to correct."
    if not row.get("time_out"):
        return "This person is still timed in. Correct the time out after it is saved."
    day = _as_date(work_date)
    stamp = _clock_on(day, value)
    if stamp is None:
        return "Enter the time out as HH:MM."
    if stamp > auto_out_at(day):
        return "Time out cannot be later than 10:00 PM."
    if stamp <= parse_punch_time(str(row["time_in"])):
        return "Time out must be after the time in."
    text = stamp.isoformat(timespec="seconds")
    breaks = []
    for item in row.get("breaks") or []:
        if not isinstance(item, dict) or not item.get("start"):
            continue
        if parse_punch_time(str(item["start"])) >= stamp:
            continue
        end = item.get("end")
        if not end or parse_punch_time(str(end)) > stamp:
            end = text
        breaks.append({"start": str(item["start"]), "end": str(end)})
    row["time_out"] = text
    row["breaks"] = breaks
    row["needs_review"] = False
    return None


def _parse_hhmm(value: object) -> tuple[int, int] | None:
    parts = str(value or "").strip().split(":")
    if len(parts) < 2:
        return None
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError:
        return None
    if hour < 0 or hour > 23 or minute < 0 or minute > 59:
        return None
    return hour, minute


def format_time_12h(value: str) -> str:
    parsed = _parse_hhmm(value)
    if parsed is None:
        return str(value or "")
    hour, minute = parsed
    period = "AM" if hour < 12 else "PM"
    h12 = hour % 12 or 12
    return f"{h12}:{minute:02d} {period}"


def format_overtime_window(time_from: str = "", time_to: str = "", day_length: str = "") -> str:
    if str(time_from or "").strip() and str(time_to or "").strip():
        return f"{format_time_12h(time_from)} to {format_time_12h(time_to)}"
    if str(day_length or "").strip() == "half":
        return "Half day"
    return "Whole day"


def shift_end_minutes(employee: dict | None) -> int:
    if employee:
        parsed = _parse_hhmm(employee.get("shift_end"))
        if parsed is not None:
            return parsed[0] * 60 + parsed[1]
    return WORKDAY_ENDS[0] * 60 + WORKDAY_ENDS[1]


def shift_end_hhmm(employee: dict | None) -> str:
    total = shift_end_minutes(employee)
    return f"{total // 60:02d}:{total % 60:02d}"


def format_request_overtime_windows(schedule: list[dict] | None) -> str:
    """Format an employee overtime request's schedule entries in 12-hour format."""
    rows = [
        item for item in (schedule or [])
        if isinstance(item, dict) and str(item.get("time_from") or "").strip() and str(item.get("time_to") or "").strip()
    ]
    if not rows:
        return ""
    if len(rows) == 1:
        return format_overtime_window(rows[0]["time_from"], rows[0]["time_to"])
    return ", ".join(
        f"{str(item.get('work_date') or '')[:10]}: {format_overtime_window(item['time_from'], item['time_to'])}"
        for item in rows
    )


def validate_overtime_times(
    time_from: str,
    time_to: str,
    *,
    rest_day: bool,
    shift_end_min: int | None = None,
) -> tuple[str, str] | str:
    """Validate overtime From/To times. Returns normalized (HH:MM, HH:MM) or an error message."""
    start_parts = _parse_hhmm(time_from)
    end_parts = _parse_hhmm(time_to)
    if start_parts is None or end_parts is None:
        return "Times must look like HH:MM."
    start_min = start_parts[0] * 60 + start_parts[1]
    end_min = end_parts[0] * 60 + end_parts[1]
    earliest = OT_EARLIEST[0] * 60 + OT_EARLIEST[1]
    latest_end = OT_LATEST_END[0] * 60 + OT_LATEST_END[1]
    if start_min < earliest or start_min > latest_end or end_min < earliest or end_min > latest_end:
        return "Overtime times must be between 8:00 AM and 10:00 PM."
    if start_min % OT_STEP_MINUTES != 0 or end_min % OT_STEP_MINUTES != 0:
        return "Overtime times must be in 30-minute steps."
    if end_min <= start_min:
        return "The end time has to be after the start time."
    if end_min - start_min < OT_MIN_MINUTES:
        return "Overtime must be at least 1 hour long."
    if not rest_day:
        min_start = shift_end_min if shift_end_min is not None else WORKDAY_ENDS[0] * 60 + WORKDAY_ENDS[1]
        if start_min < min_start:
            label = format_time_12h(f"{min_start // 60:02d}:{min_start % 60:02d}")
            return f"Overtime on a work day cannot start before the shift ends ({label})."
    elif end_min - start_min > OT_REST_DAY_MAX_MINUTES:
        return "Rest-day overtime can be at most 8 hours."
    return (
        f"{start_parts[0]:02d}:{start_parts[1]:02d}",
        f"{end_parts[0]:02d}:{end_parts[1]:02d}",
    )
