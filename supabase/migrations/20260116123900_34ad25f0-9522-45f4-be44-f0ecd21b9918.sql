-- Fix linter: ensure pg_net extension is not installed in public schema
-- Safe because the project does not use net.* SQL functions currently.

CREATE SCHEMA IF NOT EXISTS extensions;

DROP EXTENSION IF EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
