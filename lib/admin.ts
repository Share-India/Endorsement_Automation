import { z } from 'zod';
import { withCtx, type Actor, type Tx } from './db';
import { AppError, notFound } from './errors';
import { EMAIL_RE } from './fields';
import { PLACEHOLDERS } from './email/requests';
import { sendPasswordLink, storePassword } from './auth';
import { hashPassword, passwordProblem } from './password';
import { STATUSES } from './status';
import { field } from './field-schema';

// Every change here runs with the super admin's own database rights, and the database writes the audit trail.
const t = (label: string, max = 200) => z.string({ error: `${label} is missing` }).trim().min(1, `${label} is missing`).max(max, `${label} is too long`);
const opt = (max = 500) => z.string().trim().max(max).default('');
const email = z.string().trim().toLowerCase().regex(EMAIL_RE, 'Enter a valid email address');
const id = z.uuid(), none = z.preprocess((v) => (v === '' ? null : v), z.uuid().nullable()), hours = z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().int().min(1).max(8760).nullable());
const day = z.preprocess((v) => (v === '' ? null : v), z.iso.date().nullable());
const template = (v: string, ctx: z.RefinementCtx) => {
  for (const [, k] of v.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) if (![...PLACEHOLDERS, 'our_email'].includes(k)) ctx.addIssue({ code: 'custom', message: `{{${k}}} is not a known placeholder` });
};
/** A password typed by the administrator. Empty means: email a link (new login) or keep the present password (existing login). */
const login = { password: z.string().max(200, 'Use at most 200 characters.').default(''), must_change: z.boolean().default(true) };
export const schemas = {
  organisations: z.object({ name: t('Name'), contact_email: z.union([z.literal(''), email]).default(''), contact_phone: opt(40), address: opt(), relationship_manager_id: none, active: z.boolean().default(true) }),
  clients: z.object({ name: t('Name'), email, phone: opt(40), org_id: z.uuid('Choose the organisation'), designation: opt(100), ...login, email_notifications: z.boolean().default(true), active: z.boolean().default(true) }),
  employees: z.object({ name: t('Name'), email, phone: opt(40), designation: opt(100), role: z.enum(['employee', 'super_admin']), can_view_all: z.boolean().default(false), org_ids: z.array(id).default([]), ...login, email_notifications: z.boolean().default(true), active: z.boolean().default(true) }),
  policies: z.object({ org_id: z.uuid('Choose the organisation'), insurer_id: z.uuid('Choose the insurance company'), policy_number: t('Policy number', 60), policy_type: t('Policy type', 80), insured_name: t('Insured name'), start_date: day, end_date: day, verified: z.boolean().default(true), active: z.boolean().default(true) })
    .refine((p) => !p.start_date || !p.end_date || p.end_date >= p.start_date, { message: 'The end date is before the start date', path: ['end_date'] }),
  insurers: z.object({ name: t('Name'), endorsement_email: z.union([z.literal(''), email]).default(''), cc: z.array(email).max(20).default([]), senders: z.array(email).max(50).default([]),
    sender_domains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter domains like insurer.com')).max(20).default([])
      .refine((d) => !d.some((x) => /^(gmail|yahoo|outlook|hotmail|rediffmail|shareindia)\./.test(x)), 'Public email domains and your own domain cannot identify an insurer. Add the full address under known senders.'),
    policy_types: z.array(z.string()).default([]), type_ids: z.array(id).default([]),
    subject_format: t('Subject format', 300).superRefine(template).refine((s) => /\{\{\s*reference\s*\}\}/.test(s), 'The subject must contain {{reference}}, so that replies can be matched'), email_template: t('Email template', 8000).superRefine(template).refine((s) => /\{\{\s*(details|reference)\s*\}\}/.test(s), 'The template must contain {{details}}'),
    bulk_mode: z.enum(['individual', 'consolidated']), sla_hours: hours, active: z.boolean().default(true) }),
  types: z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/, 'Use capital letters, numbers and _ in the code'), name: t('Name', 100), description: opt(300), policy_types: z.array(z.string()).default([]), fields: z.array(field).max(40), bulk_enabled: z.boolean().default(true), sla_hours: hours, sort: z.coerce.number().int().min(0).max(9999).default(100), active: z.boolean().default(true) })
    .refine((x) => new Set(x.fields.map((f) => f.key)).size === x.fields.length && new Set(x.fields.map((f) => f.label.toLowerCase())).size === x.fields.length, { message: 'Two fields have the same name', path: ['fields'] })
    .refine((x) => !x.fields.some((f) => ['effective date', 'remarks'].includes(f.label.toLowerCase())), { message: 'Effective Date and Remarks are already part of every form', path: ['fields'] }),
};
export type Resource = keyof typeof schemas;
const TABLE: Record<Resource, string> = { organisations: 'organisations', clients: 'users', employees: 'users', policies: 'policies', insurers: 'insurance_companies', types: 'endorsement_types' };

/** Inserts or updates the given columns. Column names come from the code above, never from the request. */
async function write(tx: Tx, table: string, row: Record<string, unknown>, id?: string) {
  const k = Object.keys(row), v = Object.values(row).map((x, i) => (k[i] === 'fields' ? JSON.stringify(x) : x));
  const r = id ? await tx.one<{ id: string }>(`UPDATE ${table} SET ${k.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...v]) : await tx.one<{ id: string }>(`INSERT INTO ${table} (${k.join(', ')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, v);
  if (!r) throw notFound(); return r.id;
}
const relink = async (tx: Tx, table: string, own: string, id: string, other: string, ids: string[]) => {
  await tx.run(`DELETE FROM ${table} WHERE ${own} = $1 AND ${other} <> ALL($2::uuid[])`, [id, ids]);
  await tx.run(`INSERT INTO ${table} (${own}, ${other}) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`, [id, ids]);
};
export async function save(a: Actor, kind: Resource, raw: unknown, id?: string): Promise<{ id: string; link?: string }> {
  const d = schemas[kind].parse(raw) as any;
  let invite = false, hash = '';
  if (d.password) {
    if (id === a.userId) throw new AppError('Change your own password under My account.', 400, { password: 'Change your own password under My account.' });
    const p = passwordProblem(d.password, d.email); if (p) throw new AppError(p, 422, { password: p });
    hash = await hashPassword(d.password);
  }
  const out = await withCtx(a, async (tx) => {
    switch (kind) {
      case 'organisations': return write(tx, 'organisations', d, id);
      case 'policies': return write(tx, 'policies', d, id);
      case 'clients': case 'employees': {
        const { org_id, designation, can_view_all, org_ids, role = 'client', password: _, must_change, ...user } = d;
        if (id) {
          const old = await tx.one('SELECT role FROM users WHERE id = $1', [id]);
          if (!old || (old.role === 'client') !== (kind === 'clients')) throw notFound('The login');
          if (id === a.userId && (!d.active || role !== 'super_admin')) throw new AppError('You cannot remove your own administrator access. Ask another super admin.');
        } else invite = !hash;
        const u = await write(tx, 'users', { ...user, role }, id);
        if (kind === 'clients') await tx.run('INSERT INTO clients (user_id, org_id, designation) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET org_id = excluded.org_id, designation = excluded.designation', [u, org_id, designation]);
        else { await tx.run('INSERT INTO employees (user_id, designation, can_view_all) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET designation = excluded.designation, can_view_all = excluded.can_view_all', [u, designation, can_view_all]); await relink(tx, 'employee_organisations', 'user_id', u, 'org_id', org_ids); }
        if (hash) { await tx.elevate(); await storePassword(tx, u, hash, { by: a.userId, temporary: must_change }); }
        return u;
      }
      case 'insurers': {
        const { cc, senders, type_ids, ...row } = d, i = await write(tx, 'insurance_companies', row, id);
        for (const [k, list] of [['cc', cc], ['sender', senders]] as const) {
          await tx.run('DELETE FROM insurance_company_contacts WHERE insurer_id = $1 AND kind = $2 AND email <> ALL($3)', [i, k, list]);
          await tx.run('INSERT INTO insurance_company_contacts (insurer_id, kind, email) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING', [i, k, list]);
        }
        await relink(tx, 'insurance_company_types', 'insurer_id', i, 'type_id', type_ids); return i;
      }
      case 'types': {
        const i = await write(tx, 'endorsement_types', d, id);
        // Changed questions mean a new template version, so files made from the old one are recognised and refused
        const cur = await tx.one('SELECT id, version, columns = $2::jsonb same FROM bulk_upload_templates WHERE type_id = $1 AND active', [i, JSON.stringify(d.fields)]);
        if (!cur?.same) { await tx.run('UPDATE bulk_upload_templates SET active = false WHERE type_id = $1 AND active', [i]); await tx.run('INSERT INTO bulk_upload_templates (type_id, version, columns) SELECT $1, coalesce(max(version), 0) + 1, $2::jsonb FROM bulk_upload_templates WHERE type_id = $1', [i, JSON.stringify(d.fields)]); }
        return i;
      }
    }
  });
  return { id: out, link: invite ? await sendPasswordLink(out, 'invite') : undefined };
}
const LIST: Record<Resource, string> = {
  organisations: `SELECT o.*, person_name(o.relationship_manager_id) manager, (SELECT count(*) FROM clients c WHERE c.org_id = o.id) logins, (SELECT count(*) FROM policies p WHERE p.org_id = o.id) policies FROM organisations o ORDER BY o.name`,
  clients: `SELECT u.*, c.org_id, c.designation, o.name org FROM users u JOIN clients c ON c.user_id = u.id JOIN organisations o ON o.id = c.org_id ORDER BY o.name, u.name`,
  employees: `SELECT u.*, coalesce(e.designation, '') designation, coalesce(e.can_view_all, false) can_view_all, ARRAY(SELECT org_id FROM employee_organisations x WHERE x.user_id = u.id) org_ids FROM users u LEFT JOIN employees e ON e.user_id = u.id WHERE u.role <> 'client' ORDER BY u.name`,
  policies: `SELECT p.*, o.name org, i.name insurer FROM policies p JOIN organisations o ON o.id = p.org_id JOIN insurance_companies i ON i.id = p.insurer_id ORDER BY p.verified, o.name, p.policy_number LIMIT 5000`,
  insurers: `SELECT i.*, ARRAY(SELECT email FROM insurance_company_contacts c WHERE c.insurer_id = i.id AND kind = 'cc') cc, ARRAY(SELECT email FROM insurance_company_contacts c WHERE c.insurer_id = i.id AND kind = 'sender') senders, ARRAY(SELECT type_id FROM insurance_company_types x WHERE x.insurer_id = i.id) type_ids, (SELECT count(*) FROM insurer_formats f WHERE f.insurer_id = i.id AND f.active) formats FROM insurance_companies i ORDER BY i.name`,
  types: `SELECT t.*, (SELECT version FROM bulk_upload_templates b WHERE b.type_id = t.id AND b.active) template_version FROM endorsement_types t ORDER BY t.sort, t.name`,
};
export const list = (tx: Tx, kind: Resource) => tx.all(LIST[kind]);
export const isResource = (k: string): k is Resource => Object.hasOwn(TABLE, k);

const CONFIG: Record<string, z.ZodType> = {
  policy_types: z.array(t('Policy type', 80)).min(1), auto_send: z.boolean(), default_sla_hours: z.coerce.number().int().min(1).max(8760), auto_apply_statuses: z.array(z.enum(STATUSES).refine((s) => ['acknowledged', 'under_process', 'info_required', 'on_hold', 'approved', 'completed', 'rejected'].includes(s))),
  match_threshold: z.coerce.number().min(0.7, 'Below 0.7 the wrong endorsement could be updated').max(1), ai_enabled: z.boolean(), ai_threshold: z.coerce.number().min(0.5).max(1), max_email_attempts: z.coerce.number().int().min(1).max(20),
  client_email_events: z.array(z.enum(['submitted', 'sent', 'info_required', 'response', 'completed', 'rejected'])), staff_email_events: z.array(z.enum(['new', 'email_sent', 'email_failed', 'response', 'client_reply', 'overdue', 'unmatched'])),
};
export async function saveConfig(a: Actor, raw: Record<string, unknown>) {
  await withCtx(a, async (tx) => {
    for (const [k, v] of Object.entries(raw)) { if (!Object.hasOwn(CONFIG, k)) throw notFound('The setting'); await tx.run('UPDATE workflow_configurations SET value = $2::jsonb, updated_at = now() WHERE key = $1', [k, JSON.stringify(CONFIG[k].parse(v))]); }
  });
}
