-- Row-level security, audit triggers and permissions for the application login (endorse_app).
-- Every request sets app.role, app.user_id and app.org_id for its transaction (lib/db.ts).
-- With nothing set, the policies return no rows.

CREATE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.role', true), '') $$;
CREATE FUNCTION app_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app_org() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
CREATE FUNCTION is_full() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT app_role() IN ('system', 'super_admin') $$;
CREATE FUNCTION is_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT app_role() IN ('system', 'super_admin', 'employee') $$;

-- SECURITY DEFINER: these read the access tables themselves, without going through the policies again
CREATE FUNCTION can_org(o uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE app_role()
    WHEN 'system' THEN true WHEN 'super_admin' THEN true
    WHEN 'client' THEN o = app_org()
    WHEN 'employee' THEN EXISTS (SELECT 1 FROM employees WHERE user_id = app_uid() AND can_view_all)
      OR EXISTS (SELECT 1 FROM employee_organisations WHERE user_id = app_uid() AND org_id = o)
      OR EXISTS (SELECT 1 FROM organisations WHERE id = o AND relationship_manager_id = app_uid())
    ELSE false END $$;
CREATE FUNCTION can_endorsement(e uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM endorsements x WHERE x.id = e AND (can_org(x.org_id) OR (app_role() = 'employee' AND x.assigned_to = app_uid()))) $$;
CREATE FUNCTION email_on_my_work(m uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM email_message_endorsements l JOIN endorsements x ON x.id = l.endorsement_id WHERE l.email_id = m AND x.assigned_to = app_uid()) $$;
CREATE FUNCTION email_in_review(m uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM unmatched_emails WHERE email_id = m) $$;

-- Names that clients may see, without opening the users or insurer tables to them
CREATE FUNCTION person_name(u uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT name FROM users WHERE id = u $$;
-- Time limit and relationship manager for a new request, which clients cannot read themselves
CREATE FUNCTION submission_defaults(o uuid, t uuid, i uuid, OUT due timestamptz, OUT rm uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT now() + make_interval(hours => coalesce((SELECT sla_hours FROM endorsement_types WHERE id = t), (SELECT sla_hours FROM insurance_companies WHERE id = i),
      (SELECT (value #>> '{}')::int FROM workflow_configurations WHERE key = 'default_sla_hours'), 72)),
    (SELECT u.id FROM organisations x JOIN users u ON u.id = x.relationship_manager_id WHERE x.id = o AND u.active) $$;
CREATE VIEW insurer_directory AS SELECT id, name, policy_types, active FROM insurance_companies;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['users','user_credentials','sessions','password_resets','organisations','clients','employees','employee_organisations',
    'endorsement_types','bulk_upload_templates','insurance_companies','insurance_company_contacts','insurance_company_types','policies','reference_counters',
    'endorsement_batches','endorsements','email_messages','email_message_endorsements','email_attachments','email_processing_logs','unmatched_emails','mailbox_state',
    'endorsement_documents','endorsement_status_history','endorsement_comments','notifications','audit_logs','workflow_configurations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY full_access ON %I USING (is_full()) WITH CHECK (is_full())', t);
  END LOOP;
END $$;
-- Secrets are for the server's own login code only, not even for a super admin's requests
DROP POLICY full_access ON user_credentials; CREATE POLICY system_only ON user_credentials USING (app_role() = 'system') WITH CHECK (app_role() = 'system');
DROP POLICY full_access ON sessions;         CREATE POLICY system_only ON sessions USING (app_role() = 'system') WITH CHECK (app_role() = 'system');
DROP POLICY full_access ON password_resets;  CREATE POLICY system_only ON password_resets USING (app_role() = 'system') WITH CHECK (app_role() = 'system');

-- Reading
CREATE POLICY read ON users FOR SELECT USING (id = app_uid() OR app_role() = 'employee');
CREATE POLICY read ON organisations FOR SELECT USING (can_org(id) OR (app_role() = 'employee' AND EXISTS (SELECT 1 FROM endorsements e WHERE e.org_id = organisations.id AND e.assigned_to = app_uid())));
CREATE POLICY read ON clients FOR SELECT USING (user_id = app_uid() OR (is_staff() AND can_org(org_id)));
CREATE POLICY read ON employees FOR SELECT USING (is_staff());
CREATE POLICY read ON employee_organisations FOR SELECT USING (user_id = app_uid());
CREATE POLICY read ON endorsement_types FOR SELECT USING (app_role() <> '');
CREATE POLICY read ON bulk_upload_templates FOR SELECT USING (app_role() <> '');
CREATE POLICY read ON insurance_companies FOR SELECT USING (is_staff());
CREATE POLICY read ON insurance_company_contacts FOR SELECT USING (is_staff());
CREATE POLICY read ON insurance_company_types FOR SELECT USING (app_role() <> '');
CREATE POLICY read ON policies FOR SELECT USING (can_org(org_id) OR (app_role() = 'employee' AND EXISTS (SELECT 1 FROM endorsements e WHERE e.policy_id = policies.id AND e.assigned_to = app_uid())));
CREATE POLICY read ON endorsement_batches FOR SELECT USING (can_org(org_id) OR (app_role() = 'employee' AND EXISTS (SELECT 1 FROM endorsements e WHERE e.batch_id = endorsement_batches.id AND e.assigned_to = app_uid())));
CREATE POLICY read ON endorsements FOR SELECT USING (can_org(org_id) OR (app_role() = 'employee' AND assigned_to = app_uid()));
CREATE POLICY read ON email_messages FOR SELECT USING (
  (app_role() = 'client' AND org_id = app_org() AND client_visible AND kind IN ('request', 'batch_request', 'follow_up', 'inbound'))
  OR (app_role() = 'employee' AND kind <> 'account' AND ((org_id IS NOT NULL AND can_org(org_id)) OR email_on_my_work(id) OR (org_id IS NULL AND email_in_review(id)))));
CREATE POLICY read ON email_message_endorsements FOR SELECT USING (can_endorsement(endorsement_id));
CREATE POLICY read ON email_attachments FOR SELECT USING (app_role() = 'employee' AND EXISTS (SELECT 1 FROM email_messages m WHERE m.id = email_id));
CREATE POLICY read ON unmatched_emails FOR SELECT USING (app_role() = 'employee' AND EXISTS (SELECT 1 FROM email_messages m WHERE m.id = email_id));
CREATE POLICY read ON mailbox_state FOR SELECT USING (is_staff());
CREATE POLICY read ON endorsement_documents FOR SELECT USING (
  (app_role() <> 'client' OR client_visible) AND (can_org(org_id) OR (endorsement_id IS NOT NULL AND can_endorsement(endorsement_id))));
CREATE POLICY read ON endorsement_status_history FOR SELECT USING (can_endorsement(endorsement_id));
CREATE POLICY read ON endorsement_comments FOR SELECT USING (can_endorsement(endorsement_id) AND (app_role() <> 'client' OR visibility = 'client'));
CREATE POLICY read ON notifications FOR SELECT USING (user_id = app_uid());
CREATE POLICY mark_read ON notifications FOR UPDATE USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY read ON workflow_configurations FOR SELECT USING (is_staff());

-- Writing as a client: only into the client's own organisation
CREATE POLICY client_add ON policies FOR INSERT WITH CHECK (app_role() = 'client' AND org_id = app_org() AND NOT verified);
CREATE POLICY client_add ON endorsement_batches FOR INSERT WITH CHECK (app_role() = 'client' AND org_id = app_org() AND submitted_by = app_uid());
CREATE POLICY client_add ON endorsements FOR INSERT WITH CHECK (app_role() = 'client' AND org_id = app_org() AND submitted_by = app_uid() AND status = 'submitted');
CREATE POLICY client_add ON endorsement_documents FOR INSERT WITH CHECK (app_role() = 'client' AND org_id = app_org() AND uploaded_by = app_uid()
  AND category IN ('client_submitted', 'bulk_upload', 'additional_information'));
CREATE POLICY add ON endorsement_comments FOR INSERT WITH CHECK (author_id = app_uid() AND can_endorsement(endorsement_id) AND (app_role() <> 'client' OR visibility = 'client'));
CREATE POLICY add ON audit_logs FOR INSERT WITH CHECK (app_role() <> '' AND actor_id IS NOT DISTINCT FROM app_uid());

-- Audit trail: written by the database itself, so no code path can skip it --------------
CREATE FUNCTION write_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}' ELSE to_jsonb(OLD) END; n jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}' ELSE to_jsonb(NEW) END; d jsonb; r jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(k, jsonb_build_object('from', o->k, 'to', n->k)), '{}') INTO d
    FROM (SELECT jsonb_object_keys(o || n) k) x WHERE o->k IS DISTINCT FROM n->k AND k NOT IN ('updated_at', 'last_login_at');
  IF d = '{}' THEN RETURN NULL; END IF;
  r := o || n;
  INSERT INTO audit_logs (actor_id, actor_role, action, entity, entity_id, changes)
    VALUES (app_uid(), coalesce(nullif(current_setting('app.actor_role', true), ''), app_role()), lower(TG_OP), TG_TABLE_NAME, coalesce(r->>'id', r->>'key', concat_ws('/', r->>'user_id', r->>'insurer_id', r->>'org_id', r->>'type_id'), ''), d);
  RETURN NULL;
END $$;
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Rows in % cannot be changed or removed', TG_TABLE_NAME; END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['users','organisations','clients','employees','employee_organisations','endorsement_types','bulk_upload_templates','insurance_companies','insurance_company_contacts',
    'insurance_company_types','policies','endorsement_batches','endorsements','endorsement_documents','endorsement_comments','unmatched_emails','workflow_configurations'] LOOP
    EXECUTE format('CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION write_audit()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['audit_logs','endorsement_status_history'] LOOP
    EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()', t);
  END LOOP;
END $$;
