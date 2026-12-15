"""One-time fix for months marked paid before payroll snapshots existed (T-031).

Those months have paid = true but no snapshot, so their amount still follows today's
rates. This saves today's computed amount as their snapshot, so later changes stop moving it.

Run from backend/ against the database in backend/.env:

    .venv\\Scripts\\python.exe -m app.backfill_snapshots           # list only, changes nothing
    .venv\\Scripts\\python.exe -m app.backfill_snapshots --apply   # save the snapshots

Before --apply, undo any rate, schedule or holiday changes made after those months were
paid, so the amounts listed match what was actually paid.
"""

import sys

from .services.payroll import backfill_paid_snapshots


def main(argv: list[str]) -> int:
    apply = "--apply" in argv
    rows = backfill_paid_snapshots(apply=apply)
    if not rows:
        print("Every paid month already has a snapshot.")
        return 0
    for row in rows:
        amount = "employee not found, skipped" if row["total_salary"] is None else f"{row['total_salary']:,.2f}"
        print(f"{row['month']}  {row['employee_id']:<10} {row['name']:<28} {amount}")
    verb = "Saved" if apply else "Would save"
    print(f"{verb} {sum(1 for row in rows if row['total_salary'] is not None)} snapshot(s).")
    if not apply:
        print("Nothing was changed. Run again with --apply to save them.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
