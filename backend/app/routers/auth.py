from fastapi import APIRouter, Depends, HTTPException, status

from .. import auth, store
from ..cloud_store import CloudUnavailable
from ..schemas import (
    ForgotOtpReset,
    ForgotOtpVerify,
    ForgotPasswordRequest,
    LoginRequest,
    LoginResponse,
    OtpCode,
    OtpPasswordReset,
    PasswordChange,
    PasswordResetComplete,
    PhotoUpdate,
    ProfileUpdate,
    UserOut,
)
from ..services import mail

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/forgot-password")
def forgot_password(body: ForgotPasswordRequest) -> dict:
    error = store.request_password_reset(body.email)
    if error and "twice per hour" in error:
        raise HTTPException(429, error)
    if error:
        raise HTTPException(503, error)
    return {"message": store.FORGOT_PASSWORD_MESSAGE, "expires_in": store.OTP_TTL}


@router.post("/forgot-password/verify")
def forgot_password_verify(body: ForgotOtpVerify) -> dict:
    error = store.verify_forgot_otp(body.email, body.code)
    if error:
        raise HTTPException(400, error)
    return {"ok": True}


@router.post("/forgot-password/reset", status_code=204)
def forgot_password_reset(body: ForgotOtpReset) -> None:
    error = store.reset_forgot_otp(body.email, body.code, body.new_password)
    if error:
        raise HTTPException(400, error)


@router.post("/reset-password", status_code=204)
def reset_password(body: PasswordResetComplete) -> None:
    if not (body.access_token or "").strip() and not (body.token or "").strip():
        raise HTTPException(400, "This reset link is invalid. Request a new one.")
    error = store.complete_password_reset(
        new_password=body.new_password,
        access_token=body.access_token,
        token=body.token,
    )
    if error:
        raise HTTPException(400, error)


def _session(email: str, password: str) -> dict | None:
    cloud = store._cloud()
    if cloud is not None:
        try:
            user = cloud.sign_in(email, password)
        except CloudUnavailable as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
        if user is None or not store.account_may_sign_in(user):
            return None
        token = user.pop("token")
        return {"token": token, "user": auth.public_user(user)}
    user = store.find_user_by_email(email)
    if user is None or user["password"] != password or not store.account_may_sign_in(user):
        return None
    return {"token": auth.create_token(user["id"]), "user": auth.public_user(user)}


def _session_after_password(email: str, password: str) -> dict:
    session = _session(email, password)
    if session is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Password was updated, but the new session could not start. Sign in again.",
        )
    return session


@router.post("/login", response_model=LoginResponse)
def login(body: LoginRequest) -> dict:
    session = _session(body.email, body.password)
    if session is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return session


@router.get("/me", response_model=UserOut)
def me(user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    return auth.public_user(user)


@router.patch("/photo", response_model=UserOut)
def update_photo(body: PhotoUpdate, user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    photo = body.photo.strip()
    if photo and not photo.startswith("data:image/"):
        raise HTTPException(422, "Choose an image file.")
    try:
        updated = store.set_photo(user, photo)
    except store.ProfileNotReady as exc:
        raise HTTPException(503, str(exc)) from exc
    if updated is None:
        raise HTTPException(404, "Account not found")
    return auth.public_user(updated)


def _gmail(email: str) -> bool:
    local, separator, domain = email.partition("@")
    return bool(local) and separator == "@" and domain == "gmail.com" and not any(ch.isspace() for ch in local)


@router.patch("/profile", response_model=UserOut)
def update_profile(body: ProfileUpdate, user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Enter your name.")
    if user.get("role") == "admin":
        phone = None if body.phone is None else body.phone.strip()
        location = body.location.strip()
        if user.get("must_complete_profile"):
            filled_phone = phone if phone is not None else str(user.get("phone") or "").strip()
            if not location or not filled_phone:
                raise HTTPException(422, "Add your home address and contact number.")
        updated = store.update_profile(
            user,
            name=name,
            email=user["email"],
            location=location,
            phone=phone,
        )
    elif user.get("role") == "employee":
        email = body.email.strip().lower()
        local, separator, _domain = email.partition("@")
        if not local or separator != "@" or any(ch.isspace() for ch in email):
            raise HTTPException(422, "Enter a valid email.")
        if email != user["email"].strip().lower() and not _gmail(email):
            raise HTTPException(422, "Email must end with @gmail.com")
        phone = None if body.phone is None else body.phone.strip()
        location = body.location.strip()
        if user.get("must_complete_profile"):
            filled_phone = phone if phone is not None else str(user.get("phone") or "").strip()
            if not location or not filled_phone:
                raise HTTPException(422, "Add your home address and contact number.")
        updated = store.update_profile(user, name=name, email=email, location=location, phone=phone)
    else:
        raise HTTPException(403, "Employees only")
    if updated is None:
        raise HTTPException(404, "Account not found")
    if isinstance(updated, str):
        raise HTTPException(409, updated)
    return auth.public_user(updated)


@router.post("/password", response_model=LoginResponse)
def update_password(body: PasswordChange, user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    if body.new_password == body.current_password:
        raise HTTPException(422, "Choose a different password.")
    error = store.change_password(user, body.current_password, body.new_password)
    if error == "Current password is incorrect":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, error)
    if error:
        raise HTTPException(404, error)
    return _session_after_password(user["email"], body.new_password)


@router.post("/password/otp")
def send_password_otp(user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    error = store.send_otp_for_user(user)
    if error and "twice per hour" in error:
        raise HTTPException(429, error)
    if error:
        raise HTTPException(503, error)
    return {"sent": True, "email": user["email"], "expires_in": store.OTP_TTL}


@router.post("/password/otp/verify")
def verify_password_otp(body: OtpCode, user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    error = store.check_password_otp(user["id"], body.code)
    if error:
        raise HTTPException(400, error)
    return {"ok": True}


@router.post("/password/otp/reset", response_model=LoginResponse)
def reset_password_with_otp(body: OtpPasswordReset, user: dict = Depends(auth.current_user_allow_onboarding)) -> dict:
    error = store.check_password_otp(user["id"], body.code, consume=True)
    if error:
        raise HTTPException(400, error)
    failed = store.set_password(user, body.new_password)
    if failed:
        raise HTTPException(404 if failed == "Account not found" else 503, failed)
    return _session_after_password(user["email"], body.new_password)
