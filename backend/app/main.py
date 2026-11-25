import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
