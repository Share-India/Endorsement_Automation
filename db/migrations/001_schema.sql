-- Share India Endorsement Portal: tables, constraints and indexes.
-- All timestamps are timestamptz (stored in UTC). The application shows them in IST.

CREATE TYPE user_role AS ENUM ('client', 'employee', 'super_admin');
CREATE TYPE endorsement_status AS ENUM (
  'submitted', 'sent', 'acknowledged', 'under_process', 'info_required', 'info_submitted',
  'on_hold', 'approved', 'completed', 'rejected');
CREATE TYPE document_category AS ENUM ('client_submitted', 'bulk_upload', 'insurer_communication', 'additional_information', 'final_copy');

-- People and organisations -----------------------------------------------------
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(email)),
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  role user_role NOT NULL,
  active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT true,
  email_notifications boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (email);

-- Kept apart from users so that no ordinary query can ever return a hash
CREATE TABLE user_credentials (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  password_hash text NOT NULL,
  failed_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE TABLE password_resets (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  contact_email text NOT NULL DEFAULT '',
  contact_phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  relationship_manager_id uuid REFERENCES users ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX organisations_name_key ON organisations (lower(name));

CREATE TABLE clients (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations,
  designation text NOT NULL DEFAULT ''
);
CREATE INDEX clients_org ON clients (org_id);

CREATE TABLE employees (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  designation text NOT NULL DEFAULT '',
  can_view_all boolean NOT NULL DEFAULT false
);
CREATE TABLE employee_organisations (
  user_id uuid NOT NULL REFERENCES employees ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
  PRIMARY KEY (user_id, org_id)
);

-- Endorsement types and insurers -------------------------------------------------
CREATE TABLE endorsement_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{2,40}$'),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  policy_types text[] NOT NULL DEFAULT '{}',       -- empty = every policy type
  fields jsonb NOT NULL DEFAULT '[]',              -- extra questions, see lib/fields.ts
  bulk_enabled boolean NOT NULL DEFAULT true,
  sla_hours int CHECK (sla_hours > 0),
  sort int NOT NULL DEFAULT 100,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per version. A new version is made whenever the fields of a type change.
CREATE TABLE bulk_upload_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type_id uuid NOT NULL REFERENCES endorsement_types,
  version int NOT NULL,
  columns jsonb NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type_id, version)
);
CREATE UNIQUE INDEX bulk_templates_one_active ON bulk_upload_templates (type_id) WHERE active;

CREATE TABLE insurance_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  endorsement_email text NOT NULL DEFAULT '',
  sender_domains text[] NOT NULL DEFAULT '{}',     -- replies from these domains belong to this insurer
  policy_types text[] NOT NULL DEFAULT '{}',       -- empty = every policy type
  subject_format text NOT NULL,
  email_template text NOT NULL,
  bulk_mode text NOT NULL DEFAULT 'individual' CHECK (bulk_mode IN ('individual', 'consolidated')),
  sla_hours int CHECK (sla_hours > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX insurers_name_key ON insurance_companies (lower(name));

CREATE TABLE insurance_company_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  insurer_id uuid NOT NULL REFERENCES insurance_companies ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('cc', 'sender')), -- cc: copied on requests, sender: known reply address
  email text NOT NULL CHECK (email = lower(email)),
  UNIQUE (insurer_id, kind, email)
);
CREATE TABLE insurance_company_types (               -- no rows = every type supported
  insurer_id uuid NOT NULL REFERENCES insurance_companies ON DELETE CASCADE,
  type_id uuid NOT NULL REFERENCES endorsement_types ON DELETE CASCADE,
  PRIMARY KEY (insurer_id, type_id)
);

CREATE TABLE policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations,
  insurer_id uuid NOT NULL REFERENCES insurance_companies,
  policy_number text NOT NULL CHECK (policy_number <> ''),
  policy_type text NOT NULL,
  insured_name text NOT NULL,
  start_date date,
  end_date date,
  verified boolean NOT NULL DEFAULT true,           -- false when typed in by a client
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, org_id, insurer_id)
);
CREATE UNIQUE INDEX policies_number_key ON policies (org_id, insurer_id, upper(policy_number));
CREATE INDEX policies_number ON policies (upper(policy_number));
CREATE INDEX policies_insurer ON policies (insurer_id);

-- Endorsements -------------------------------------------------------------------
CREATE TABLE reference_counters (kind text, year int, value int NOT NULL, PRIMARY KEY (kind, year));
CREATE FUNCTION next_reference(k text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE y int := extract(year FROM now() AT TIME ZONE 'Asia/Kolkata'); n int;
BEGIN
  INSERT INTO reference_counters VALUES (k, y, 1) ON CONFLICT (kind, year) DO UPDATE SET value = reference_counters.value + 1 RETURNING value INTO n;
  RETURN format('SI-%s-%s-%s', k, y, lpad(n::text, 6, '0'));
END $$;

CREATE TABLE endorsement_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  org_id uuid NOT NULL REFERENCES organisations,
  policy_id uuid NOT NULL,
  insurer_id uuid NOT NULL,
  type_id uuid NOT NULL REFERENCES endorsement_types,
  template_id uuid NOT NULL REFERENCES bulk_upload_templates,
  file_name text NOT NULL,
  total_rows int NOT NULL,
  valid_rows int NOT NULL,
  idempotency_key text NOT NULL,
  submitted_by uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, org_id),
  UNIQUE (org_id, idempotency_key),
  FOREIGN KEY (policy_id, org_id, insurer_id) REFERENCES policies (id, org_id, insurer_id)
);
CREATE INDEX batches_org ON endorsement_batches (org_id, created_at DESC);

CREATE TABLE endorsements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  org_id uuid NOT NULL REFERENCES organisations,
  policy_id uuid NOT NULL,
  insurer_id uuid NOT NULL,
  type_id uuid NOT NULL REFERENCES endorsement_types,
  batch_id uuid,
  batch_row int,
  insured_name text NOT NULL,
  description text NOT NULL,
  effective_date date NOT NULL,
  remarks text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  status endorsement_status NOT NULL DEFAULT 'submitted',
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  info_kind text CHECK (info_kind IN ('information', 'documents', 'clarification')),
  insurer_response text NOT NULL DEFAULT '',        -- latest insurer message, shown to the client
  attention text NOT NULL DEFAULT '',               -- internal warning, e.g. email bounced
  assigned_to uuid REFERENCES users ON DELETE SET NULL,
  submitted_by uuid NOT NULL REFERENCES users,
  sla_due_at timestamptz NOT NULL,
  sent_at timestamptz,
  first_response_at timestamptz,
  closed_at timestamptz,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (id, org_id),
  FOREIGN KEY (policy_id, org_id, insurer_id) REFERENCES policies (id, org_id, insurer_id),
  FOREIGN KEY (batch_id, org_id) REFERENCES endorsement_batches (id, org_id)
);
CREATE INDEX endorsements_org ON endorsements (org_id, created_at DESC);
CREATE INDEX endorsements_status ON endorsements (status, sla_due_at);
CREATE INDEX endorsements_insurer ON endorsements (insurer_id, created_at DESC);
CREATE INDEX endorsements_policy ON endorsements (policy_id);
CREATE INDEX endorsements_batch ON endorsements (batch_id);
CREATE INDEX endorsements_assigned ON endorsements (assigned_to);
CREATE INDEX endorsements_created ON endorsements (created_at DESC);

-- Email ---------------------------------------------------------------------------
-- Outgoing rows are the send queue: the row is written first, and sending happens afterwards.
CREATE TABLE email_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction text NOT NULL CHECK (direction IN ('out', 'in')),
  kind text NOT NULL CHECK (kind IN ('request', 'batch_request', 'follow_up', 'notification', 'account', 'inbound')),
  org_id uuid REFERENCES organisations,
  insurer_id uuid REFERENCES insurance_companies,
  batch_id uuid REFERENCES endorsement_batches,
  message_id text NOT NULL UNIQUE,                  -- also stops an incoming email from being processed twice
  idempotency_key text UNIQUE,                      -- stops the same outgoing email from being queued twice
  in_reply_to text NOT NULL DEFAULT '',
  reference_ids text[] NOT NULL DEFAULT '{}',
  from_email text NOT NULL,
  to_emails text[] NOT NULL DEFAULT '{}',
  cc_emails text[] NOT NULL DEFAULT '{}',
  subject text NOT NULL DEFAULT '',
  body_text text NOT NULL DEFAULT '',
  clean_text text NOT NULL DEFAULT '',              -- new text only, without the quoted history
  raw_key text,                                     -- stored original of an incoming email
  status text NOT NULL CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'bounced', 'received')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text NOT NULL DEFAULT '',
  provider_response text NOT NULL DEFAULT '',
  client_visible boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users,
  occurred_at timestamptz,                          -- sent at / received at
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_queue ON email_messages (next_attempt_at) WHERE status IN ('queued', 'sending');
CREATE INDEX email_created ON email_messages (created_at DESC);
CREATE INDEX email_org ON email_messages (org_id);

CREATE TABLE email_message_endorsements (
  email_id uuid NOT NULL REFERENCES email_messages ON DELETE CASCADE,
  endorsement_id uuid NOT NULL REFERENCES endorsements ON DELETE CASCADE,
  PRIMARY KEY (email_id, endorsement_id)
);
CREATE INDEX email_endorsement ON email_message_endorsements (endorsement_id);

CREATE TABLE email_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL REFERENCES email_messages ON DELETE CASCADE,
  file_name text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  blocked boolean NOT NULL DEFAULT false            -- unsafe file type: recorded but not stored
);
CREATE INDEX email_attachments_email ON email_attachments (email_id);

CREATE TABLE email_processing_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id text NOT NULL,
  email_id uuid REFERENCES email_messages ON DELETE SET NULL,
  outcome text NOT NULL,                            -- applied, review, recorded, ignored, duplicate, bounce, error
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_logs_message ON email_processing_logs (message_id);
CREATE INDEX email_logs_created ON email_processing_logs (created_at DESC);

-- Manual review queue: emails without a sure match, and matched emails whose status needs a person
CREATE TABLE unmatched_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL UNIQUE REFERENCES email_messages ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('unmatched', 'confirm_status')),
  reason text NOT NULL,
  candidates jsonb NOT NULL DEFAULT '[]',
  suggested_status endorsement_status,
  suggested_info_kind text,
  suggestion_source text NOT NULL DEFAULT '' CHECK (suggestion_source IN ('', 'rules', 'ai')),
  confidence real NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'resolved', 'dismissed')),
  resolved_by uuid REFERENCES users,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX unmatched_state ON unmatched_emails (state, created_at DESC);

CREATE TABLE mailbox_state (
  mailbox text PRIMARY KEY,
  uid_validity text NOT NULL DEFAULT '',
  last_uid bigint NOT NULL DEFAULT 0,
  fail_uid bigint NOT NULL DEFAULT 0,
  fail_count int NOT NULL DEFAULT 0,
  last_read_at timestamptz,
  last_read_error text NOT NULL DEFAULT '',
  last_sent_at timestamptz,
  last_send_error text NOT NULL DEFAULT '',
  send_paused_until timestamptz
);

-- Documents, history, comments ------------------------------------------------------
CREATE TABLE endorsement_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations,
  endorsement_id uuid,
  batch_id uuid,
  category document_category NOT NULL,
  file_name text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  version int NOT NULL DEFAULT 1,
  client_visible boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES users,                -- empty when it came from an insurer email
  source_email_id uuid REFERENCES email_messages,
  forwarded_at timestamptz,                         -- when it was sent on to the insurer
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (endorsement_id IS NOT NULL OR batch_id IS NOT NULL),
  FOREIGN KEY (endorsement_id, org_id) REFERENCES endorsements (id, org_id),
  FOREIGN KEY (batch_id, org_id) REFERENCES endorsement_batches (id, org_id)
);
CREATE INDEX documents_endorsement ON endorsement_documents (endorsement_id);
CREATE INDEX documents_batch ON endorsement_documents (batch_id);

CREATE TABLE endorsement_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endorsement_id uuid NOT NULL REFERENCES endorsements,
  from_status endorsement_status,
  to_status endorsement_status NOT NULL,
  source text NOT NULL CHECK (source IN ('client', 'system', 'insurer_email', 'staff')),
  note text NOT NULL DEFAULT '',                    -- visible to the client
  email_id uuid REFERENCES email_messages,
  changed_by uuid REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX history_endorsement ON endorsement_status_history (endorsement_id, id);

CREATE TABLE endorsement_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endorsement_id uuid NOT NULL REFERENCES endorsements,
  author_id uuid NOT NULL REFERENCES users,
  visibility text NOT NULL CHECK (visibility IN ('internal', 'client')),
  body text NOT NULL CHECK (body <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_endorsement ON endorsement_comments (endorsement_id, created_at);

-- Notifications, audit, settings ----------------------------------------------------
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  endorsement_id uuid REFERENCES endorsements,
  event text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT '',
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid,
  actor_role text NOT NULL DEFAULT '',
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  changes jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_created ON audit_logs (created_at DESC);
CREATE INDEX audit_entity ON audit_logs (entity, entity_id);

CREATE TABLE workflow_configurations (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  label text NOT NULL,
  help text NOT NULL DEFAULT '',
  sort int NOT NULL DEFAULT 100,
  updated_at timestamptz NOT NULL DEFAULT now()
);
