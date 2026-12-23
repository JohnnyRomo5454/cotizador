#!/bin/sh
# Runs once, when the database volume is new. The app owns its database but is
# not a superuser, so row-level security applies to it.
set -eu
psql --variable=ON_ERROR_STOP=1 --variable=password="$APP_DB_PASSWORD" --username postgres <<'SQL'
CREATE ROLE ai_quotes LOGIN CREATEROLE PASSWORD :'password';
-- The role every request runs as. It exists from the start so a backup can be restored here.
CREATE ROLE ai_quotes_app NOLOGIN NOBYPASSRLS;
GRANT ai_quotes_app TO ai_quotes WITH ADMIN OPTION;
CREATE DATABASE ai_quotes OWNER ai_quotes;
SQL
