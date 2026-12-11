-- civicXindo shared database (PostgreSQL; also runs unchanged on Supabase).
--
-- Storage: one synced table, public.records. Every shared record (scheme, application,
-- citizen, official, notification, audit entry, grievance, payment batch, department) is a
-- row keyed by (tbl, id) with its full JSON in data. Deletes are soft (deleted = true) so they
-- reach other devices through the same sync. Uploaded wallet files never leave the device.
--
-- Reading: the views below (schemes, applications, citizens, ...) expose each kind of record
-- as ordinary columns, so the data can be browsed like normal tables.

create table if not exists public.records (
  tbl        text        not null,
  id         text        not null,
  data       jsonb       not null,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (tbl, id)
);
create index if not exists records_updated_at_idx on public.records (updated_at);

-- The server stamps every change, so device clocks never matter for sync.
create or replace function public.records_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.records_touch();

-- Demo access: the public (anon) key may read and write. Public demo database:
-- do not store real personal data in it.
alter table public.records enable row level security;
drop policy if exists records_demo_all on public.records;
create policy records_demo_all on public.records for all to anon using (true) with check (true);
grant select, insert, update, delete on public.records to anon;

-- ---------- Readable views (one per kind of record) ----------

create or replace view public.schemes as
select id,
       data->'name'->>'en'                    as name,
       data->'name'->>'hi'                    as name_hi,
       data->>'code'                          as code,
       data->>'status'                        as status,
       data->>'level'                         as level,
       data->>'state'                         as state,
       data->>'category'                      as category,
       (data->>'benefitAmount')::numeric      as benefit_amount,
       (data->'budget'->>'total')::numeric    as budget_total,
       (data->'budget'->>'spent')::numeric    as budget_spent,
       (data->>'beneficiaries')::int          as beneficiaries,
       (data->>'opens')::timestamptz          as opens,
       (data->>'closes')::timestamptz         as closes,
       updated_at
from public.records where tbl = 'schemes' and not deleted;

create or replace view public.applications as
select id,
       data->>'ref'                           as ref,
       data->>'applicantName'                 as applicant,
       data->>'schemeId'                      as scheme_id,
       data->>'stage'                         as stage,
       data->>'status'                        as status,
       data->>'district'                      as district,
       data->>'state'                         as state,
       (data->>'amount')::numeric             as amount,
       jsonb_array_length(coalesce(data->'flags', '[]'::jsonb)) as fraud_flags,
       (data->>'submittedAt')::timestamptz    as submitted_at,
       data->>'batchId'                       as batch_id,
       updated_at
from public.records where tbl = 'applications' and not deleted;

create or replace view public.citizens as
select id,
       data->>'name'                          as name,
       data->>'mobile'                        as mobile,
       data->>'gender'                        as gender,
       (data->>'dob')::date                   as dob,
       data->>'state'                         as state,
       data->>'district'                      as district,
       data->>'occupation'                    as occupation,
       data->>'category'                      as category,
       (data->>'income')::numeric             as income,
       coalesce((data->>'demo')::boolean, false) as demo,
       updated_at
from public.records where tbl = 'citizens' and not deleted;

create or replace view public.officials as
select id,
       data->>'name'                          as name,
       data->>'role'                          as role,
       data->'designation'->>'en'             as designation,
       data->>'district'                      as district,
       (data->>'active')::boolean             as active,
       data->>'email'                         as email,
       updated_at
from public.records where tbl = 'officials' and not deleted;

create or replace view public.notifications as
select id,
       data->>'userId'                        as user_id,
       data->'title'->>'en'                   as title,
       data->'body'->>'en'                    as body,
       (data->>'read')::boolean               as read,
       (data->>'at')::timestamptz             as at,
       updated_at
from public.records where tbl = 'notifications' and not deleted;

create or replace view public.audit_log as
select id,
       (data->>'at')::timestamptz             as at,
       data->>'actor'                         as actor,
       data->>'role'                          as role,
       data->>'action'                        as action,
       data->>'target'                        as target,
       data->>'detail'                        as detail
from public.records where tbl = 'audit' and not deleted;

create or replace view public.grievances as
select id,
       data->>'ref'                           as ref,
       data->>'subject'                       as subject,
       data->>'status'                        as status,
       data->>'citizenId'                     as citizen_id,
       data->>'appId'                         as application_id,
       (data->>'createdAt')::timestamptz      as created_at,
       updated_at
from public.records where tbl = 'grievances' and not deleted;

create or replace view public.payment_batches as
select id,
       data->>'ref'                           as ref,
       data->>'schemeId'                      as scheme_id,
       jsonb_array_length(coalesce(data->'appIds', '[]'::jsonb)) as beneficiaries,
       (data->>'total')::numeric              as total,
       data->>'status'                        as status,
       data->>'createdBy'                     as created_by,
       (data->>'createdAt')::timestamptz      as created_at,
       (data->>'releasedAt')::timestamptz     as released_at
from public.records where tbl = 'batches' and not deleted;

create or replace view public.departments as
select id, data->'name'->>'en' as name, data->>'head' as head, updated_at
from public.records where tbl = 'departments' and not deleted;

-- Views read through the caller's permissions (Postgres 15+), so the records policy applies.
alter view public.schemes set (security_invoker = true);
alter view public.applications set (security_invoker = true);
alter view public.citizens set (security_invoker = true);
alter view public.officials set (security_invoker = true);
alter view public.notifications set (security_invoker = true);
alter view public.audit_log set (security_invoker = true);
alter view public.grievances set (security_invoker = true);
alter view public.payment_batches set (security_invoker = true);
alter view public.departments set (security_invoker = true);
grant select on public.schemes, public.applications, public.citizens, public.officials, public.notifications,
  public.audit_log, public.grievances, public.payment_batches, public.departments to anon;
