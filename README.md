# FSudoPay (MVP)

Payroll dashboard for employees and admins, by FSudoLab.

- **Employee dashboard:** salary per month, attendance calendar, breakdown, work week.
- **Admin dashboard:** payroll per month with Paid / Unpaid status, plus employee management (per day fee, customizable work week, OT rate).
- **Salary rule:** days worked inside the work week (default Monday to Friday) pay the per day fee. Days worked outside it (default Saturday and Sunday) are OT: per day fee × OT multiplier.

**Stack:** Next.js + TypeScript + Tailwind (frontend), FastAPI / Python (backend). No database yet: demo accounts and seed data live in memory.

## Demo accounts

| Role     | Email                    | Password   |
| -------- | ------------------------ | ---------- |
| Admin    | admin@fsudopay.demo      | demo1234   |
| Employee | employee@fsudopay.demo   | demo1234   |

The login page has the admin account pre-filled. Just press **Sign in**.

## Project layout

```
fsudopay/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI app, CORS
│   │   ├── auth.py            # demo token auth (replace with Supabase Auth later)
│   │   ├── store.py           # the ONLY data layer (swap for Supabase later)
│   │   ├── seed.py            # demo users, employees, attendance
│   │   ├── schemas.py
│   │   ├── routers/           # one file per module: auth, employees, payroll
│   │   └── services/payroll.py  # salary computation
│   ├── tests/test_api.py
│   ├── index.py               # Vercel entry point
│   └── requirements.txt
└── frontend/
    ├── app/                   # login, dashboard (employee), admin, admin/employees
    ├── components/
    └── lib/                   # api client, auth, formatting
```

## Run locally

Open http://localhost:3000 after both terminals are running. The frontend must stay on port 3000.

### macOS or Linux

Backend (terminal 1):

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Frontend (terminal 2):

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

The browser talks to `/backend/...` on port 3000. Next.js forwards those calls to FastAPI using `API_URL` (not `NEXT_PUBLIC_`). Brevo and Supabase keys stay in `backend/.env` only.

Backend tests: `cd backend && python -m pytest`.

### Windows PowerShell

Backend (terminal 1). Skip the first two commands if `.venv` already exists:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Frontend (terminal 2):

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Backend tests:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest
```

## Deploy on Vercel

Create **two** Vercel projects from the same GitHub repo:

1. **Backend:** Root Directory `backend`. Environment variables:
   - `AUTH_SECRET`: any long random string.
   - `CORS_ORIGINS`: the frontend URL, for example `https://fsudopay.vercel.app`.
2. **Frontend:** Root Directory `frontend`. Environment variable:
   - `API_URL`: the backend URL (no trailing slash). Server-only; do not use `NEXT_PUBLIC_`.

## Known limits of the demo

- **Changes do not persist on Vercel.** Serverless functions do not share memory, so "Mark as paid", fee edits and work-week edits can reset between requests there. They work normally when running locally. This goes away once the data layer uses a database.
- Demo passwords are public by design. Do not reuse this auth in production.
- The OT multiplier defaults to 1.25. This is an assumption: confirm the real rate with HR and change it on the Employees page (or in `seed.py`).
- Attendance is generated from a fixed seed so every start shows the same data.

## Next steps toward the real thing

1. Replace `backend/app/store.py` with Supabase queries. Nothing else in the backend touches data.
2. Replace `backend/app/auth.py` with Supabase Auth.
3. Add real attendance input (clock in / out or manual entry).

## Branch workflow

```bash
git checkout main && git pull
git checkout -b feature/<module-name>
# work, commit often
git push -u origin feature/<module-name>
# open a pull request, do not push straight to main
```
