from __future__ import annotations

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: str
    employee_id: str | None = None


class LoginResponse(BaseModel):
    token: str
    user: UserOut


class EmployeeOut(BaseModel):
    id: str
    name: str
    position: str
    per_day_fee: float
    work_days: list[int]  # Monday = 0 ... Sunday = 6


class EmployeeUpdate(BaseModel):
    per_day_fee: float | None = Field(default=None, gt=0, le=100000)
    work_days: list[int] | None = None


class PaidUpdate(BaseModel):
    paid: bool


class SettingsOut(BaseModel):
    ot_multiplier: float


class SettingsUpdate(BaseModel):
    ot_multiplier: float = Field(ge=1.0, le=5.0)


class PayrollRow(BaseModel):
    employee_id: str
    name: str
    position: str
    month: str
    per_day_fee: float
    ot_multiplier: float
    regular_days: int
    ot_days: int
    days_worked: int
    regular_pay: float
    ot_pay: float
    total_salary: float
    paid: bool


class PayrollDetail(PayrollRow):
    regular_dates: list[str]
    ot_dates: list[str]
    work_days: list[int]


class PayrollSummary(BaseModel):
    month: str
    total_payroll: float
    total_paid: float
    total_unpaid: float
    employee_count: int
    paid_count: int
    rows: list[PayrollRow]
