-- Read-only preflight. Run ONLY after confirming project name, ref and sa-east-1.
select current_database(), version();
select table_schema, table_name from information_schema.tables
where table_schema in ('public', 'auth') order by 1, 2;
select table_name, column_name, data_type from information_schema.columns
where table_schema = 'public' order by table_name, ordinal_position;
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public';
select grantee, table_name, privilege_type from information_schema.role_table_grants
where table_schema = 'public' order by table_name, grantee;
select to_regclass('supabase_migrations.schema_migrations') as migration_history;
-- If migration_history is not null, also inspect:
-- select version from supabase_migrations.schema_migrations order by version;
