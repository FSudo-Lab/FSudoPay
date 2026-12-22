from __future__ import annotations

import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

NEW_PASSWORD_HINT = (
    "Use at least 8 characters with 1 number, 1 special character, "
    "1 capital letter, and 1 lowercase letter."
)


def strong_password(value: str) -> str:
    if (
        len(value) < 8
        or not re.search(r"[A-Z]", value)
        or not re.search(r"[a-z]", value)
        or not re.search(r"\d", value)
        or not re.search(r"[^A-Za-z0-9]", value)
    ):
        raise ValueError(NEW_PASSWORD_HINT)
    return value


StrongPassword = Annotated[str, Field(min_length=8, max_length=80), AfterValidator(strong_password)]


class LoginRequest(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: str
    employee_id: str | None = None
    position: str = ""
    location: str = ""
    phone: str = ""
    photo: str = ""
    joined_at: str = ""
    must_change_password: bool = False
    must_complete_profile: bool = False


class LoginResponse(BaseModel):
    token: str
    user: UserOut


class BreakSpan(BaseModel):
    start: str
    end: str | None = None


class EmployeeOut(BaseModel):
    id: str
    name: str
    position: str
    department: str
    email: str
    location: str = ""
    phone: str = ""
    per_day_fee: float
    work_days: list[int]  # Monday = 0 ... Sunday = 6
    shift_end: str = "17:00"
    created_at: str = ""
    clock_status: str = "out"  # "in" while timed in today, otherwise "out"
    time_in: str | None = None
    time_out: str | None = None
    breaks: list[BreakSpan] = Field(default_factory=list)
    photo: str = ""
    invite_sent: bool | None = None
    deleted_at: str = ""
    inactive_reason: str = ""
    inactive_notes: str = ""
    status: str = "active"
    role: str = "employee"


class PhotoUpdate(BaseModel):
    photo: str = Field(max_length=200000)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=80)
    new_password: StrongPassword


class OtpCode(BaseModel):
    code: str = Field(min_length=4, max_length=8)


class OtpPasswordReset(BaseModel):
    code: str = Field(min_length=4, max_length=8)
    new_password: StrongPassword


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=3, max_length=120)


class ForgotOtpVerify(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    code: str = Field(min_length=4, max_length=8)


class ForgotOtpReset(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    code: str = Field(min_length=4, max_length=8)
    new_password: StrongPassword


class PasswordResetComplete(BaseModel):
    new_password: StrongPassword
    access_token: str | None = None
    token: str | None = None


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=120)
    location: str = Field(default="", max_length=160)
    phone: str | None = Field(default=None, max_length=40)


class TimePunch(BaseModel):
    clock_status: str
    time_in: str | None = None
    time_out: str | None = None
    on_break: bool = False
    on_leave: bool = False
    breaks: list[BreakSpan] = Field(default_factory=list)
    earnings: float | None = None
    needs_review: bool = False


class TimeLog(TimePunch):
    work_date: str


class AttendanceRow(TimeLog):
    employee_id: str
    name: str
    position: str = ""


class TimeOutCorrection(BaseModel):
    time_out: str = Field(pattern=r"^\d{2}:\d{2}$")


class JobRoleOut(BaseModel):
    id: str
    title: str
    per_day_fee: float
    work_days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])
    employee_count: int = 0


class JobRoleCreate(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    per_day_fee: float = Field(gt=0, le=100000)
    work_days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])


class JobRoleUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=80)
    per_day_fee: float | None = Field(default=None, gt=0, le=100000)
    work_days: list[int] | None = None


class EmployeeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    position: str = Field(min_length=1, max_length=80)
    department: str = Field(default="", max_length=80)
    per_day_fee: float = Field(gt=0, le=100000)
    email: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=4, max_length=80)
    work_days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])


class EmployeeUpdate(BaseModel):
    per_day_fee: float | None = Field(default=None, gt=0, le=100000)
    work_days: list[int] | None = None
    position: str | None = Field(default=None, min_length=1, max_length=80)
    department: str | None = Field(default=None, min_length=1, max_length=80)


class EmployeeInactive(BaseModel):
    reason: str = Field(min_length=1, max_length=80)
    notes: str = Field(default="", max_length=500)


class PaidUpdate(BaseModel):
    paid: bool
    period: str | None = None


class TotalUpdate(BaseModel):
    total_salary: float = Field(gt=0, le=10_000_000)
    period: str | None = None


class RequestHours(BaseModel):
    work_date: str
    time_from: str = ""
    time_to: str = ""
    period: str = ""


class EmployeeRequestOut(BaseModel):
    id: str
    employee_id: str
    name: str
    type: str
    start_date: str
    end_date: str
    reason: str = ""
    status: str
    decision_note: str = ""
    attachment_name: str = ""
    attachment_data: str = ""
    schedule: list[RequestHours] = Field(default_factory=list)
    created_at: str
    decided_at: str = ""


class EmployeeRequestCreate(BaseModel):
    type: str = Field(min_length=1, max_length=20)
    start_date: str
    end_date: str
    reason: str = Field(min_length=1, max_length=500)
    attachment_name: str = Field(default="", max_length=200)
    attachment_data: str = Field(default="", max_length=7_000_000)
    schedule: list[RequestHours] = Field(default_factory=list)


class EmployeeRequestStatusUpdate(BaseModel):
    status: str
    decision_note: str = Field(default="", max_length=200)


class HrOvertimeOut(BaseModel):
    id: str
    employee_id: str
    name: str
    work_date: str
    day_length: str = ""
    time_from: str = ""
    time_to: str = ""
    reason: str
    status: str = "pending"
    decision_note: str = ""
    created_at: str
    decided_at: str = ""
    # True when work_date is a company holiday, which pays double.
    holiday: bool = False


class HrOvertimeStatusUpdate(BaseModel):
    status: str
    decision_note: str = Field(default="", max_length=200)


class HrOvertimeCreate(BaseModel):
    employee_ids: list[str] = Field(min_length=1)
    work_date: str
    time_from: str = ""
    time_to: str = ""
    day_length: str = ""
    reason: str = Field(min_length=1, max_length=500)


class HrOvertimeBatch(BaseModel):
    created: list[HrOvertimeOut]
    skipped: list[str] = Field(default_factory=list)


class PaydayScheduleEntry(BaseModel):
    frequency: str
    effective_from: str


class SettingsOut(BaseModel):
    ot_hourly_rate: float
    holiday_day_rate: float
    holidays: list[str]
    company_name: str
    payday_frequency: str | None = None
    payday_effective_from: str | None = None
    payday_history: list[PaydayScheduleEntry] = Field(default_factory=list)


class SettingsUpdate(BaseModel):
    ot_hourly_rate: float | None = Field(default=None, gt=0, le=10000)
    holidays: list[str] | None = None
    company_name: str | None = Field(default=None, min_length=1, max_length=80)
    payday_frequency: str | None = None


class NotificationOut(BaseModel):
    id: str
    title: str
    message: str
    kind: str
    created_at: str
    read: bool


class AuditOut(BaseModel):
    id: str
    created_at: str
    actor_id: str
    actor_name: str
    actor_role: str
    action: str
    summary: str
    target_type: str
    target_id: str
    target_label: str
    subject_employee_id: str = ""
    subject_name: str = ""
    before: dict | None = None
    after: dict | None = None


class PayrollRow(BaseModel):
    employee_id: str
    name: str
    position: str
    month: str
    per_day_fee: float
    ot_hourly_rate: float
    ot_hours: int
    holiday_day_rate: float
    regular_days: int
    regular_hours: float = 0
    worked_hours: float = 0
    ot_days: int
    holiday_days: int
    days_worked: int
    regular_pay: float
    ot_pay: float
    extra_ot_hours: float = 0
    extra_ot_pay: float = 0
    holiday_pay: float
    total_salary: float
    paid: bool
    # A month can be paid more than once. total_salary is the whole month;
    # balance is what is still unpaid and payouts are the payments already made.
    paid_total: float = 0
    unpaid_total: float = 0
    last_paid_at: str | None = None
    balance: "PayrollPart | None" = None
    payouts: list["PayrollPayout"] = Field(default_factory=list)


class PayrollDay(BaseModel):
    work_date: str
    kind: str
    time_in: str | None = None
    time_out: str | None = None
    breaks: list[BreakSpan] = Field(default_factory=list)
    earnings: float | None = None
    needs_review: bool = False


class PayrollPart(BaseModel):
    """Pay for some of a month's days: the unpaid balance, or one payout."""

    per_day_fee: float = 0
    ot_hourly_rate: float = 0
    regular_days: int = 0
    regular_hours: float = 0
    worked_hours: float = 0
    ot_days: int = 0
    holiday_days: int = 0
    days_worked: int = 0
    regular_pay: float = 0
    ot_pay: float = 0
    extra_ot_hours: float = 0
    extra_ot_pay: float = 0
    holiday_pay: float = 0
    total_salary: float = 0
    regular_dates: list[str] = Field(default_factory=list)
    ot_dates: list[str] = Field(default_factory=list)
    holiday_dates: list[str] = Field(default_factory=list)
    days: list[PayrollDay] = Field(default_factory=list)
    override_dropped: bool = False


class PayrollPayout(PayrollPart):
    id: str
    # None for a month marked paid before payouts were recorded.
    paid_at: str | None = None
    period_key: str = ""
    period_label: str = ""
    period_start: str | None = None
    period_end: str | None = None


class PayPeriodOut(BaseModel):
    key: str
    month: str
    start_date: str
    end_date: str
    payday: str
    payday_label: str
    label: str
    frequency: str | None = None
    due_status: str
    started: bool
    ended: bool


class OlderUnpaidPeriod(BaseModel):
    period_key: str
    month: str
    label: str
    start_date: str
    end_date: str
    payday: str
    due_status: str
    unpaid_count: int
    unpaid_total: float


class NextPaydayOut(BaseModel):
    configured: bool
    frequency: str | None = None
    effective_from: str | None = None
    period_key: str
    period_label: str
    start_date: str
    end_date: str
    payday: str
    payday_label: str
    due_status: str
    unpaid_total: float
    unpaid_days: int


PayrollRow.model_rebuild()


class PayrollDetail(PayrollRow):
    regular_dates: list[str]
    ot_dates: list[str]
    holiday_dates: list[str]
    work_days: list[int]
    shift_end: str = "17:00"
    days: list[PayrollDay] = Field(default_factory=list)


class PayrollEmployeeDetail(PayrollDetail):
    department: str = ""
    email: str = ""


class PayrollSummary(BaseModel):
    month: str
    total_payroll: float
    total_paid: float
    total_unpaid: float
    employee_count: int
    paid_count: int
    rows: list[PayrollRow]
    period_key: str = ""
    period_label: str = ""
    period_start: str | None = None
    period_end: str | None = None
    payday: str | None = None
    due_status: str = ""
    period_started: bool = True
    period_ended: bool = True
    periods: list[PayPeriodOut] = Field(default_factory=list)
    older_unpaid: list[OlderUnpaidPeriod] = Field(default_factory=list)
