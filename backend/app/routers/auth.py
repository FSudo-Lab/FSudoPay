from fastapi import APIRouter, Depends, HTTPException, status

from .. import auth, store
from ..cloud_store import CloudUnavailable
from ..schemas import LoginRequest, LoginResponse, OtpCode, OtpPasswordReset, PasswordChange, PhotoUpdate, ProfileUpdate, UserOut
from ..services import mail

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
def login(body: LoginRequest) -> dict:
    cloud = store._cloud()
    if cloud is not None:
        try:
            user = cloud.sign_in(body.email, body.password)
        except CloudUnavailable as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
        if user is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
        token = user.pop("token")
        return {"token": token, "user": auth.public_user(user)}
    user = store.find_user_by_email(body.email)
    if user is None or user["password"] != body.password:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return {"token": auth.create_token(user["id"]), "user": auth.public_user(user)}


@router.get("/me", response_model=UserOut)
def me(user: dict = Depends(auth.current_user)) -> dict:
    return auth.public_user(user)


@router.patch("/photo", response_model=UserOut)
def update_photo(body: PhotoUpdate, user: dict = Depends(auth.current_user)) -> dict:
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
def update_profile(body: ProfileUpdate, user: dict = Depends(auth.current_user)) -> dict:
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Enter your name.")
    if user.get("role") == "admin":
        updated = store.update_profile(
            user,
            name=name,
            email=user["email"],
            location=str(user.get("location") or ""),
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


@router.post("/password", status_code=204)
def update_password(body: PasswordChange, user: dict = Depends(auth.current_user)) -> None:
    if body.new_password == body.current_password:
        raise HTTPException(422, "Choose a different password.")
    error = store.change_password(user, body.current_password, body.new_password)
    if error == "Current password is incorrect":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, error)
    if error:
        raise HTTPException(404, error)


@router.post("/password/otp")
def send_password_otp(user: dict = Depends(auth.current_user)) -> dict:
    code = store.issue_password_otp(user["id"])
    sent = mail.send_otp(name=str(user.get("name") or ""), email=user["email"], code=code)
    if not sent:
        store.clear_password_otp(user["id"])
        raise HTTPException(503, "Could not send the code. Check your email settings and try again.")
    return {"sent": True, "email": user["email"]}


@router.post("/password/otp/verify")
def verify_password_otp(body: OtpCode, user: dict = Depends(auth.current_user)) -> dict:
    error = store.check_password_otp(user["id"], body.code)
    if error:
        raise HTTPException(400, error)
    return {"ok": True}


@router.post("/password/otp/reset", status_code=204)
def reset_password_with_otp(body: OtpPasswordReset, user: dict = Depends(auth.current_user)) -> None:
    error = store.check_password_otp(user["id"], body.code, consume=True)
    if error:
        raise HTTPException(400, error)
    failed = store.set_password(user, body.new_password)
    if failed:
        raise HTTPException(404 if failed == "Account not found" else 503, failed)
