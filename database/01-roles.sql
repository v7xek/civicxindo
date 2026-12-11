-- Local stack only (Supabase already has these roles): the roles PostgREST uses.
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticator') then create role authenticator noinherit login password 'authenticator'; end if;
end $$;
grant anon to authenticator;
grant usage on schema public to anon;
