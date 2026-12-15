# FSudoPay agent guide

Payroll app for employees and admins, built by FSudoLab. Follow this file so every AI produces work that matches the existing app.

## Layout

- `frontend/` — Next.js App Router UI
- `backend/app/` — FastAPI API
- `backend/data/fsudopay.json` — the local database. Accounts, employees, attendance, and payments live here. Demo login accounts are already in this file.
- `backend/app/store.py` — the only module that reads or writes that file. To add a database later, replace the function bodies and keep the signatures.
- `backend/app/routers/` — HTTP routes (`auth`, `employees`, `payroll`)
- `backend/app/schemas.py` — request and response models
- `backend/app/services/` — payroll math
- `backend/tests/` — pytest API tests
- `frontend/app/` — pages (`login`, `dashboard`, `admin`)
- `frontend/components/ui.tsx` — shared buttons, cards, badges
- `frontend/lib/api.ts` — the only place the browser calls the API
- `frontend/lib/auth.tsx` — login session
- `frontend/lib/format.ts` — pesos, months, weekdays

## Ticket context

- `docs/context-file-tickets.md` records every finished ticket (T-0NN): what was wrong, what changed, files, verification, and what is pending. Read it before starting a ticket, so new work matches earlier decisions.
- After finishing a ticket, add a section there with the same headings, and link it from the PR description's **Context File** line.

## Stack

- Frontend: Next.js 15, React 19, TypeScript (`strict`), Tailwind CSS 4. Import app code with `@/`.
- Backend: Python, FastAPI, Pydantic v2. Run tests with pytest from `backend/`.
- Do not add a new framework, state library, UI kit, or database unless asked.

## Match what is already here

- Pages are function components. Client pages start with `"use client"`.
- Reuse `Button`, `Card`, `StatCard`, and the other pieces in `frontend/components/ui.tsx` before adding a new one.
- Colors come from `frontend/app/globals.css`: navy, violet, magenta, paper, line, muted, heading. Use those tokens (`bg-navy`, `text-violet`, `border-line`). Do not introduce a new palette.
- UI copy is English. Money uses the peso helpers in `frontend/lib/format.ts`. Weekdays are Monday = 0 through Sunday = 6.
- API fields are `snake_case` on both sides (`per_day_fee`, `ot_multiplier`, `employee_id`). Add a field in `schemas.py`, then mirror the TypeScript type and the `api` method in `frontend/lib/api.ts`.
- New backend routes go on the existing routers and get a `response_model`. Protect admin actions with `auth.require_admin` and logged-in actions with `auth.current_user`.
- New data access goes through `store.py`. Do not read seed data from a router.
- When behavior changes, update or add a test in `backend/tests/test_api.py`.

## Do not

- Commit `.env`, tokens, or passwords. Copy `frontend/.env.example` for local config.
- Edit `package-lock.json` by hand. Change `frontend/package.json`, run npm, and commit both files together.
- Widen CORS, skip auth, or log secrets to make a feature work.
- Restyle a screen with one-off colors or a different button shape when a shared component already exists.
