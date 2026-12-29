-- Each insurance company can have its own Excel or Word file per endorsement type. One row per version; old versions stay, because old requests were filled in with them.
ALTER TYPE document_category ADD VALUE 'insurer_form';

CREATE TABLE insurer_formats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  insurer_id uuid NOT NULL REFERENCES insurance_companies,
  type_id uuid NOT NULL REFERENCES endorsement_types,
  version int NOT NULL,
  kind text NOT NULL CHECK (kind IN ('xlsx', 'docx')),
  file_name text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  layout jsonb NOT NULL,                -- where the list of records is, see lib/format-files.ts
  fields jsonb NOT NULL,                -- every place that is filled in, by the client or by the portal
  questions jsonb NOT NULL,             -- only the ones the client answers
  view jsonb NOT NULL,                  -- a simple picture of the file for the screen
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (insurer_id, type_id, version)
);
CREATE UNIQUE INDEX insurer_formats_one_active ON insurer_formats (insurer_id, type_id) WHERE active;
ALTER TABLE endorsements ADD COLUMN format_id uuid REFERENCES insurer_formats;

ALTER TABLE insurer_formats ENABLE ROW LEVEL SECURITY;
CREATE POLICY full_access ON insurer_formats USING (is_full()) WITH CHECK (is_full());
CREATE POLICY read ON insurer_formats FOR SELECT USING (app_role() <> '');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON insurer_formats FOR EACH ROW EXECUTE FUNCTION write_audit();

UPDATE workflow_configurations SET label = 'Remind the team after (hours)',
  help = 'A request still open after this many hours is marked Overdue and your team gets a reminder. Nothing is sent to the client or the insurer. The clock stops while the client is asked for information.' WHERE key = 'default_sla_hours';
