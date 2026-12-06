import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .cloud_store import CloudUnavailable, SLOW_NETWORK, _transient
from .routers import auth, employees, payroll

app = FastAPI(title="FSudoPay API", version="0.1.0")

# Comma-separated list of allowed frontend origins. Set CORS_ORIGINS in Vercel
# to your deployed frontend URL.
_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(employees.router)
app.include_router(payroll.router)


@app.exception_handler(CloudUnavailable)
async def cloud_unavailable(_: Request, exc: CloudUnavailable) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc) or SLOW_NETWORK})


@app.exception_handler(Exception)
async def unexpected_error(_: Request, exc: Exception) -> JSONResponse:
    if _transient(exc):
        return JSONResponse(status_code=503, content={"detail": SLOW_NETWORK})
    raise exc


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
