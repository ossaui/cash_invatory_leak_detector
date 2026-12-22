-- Use a private schema outside the Supabase REST API's exposed schemas.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS folio;
REVOKE ALL ON SCHEMA folio FROM PUBLIC;
SET search_path TO folio, public, extensions;

CREATE TABLE IF NOT EXISTS folio.workspaces (
  user_id text PRIMARY KEY,
  email_ciphertext text NOT NULL,
  active_dataset_id uuid,
  chat_window timestamptz,
  chat_count integer NOT NULL DEFAULT 0,
  upload_window timestamptz,
  upload_count integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS folio.datasets (
  user_id text NOT NULL REFERENCES folio.workspaces(user_id) ON DELETE CASCADE,
  dataset_id uuid NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  cash_tied_up_paise bigint NOT NULL,
  margin_leaks integer NOT NULL,
  dead_count integer NOT NULL,
  summary jsonb NOT NULL,
  PRIMARY KEY(user_id,dataset_id)
);
CREATE TABLE IF NOT EXISTS folio.document_chunks (
  user_id text NOT NULL,
  dataset_id uuid NOT NULL,
  source_id text NOT NULL,
  content text NOT NULL,
  citation text NOT NULL,
  embedding vector(256) NOT NULL,
  PRIMARY KEY(user_id,dataset_id,source_id),
  FOREIGN KEY(user_id,dataset_id) REFERENCES folio.datasets(user_id,dataset_id) ON DELETE CASCADE
);
REVOKE ALL ON ALL TABLES IN SCHEMA folio FROM PUBLIC;
RESET search_path;
