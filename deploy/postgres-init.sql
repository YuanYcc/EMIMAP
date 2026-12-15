-- Used only when PostgreSQL initializes an empty data directory.
-- pg_dump archives are restored as this role for upgrades from the old stack.
\set ON_ERROR_STOP on
\getenv app_pass EMIMAP_DB_PASSWORD
CREATE ROLE emimap_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION LOGIN PASSWORD :'app_pass';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO emimap_app;
