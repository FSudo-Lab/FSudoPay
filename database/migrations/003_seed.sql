-- Sample rows that match the local demo. Run after 002_policies.sql.
-- This file does not create login accounts. Add those in Authentication → Users
-- after the tables exist, and put the matching employee id in user metadata.

insert into public.company_settings (id, ot_hourly_rate, holiday_day_rate, company_name)
values (true, 200, 2, 'FSudoLab')
on conflict (id) do update
set ot_hourly_rate = excluded.ot_hourly_rate,
    holiday_day_rate = excluded.holiday_day_rate,
    company_name = excluded.company_name;

insert into public.employees (id, name, position, department, per_day_fee, work_days, created_at)
values
  ('e-1', 'Miguel Santos', 'Frontend Developer', 'IT Department', 1200, array[0, 1, 2, 3, 4]::smallint[], '2026-08-03T09:00:00+08'),
  ('e-2', 'Andrea Cruz', 'Backend Developer', 'IT Department', 1350, array[0, 1, 2, 3, 4, 5]::smallint[], '2026-08-10T09:00:00+08'),
  ('e-3', 'Paolo Mendoza', 'UI/UX Designer', 'Design Department', 1100, array[0, 1, 2, 3, 4]::smallint[], '2026-08-20T09:00:00+08'),
  ('e-4', 'Camille Navarro', 'QA Engineer', 'IT Department', 1000, array[0, 1, 2, 3, 4]::smallint[], '2026-09-14T09:00:00+08'),
  ('e-5', 'Joshua Ramos', 'Project Manager', 'Project Management', 1500, array[0, 1, 2, 3, 4]::smallint[], '2026-10-06T09:00:00+08'),
  ('e-6', 'Bianca Villanueva', 'HR Associate', 'HR', 950, array[0, 1, 2, 3, 4, 5]::smallint[], '2026-11-24T09:15:00+08')
on conflict (id) do nothing;

insert into public.leaves (id, employee_id, type, start_date, end_date, note, status, decision_note, created_at)
values
  ('l-1', 'e-4', 'sick', '2026-11-27', '2026-11-28', 'Fever', 'pending', '', '2026-11-26T08:30:00+08'),
  ('l-2', 'e-5', 'vacation', '2026-12-15', '2026-12-16', 'Year-end leave', 'approved', 'Enjoy the break.', '2026-11-20T10:00:00+08'),
  ('l-3', 'e-1', 'vacation', '2026-12-22', '2026-12-24', 'Going home to the province', 'pending', '', '2026-11-25T09:00:00+08'),
  ('l-4', 'e-2', 'sick', '2026-11-12', '2026-11-13', 'Migraine', 'approved', 'Approved. Rest well.', '2026-11-11T08:10:00+08'),
  ('l-5', 'e-3', 'emergency', '2026-11-30', '2026-11-30', 'Family emergency', 'pending', '', '2026-11-26T07:45:00+08'),
  ('l-6', 'e-6', 'vacation', '2026-12-29', '2026-12-30', 'Holiday with family', 'pending', '', '2026-11-25T14:20:00+08')
on conflict (id) do nothing;

insert into public.notifications (id, title, message, kind, created_at, read)
values
  ('n-1', 'New employee added', 'Bianca Villanueva was added as HR Associate.', 'employee', '2026-11-24T09:15:00+08', false),
  ('n-2', 'November payroll is unpaid', '6 employees are still unpaid for November 2026.', 'payroll', '2026-11-25T08:00:00+08', false),
  ('n-3', 'Employee updated', 'Miguel Santos remains a Frontend Developer at PHP 1,200.00 per day.', 'employee', '2026-11-18T14:20:00+08', true),
  ('n-4', 'Holiday pay saved', 'Holiday pay stays at 2 × the daily fee.', 'settings', '2026-11-10T11:00:00+08', true)
on conflict (id) do nothing;

insert into public.reports (id, title, period, summary)
values
  ('r-1', 'November 2026 payroll', 'November 2026', 'Total payroll for the month, split into paid and unpaid.'),
  ('r-2', 'Unpaid employees', 'November 2026', 'Everyone on the November payroll is still unpaid.'),
  ('r-3', 'Overtime days', 'November 2026', 'Days worked outside an employee schedule.'),
  ('r-4', 'Employees by job', 'Current list', 'One person in each job.')
on conflict (id) do nothing;

insert into public.report_lines (report_id, sort_order, label, value)
values
  ('r-1', 1, 'Total payroll', 'PHP 123,550.00'),
  ('r-1', 2, 'Paid', 'PHP 0.00'),
  ('r-1', 3, 'Unpaid', 'PHP 123,550.00'),
  ('r-1', 4, 'Employees paid', '0 / 6'),
  ('r-2', 1, 'Miguel Santos', 'PHP 20,400.00'),
  ('r-2', 2, 'Andrea Cruz', 'PHP 21,600.00'),
  ('r-2', 3, 'Paolo Mendoza', 'PHP 21,900.00'),
  ('r-2', 4, 'Camille Navarro', 'PHP 18,000.00'),
  ('r-2', 5, 'Joshua Ramos', 'PHP 25,500.00'),
  ('r-2', 6, 'Bianca Villanueva', 'PHP 16,150.00'),
  ('r-3', 1, 'Paolo Mendoza', '2 overtime days'),
  ('r-3', 2, 'Everyone else', '0 overtime days'),
  ('r-4', 1, 'Frontend Developer', '1'),
  ('r-4', 2, 'Backend Developer', '1'),
  ('r-4', 3, 'UI/UX Designer', '1'),
  ('r-4', 4, 'QA Engineer', '1'),
  ('r-4', 5, 'Project Manager', '1'),
  ('r-4', 6, 'HR Associate', '1')
on conflict (report_id, sort_order) do nothing;
