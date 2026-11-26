from fastapi import APIRouter, Depends, HTTPException, status

from .. import auth, store
from ..schemas import LoginRequest, LoginResponse, UserOut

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
