"""Transactional email through Brevo. Used after HR adds or updates an employee."""

from __future__ import annotations

import base64
import html
import os
from pathlib import Path

import httpx

_WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
_BREVO = "https://api.brevo.com/v3"
_sender: tuple[str, str] | None = None


def _load_env() -> None:
    if os.environ.get("FSUDOPAY_DATA"):
        return
    from dotenv import load_dotenv

    root = Path(__file__).resolve().parents[3]
    load_dotenv(root / "backend" / ".env")
    load_dotenv(root / "frontend" / ".env.local")


def _api_key() -> str:
    _load_env()
    return os.environ.get("BREVO_API_KEY", "").strip()


def _login_url() -> str:
    configured = os.environ.get("APP_URL", "").strip()
    if not configured:
        origins = os.environ.get("CORS_ORIGINS", "http://localhost:3000")
        configured = origins.split(",")[0].strip()
    return configured.rstrip("/") + "/login"


def _work_week(work_days: list[int]) -> str:
    days = sorted({day for day in work_days if 0 <= day <= 6})
    if not days:
        return "None"
    contiguous = all(days[i] == days[i - 1] + 1 for i in range(1, len(days)))
    if contiguous and len(days) > 2:
        return f"{_WEEKDAY[days[0]]} to {_WEEKDAY[days[-1]]}"
    return ", ".join(_WEEKDAY[day] for day in days)


_MARK_PATH = Path(__file__).resolve().parents[3] / "frontend" / "app" / "icon.png"
_MARK_CID = "fsudopay-mark.png"


def _mark_png() -> bytes | None:
    if not _MARK_PATH.is_file():
        return None
    return _MARK_PATH.read_bytes()


def welcome_html(
    *,
    name: str,
    email: str,
    position: str,
    password: str,
    work_days: list[int],
    company_name: str,
    login_url: str,
    logo_src: str = f"cid:{_MARK_CID}",
) -> str:
    mark = (
        f'<img src="{html.escape(logo_src, quote=True)}" width="40" height="40" alt="FSudoPay" '
        'style="display:block;width:40px;height:40px;border:0;" />'
        if logo_src
        else ""
    )
    safe = {key: html.escape(value) for key, value in {
        "name": name,
        "email": email,
        "position": position,
        "password": password,
        "week": _work_week(work_days),
        "company": company_name or "FSudoLab",
        "login": login_url,
    }.items()}
    return f"""\
<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#fbfafc;font-family:Arial,Helvetica,sans-serif;color:#11142f;">
  <div style="display:none;max-height:0;overflow:hidden;">Your FSudoPay login details. Change your password after you sign in.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fbfafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e5e1ec;border-radius:16px;overflow:hidden;">
          <tr>
            <td align="center" style="background:#27275c;padding:22px 28px;text-align:center;">
              <table role="presentation" cellspacing="0" cellpadding="0" align="center" style="margin:0 auto;">
                <tr>
                  <td style="width:52px;background:#ffffff;border-radius:12px;padding:6px;">{mark}</td>
                  <td style="padding-left:12px;font-size:22px;font-weight:700;letter-spacing:-0.04em;color:#ffffff;text-align:left;">FSudo<span style="color:#f0b7ff;">Pay</span></td>
                </tr>
              </table>
              <p style="margin:14px 0 0;font-size:20px;font-weight:700;color:#ffffff;text-align:center;">Your account is ready</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">Hi {safe['name']},</p>
              <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#55566e;">
                {safe['company']} added you to FSudoPay. Use the details below to sign in, then <strong style="color:#242653;">change your password as soon as you log in</strong>.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e5e1ec;border-radius:12px;">
                <tr><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;color:#55566e;font-size:13px;">Full name</td><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;font-weight:700;color:#242653;">{safe['name']}</td></tr>
                <tr><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;color:#55566e;font-size:13px;">Email</td><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;font-weight:700;color:#242653;">{safe['email']}</td></tr>
                <tr><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;color:#55566e;font-size:13px;">Position</td><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;font-weight:700;color:#242653;">{safe['position']}</td></tr>
                <tr><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;color:#55566e;font-size:13px;">Work days</td><td style="padding:12px 16px;border-bottom:1px solid #e5e1ec;font-weight:700;color:#242653;">{safe['week']}</td></tr>
                <tr><td style="padding:12px 16px;color:#55566e;font-size:13px;">Temporary password</td><td style="padding:12px 16px;font-weight:700;color:#242653;">{safe['password']}</td></tr>
              </table>
              <p style="margin:20px 0 0;text-align:center;">
                <a href="{safe['login']}" style="display:inline-block;background:#8b25cf;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Sign in to FSudoPay</a>
              </p>
              <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#55566e;">
                Change your password from Profile as soon as you can. Do not share this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def _headers(key: str) -> dict[str, str]:
    return {"api-key": key, "accept": "application/json", "content-type": "application/json"}


def _resolve_sender(key: str) -> tuple[str, str] | None:
    global _sender
    if _sender:
        return _sender
    name = os.environ.get("BREVO_SENDER_NAME", "FSudoPay").strip() or "FSudoPay"
    email = os.environ.get("BREVO_SENDER_EMAIL", "").strip()
    if email:
        _sender = (name, email)
        return _sender
    try:
        with httpx.Client(timeout=15.0) as client:
            senders = client.get(f"{_BREVO}/senders", headers=_headers(key))
            if senders.status_code == 200:
                rows = senders.json().get("senders") or []
                active = next((row for row in rows if row.get("active") and row.get("email")), None)
                picked = active or next((row for row in rows if row.get("email")), None)
                if picked:
                    _sender = (str(picked.get("name") or name), str(picked["email"]))
                    return _sender
            account = client.get(f"{_BREVO}/account", headers=_headers(key))
            if account.status_code == 200:
                account_email = str(account.json().get("email") or "").strip()
                if account_email:
                    _sender = (name, account_email)
                    return _sender
    except httpx.HTTPError:
        return None
    return None


def _job_table(title: str, position: str, daily_fee: str) -> str:
    heading = html.escape(title)
    rows = (
        ("Position", position),
        ("Daily fee", daily_fee),
    )
    body = []
    for index, (label, value) in enumerate(rows):
        border = "" if index == len(rows) - 1 else "border-bottom:1px solid #e5e1ec;"
        body.append(
            "<tr>"
            f'<td style="padding:12px 16px;{border}color:#55566e;font-size:13px;">{html.escape(label)}</td>'
            f'<td style="padding:12px 16px;{border}font-weight:700;color:#242653;">{html.escape(value)}</td>'
            "</tr>"
        )
    return (
        f'<p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#27275c;">{heading}</p>'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e5e1ec;border-radius:12px;">'
        f"{''.join(body)}"
        "</table>"
    )


def job_change_html(
    *,
    name: str,
    company_name: str,
    old_position: str,
    old_fee: str,
    new_position: str,
    new_fee: str,
    logo_src: str = f"cid:{_MARK_CID}",
) -> str:
    mark = (
        f'<img src="{html.escape(logo_src, quote=True)}" width="40" height="40" alt="FSudoPay" '
        'style="display:block;width:40px;height:40px;border:0;" />'
        if logo_src
        else ""
    )
    safe_name = html.escape(name)
    safe_company = html.escape(company_name or "FSudoLab")
    old_table = _job_table("Old employment", old_position, old_fee)
    new_table = _job_table("Current employment", new_position, new_fee)
    return f"""\
<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#fbfafc;font-family:Arial,Helvetica,sans-serif;color:#11142f;">
  <div style="display:none;max-height:0;overflow:hidden;">HR updated your FSudoPay employment details.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fbfafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e5e1ec;border-radius:16px;overflow:hidden;">
          <tr>
            <td align="center" style="background:#27275c;padding:22px 28px;text-align:center;">
              <table role="presentation" cellspacing="0" cellpadding="0" align="center" style="margin:0 auto;">
                <tr>
                  <td style="width:52px;background:#ffffff;border-radius:12px;padding:6px;">{mark}</td>
                  <td style="padding-left:12px;font-size:22px;font-weight:700;letter-spacing:-0.04em;color:#ffffff;text-align:left;">FSudo<span style="color:#f0b7ff;">Pay</span></td>
                </tr>
              </table>
              <p style="margin:14px 0 0;font-size:20px;font-weight:700;color:#ffffff;text-align:center;">Employment details updated</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">Hi {safe_name},</p>
              <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#55566e;">
                {safe_company} updated your employment information in FSudoPay.
              </p>
              {old_table}
              <div style="height:16px;line-height:16px;font-size:16px;">&nbsp;</div>
              {new_table}
              <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#55566e;">
                If this does not look right, talk to HR.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def send_job_change(
    *,
    name: str,
    email: str,
    old_position: str,
    old_fee: str,
    new_position: str,
    new_fee: str,
    company_name: str = "FSudoLab",
) -> bool:
    """Tell the employee what HR changed. Returns False when mail is skipped or Brevo fails."""
    if not email.strip():
        return False
    key = _api_key()
    if not key or os.environ.get("FSUDOPAY_DATA"):
        return False
    sender = _resolve_sender(key)
    if sender is None:
        return False
    sender_name, sender_email = sender
    mark = _mark_png()
    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": email.strip().lower(), "name": name.strip()}],
        "subject": "Your FSudoPay employment details were updated",
        "textContent": (
            f"Hi {name.strip()}, {company_name or 'FSudoLab'} updated your employment information. "
            f"Old employment: {old_position}, {old_fee}. "
            f"Current employment: {new_position}, {new_fee}."
        ),
        "htmlContent": job_change_html(
            name=name.strip(),
            company_name=company_name,
            old_position=old_position,
            old_fee=old_fee,
            new_position=new_position,
            new_fee=new_fee,
            logo_src=f"cid:{_MARK_CID}" if mark else "",
        ),
    }
    if mark:
        payload["attachment"] = [{"content": base64.b64encode(mark).decode("ascii"), "name": _MARK_CID}]
    try:
        with httpx.Client(timeout=20.0) as client:
            res = client.post(f"{_BREVO}/smtp/email", headers=_headers(key), json=payload)
    except httpx.HTTPError:
        return False
    return res.status_code in {200, 201, 202}


def send_welcome(
    *,
    name: str,
    email: str,
    position: str,
    per_day_fee: float,
    password: str,
    work_days: list[int],
    company_name: str = "FSudoLab",
) -> bool:
    """Send the hire their login details. Returns False when mail is skipped or Brevo fails."""
    key = _api_key()
    if not key or os.environ.get("FSUDOPAY_DATA"):
        return False
    sender = _resolve_sender(key)
    if sender is None:
        return False
    sender_name, sender_email = sender
    login_url = _login_url()
    mark = _mark_png()
    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": email.strip().lower(), "name": name.strip()}],
        "subject": "Your FSudoPay login details — change your password after you sign in",
        "textContent": (
            f"Hi {name.strip()}, your FSudoPay account is ready. "
            f"Email: {email.strip().lower()}. Temporary password: {password}. "
            f"Sign in at {login_url} and change your password as soon as you log in."
        ),
        "htmlContent": welcome_html(
            name=name.strip(),
            email=email.strip().lower(),
            position=position.strip(),
            password=password,
            work_days=work_days,
            company_name=company_name,
            login_url=login_url,
            logo_src=f"cid:{_MARK_CID}" if mark else "",
        ),
    }
    if mark:
        payload["attachment"] = [{"content": base64.b64encode(mark).decode("ascii"), "name": _MARK_CID}]
    try:
        with httpx.Client(timeout=20.0) as client:
            res = client.post(f"{_BREVO}/smtp/email", headers=_headers(key), json=payload)
    except httpx.HTTPError:
        return False
    return res.status_code in {200, 201, 202}


def otp_html(*, name: str, code: str, logo_src: str = f"cid:{_MARK_CID}") -> str:
    safe_name = html.escape(name)
    safe_code = html.escape(code)
    mark = (
        f'<img src="{html.escape(logo_src, quote=True)}" width="40" height="40" alt="FSudoPay" '
        'style="display:block;width:40px;height:40px;border:0;margin:0 auto 10px;" />'
        if logo_src
        else ""
    )
    return f"""\
<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#fbfafc;font-family:Arial,Helvetica,sans-serif;color:#11142f;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="480" style="max-width:480px;width:100%;background:#ffffff;border:1px solid #e5e1ec;border-radius:16px;">
        <tr>
          <td align="center" style="background:#27275c;padding:22px 24px;color:#ffffff;">
            {mark}
            <p style="margin:0;font-size:22px;font-weight:700;">FSudo<span style="color:#f0b7ff;">Pay</span></p>
            <p style="margin:10px 0 0;font-size:16px;">Your one-time code</p>
          </td>
        </tr>
        <tr>
          <td style="padding:28px 24px;">
            <p style="margin:0 0 16px;font-size:15px;">Hi {safe_name},</p>
            <p style="margin:0 0 20px;font-size:15px;color:#55566e;line-height:1.6;">Use this code to reset your FSudoPay password. It expires in 5 minutes.</p>
            <p style="margin:0;text-align:center;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#27275c;">{safe_code}</p>
            <p style="margin:20px 0 0;font-size:13px;color:#55566e;">If you did not ask for this, you can ignore this email.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
"""


def send_otp(*, name: str, email: str, code: str) -> bool:
    if os.environ.get("FSUDOPAY_DATA"):
        return True
    key = _api_key()
    if not key:
        return False
    sender = _resolve_sender(key)
    if sender is None:
        return False
    sender_name, sender_email = sender
    mark = _mark_png()
    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": email.strip().lower(), "name": name.strip()}],
        "subject": "Your FSudoPay password reset code",
        "textContent": f"Hi {name.strip()}, your FSudoPay code is {code}. It expires in 5 minutes.",
        "htmlContent": otp_html(name=name.strip(), code=code, logo_src=f"cid:{_MARK_CID}" if mark else ""),
    }
    if mark:
        payload["attachment"] = [{"content": base64.b64encode(mark).decode("ascii"), "name": _MARK_CID}]
    try:
        with httpx.Client(timeout=20.0) as client:
            res = client.post(f"{_BREVO}/smtp/email", headers=_headers(key), json=payload)
    except httpx.HTTPError:
        return False
    return res.status_code in {200, 201, 202}
