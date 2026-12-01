from fastapi import APIRouter, Depends, HTTPException, status

from .. import auth, store
from ..schemas import LoginRequest, LoginResponse, PasswordChange, PhotoUpdate, ProfileUpdate, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
def login(body: LoginRequest) -> dict:
    cloud = store._cloud()
    if cloud is not None:
        user = cloud.sign_in(body.email, body.password)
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
        updated = store.update_profile(user, name=name, email=email, location=body.location.strip())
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
