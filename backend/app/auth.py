"""Demo auth.

Stateless HMAC-signed tokens using only the standard library, so it also
works on serverless (Vercel) where memory is not shared between invocations.

Replace with Supabase Auth when the real database arrives. Do not ship this
to production: the demo password is public by design.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time

from fastapi import Depends, Header, HTTPException, status

from . import store
from .cloud_store import CloudUnavailable, _transient

TOKEN_TTL_SECONDS = 60 * 60 * 8  # 8 hours


def _secret() -> bytes:
    # Set AUTH_SECRET in Vercel. The fallback only exists so the demo runs
    # locally with zero setup.
    return os.environ.get("AUTH_SECRET", "dev-only-demo-secret-change-me").encode()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def create_token(user_id: str) -> str:
    payload = _b64(json.dumps({"sub": user_id, "exp": int(time.time()) + TOKEN_TTL_SECONDS}).encode())
    signature = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{signature}"


def verify_token(token: str) -> str | None:
    try:
        payload, signature = token.split(".", 1)
        expected = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(signature, expected):
            return None
        data = json.loads(_unb64(payload))
        if data["exp"] < time.time():
            return None
        return data["sub"]
    except Exception:
        return None


ONBOARDING_PASSWORD_MESSAGE = "Change your temporary password before using the app."


def current_user_allow_onboarding(authorization: str | None = Header(default=None)) -> dict:
    """Verify the caller's session and active status, allowing onboarding endpoints."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing token")
    token = authorization[7:].strip()
    cloud = store._cloud()
    if cloud is not None:
        try:
            user = cloud.user_from_access_token(token)
        except Exception as exc:
            if isinstance(exc, CloudUnavailable) or _transient(exc):
                raise HTTPException(
                    status.HTTP_503_SERVICE_UNAVAILABLE,
                    "The internet connection is slow. Please try again.",
                ) from exc
            raise
    else:
        user_id = verify_token(token)
        user = store.find_user_by_id(user_id) if user_id else None
    if user is None or not store.account_may_sign_in(user):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    return user


def current_user(user: dict = Depends(current_user_allow_onboarding)) -> dict:
    if user.get("must_change_password"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, ONBOARDING_PASSWORD_MESSAGE)
    return user


def require_admin(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admins only")
    return user


def public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user["name"],
        "role": user["role"],
        "employee_id": user["employee_id"],
        "position": str(user.get("position") or "").strip(),
        "location": str(user.get("location") or "").strip(),
        "phone": str(user.get("phone") or "").strip(),
        "photo": str(user.get("photo") or ""),
        "joined_at": store.joined_at(user.get("employee_id")) or str(user.get("created_at") or ""),
        "must_change_password": bool(user.get("must_change_password")),
        "must_complete_profile": bool(user.get("must_complete_profile")),
    }
