-- T-026: a Human Resources employee is an admin. Run after 020_employee_deleted_at.sql.
-- New hires and job edits do this in the API. This updates people already on that job.

update public.profiles as profiles
set role = 'admin'
from public.employees as employees
where profiles.employee_id = employees.id
  and lower(btrim(employees.position)) = 'human resources';
