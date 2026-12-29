import type { Tx } from './db';
import { STATUSES, type Status } from './status';

export type Filters = { q?: string; status?: string; insurer?: string; org?: string; type?: string; policyType?: string; assigned?: string; view?: string; from?: string; to?: string; sort?: string; dir?: string; page?: string };
export type EndorsementRow = { id: string; ref: string; status: Status; info_kind: string | null; org_id: string; org: string; insurer: string; type: string; policy_number: string; policy_type: string; insured_name: string; description: string; effective_date: string; created_at: Date; updated_at: Date; status_changed_at: Date;
  sla_due_at: Date; assigned_to: string | null; assignee: string | null; attention: string; insurer_response: string; batch_id: string | null; batch_ref: string | null; overdue: boolean; sent_at: Date | null; closed_at: Date | null };
const OVERDUE = `(e.status NOT IN ('completed','rejected','info_required') AND e.sla_due_at < now())`;
const FROM = `FROM endorsements e JOIN organisations o ON o.id = e.org_id JOIN insurer_directory i ON i.id = e.insurer_id JOIN endorsement_types t ON t.id = e.type_id JOIN policies p ON p.id = e.policy_id LEFT JOIN endorsement_batches b ON b.id = e.batch_id`;
const SELECT = `SELECT e.id, e.ref, e.status, e.info_kind, e.org_id, o.name org, i.name insurer, t.name type, p.policy_number, p.policy_type, e.insured_name, e.description, e.effective_date, e.created_at, e.updated_at, e.status_changed_at, e.sla_due_at,
  e.assigned_to, person_name(e.assigned_to) assignee, e.attention, e.insurer_response, e.batch_id, b.ref batch_ref, ${OVERDUE} overdue, e.sent_at, e.closed_at ${FROM}`;
const DAY = `(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
/** The dashboard tiles and the list use the same definitions, so a tile always opens the list it counted. */
export const VIEWS: Record<string, string> = {
  today: `e.created_at >= ${DAY}`, pending: `e.status IN ('submitted','sent','acknowledged')`, with_insurer: `e.status IN ('sent','acknowledged','under_process','on_hold','approved')`, not_sent: `e.status = 'submitted'`,
  processing: `e.status IN ('under_process','info_submitted','on_hold','approved')`, client: `e.status = 'info_required'`, review: `e.status = 'info_submitted'`, overdue: OVERDUE, completed: `e.status = 'completed'`, rejected: `e.status = 'rejected'`,
  open: `e.status NOT IN ('completed','rejected')`, attention: `(e.attention <> '' OR e.status = 'info_submitted')`, unassigned: `(e.assigned_to IS NULL AND e.status NOT IN ('completed','rejected'))`,
};
const SORTS: Record<string, string> = { ref: 'e.ref', client: 'o.name', insurer: 'i.name', type: 't.name', created: 'e.created_at', effective: 'e.effective_date', status: 'e.status', updated: 'e.updated_at', pending: 'e.status_changed_at', assigned: 'assignee', policy: 'p.policy_number' };
const uuid = /^[0-9a-f-]{36}$/i, date = /^\d{4}-\d\d-\d\d$/;

export function where(f: Filters) {
  const w: string[] = [], a: unknown[] = [], add = (sql: string, v: unknown) => { a.push(v); w.push(sql.replaceAll('?', `$${a.length}`)); };
  if (f.q?.trim()) add(`(e.ref ILIKE ? OR p.policy_number ILIKE ? OR o.name ILIKE ? OR e.insured_name ILIKE ? OR b.ref ILIKE ? OR e.description ILIKE ?)`, `%${f.q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`);
  if (STATUSES.includes(f.status as Status)) add('e.status = ?', f.status);
  if (uuid.test(f.insurer ?? '')) add('e.insurer_id = ?', f.insurer);
  if (uuid.test(f.org ?? '')) add('e.org_id = ?', f.org);
  if (uuid.test(f.type ?? '')) add('e.type_id = ?', f.type);
  if (uuid.test(f.assigned ?? '')) add('e.assigned_to = ?', f.assigned);
  if (f.policyType) add('p.policy_type = ?', f.policyType);
  if (date.test(f.from ?? '')) add(`e.created_at >= (?::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`, f.from);
  if (date.test(f.to ?? '')) add(`e.created_at < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`, f.to);
  if (f.view && Object.hasOwn(VIEWS, f.view)) w.push(VIEWS[f.view]);
  return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', args: a };
}
export const PAGE = 25;
export async function listEndorsements(tx: Tx, f: Filters, all = false) {
  const w = where(f), sort = Object.hasOwn(SORTS, f.sort ?? '') ? SORTS[f.sort!] : 'e.created_at', dir = f.dir === 'asc' ? 'ASC' : 'DESC';
  const total = (await tx.one<{ n: number }>(`SELECT count(*) n ${FROM} ${w.sql}`, w.args))!.n, pages = Math.max(1, Math.ceil(total / PAGE)), page = Math.min(pages, Math.max(1, parseInt(f.page ?? '1') || 1));
  const rows = await tx.all<EndorsementRow>(`${SELECT} ${w.sql} ORDER BY ${sort} ${dir} NULLS LAST, e.id ${dir} LIMIT ${all ? 20000 : PAGE} OFFSET ${all ? 0 : (page - 1) * PAGE}`, w.args);
  return { rows, total, page, pages };
}
export const counts = async (tx: Tx, views: string[]) => (await tx.one<Record<string, number>>(`SELECT count(*) total, ${views.map((v) => `count(*) FILTER (WHERE ${VIEWS[v]}) "${v}"`).join(', ')} FROM endorsements e`))!;
export const getEndorsement = (tx: Tx, id: string) => tx.one<EndorsementRow & { details: Record<string, string>; remarks: string; fields: any[]; type_id: string; first_response_at: Date | null; policy_verified: boolean; submitted_name: string; policy_id: string; insurer_id: string }>(
  SELECT.replace(FROM, `, e.details, e.remarks, e.type_id, e.policy_id, e.insurer_id, e.first_response_at, p.verified policy_verified, person_name(e.submitted_by) submitted_name, coalesce(ft.questions, bt.columns, t.fields) fields ${FROM} LEFT JOIN bulk_upload_templates bt ON bt.id = b.template_id LEFT JOIN insurer_formats ft ON ft.id = e.format_id`) + ' WHERE e.id = $1', [id]);
export const documentsOf = (tx: Tx, id: string, batchId: string | null) => tx.all(`SELECT d.id, d.category, d.file_name, d.mime, d.size, d.version, d.created_at, d.client_visible, d.forwarded_at, d.endorsement_id, coalesce(person_name(d.uploaded_by), 'Insurance company') uploader
  FROM endorsement_documents d WHERE d.endorsement_id = $1 OR (d.batch_id = $2 AND d.endorsement_id IS NULL) ORDER BY d.created_at DESC`, [id, batchId]);

export type Event = { at: Date; kind: 'status' | 'comment' | 'email' | 'document'; title: string; body: string; who: string; internal?: boolean; tone?: string; emailId?: string; emailStatus?: string; direction?: string; detail?: Record<string, any> };
/** One timeline from history, comments and emails. Row-level security already removed what this person may not see. */
export async function timeline(tx: Tx, id: string, staff: boolean): Promise<Event[]> {
  const h = await tx.all(`SELECT h.*, person_name(h.changed_by) who FROM endorsement_status_history h WHERE endorsement_id = $1`, [id]);
  const c = await tx.all(`SELECT c.*, person_name(c.author_id) who FROM endorsement_comments c WHERE endorsement_id = $1`, [id]);
  const m = await tx.all(`SELECT m.id, m.direction, m.kind, m.from_email, m.to_emails, m.cc_emails, m.subject, m.body_text, m.clean_text, m.status, m.last_error, m.attempts, m.client_visible, m.occurred_at, m.created_at, m.message_id
    FROM email_messages m JOIN email_message_endorsements l ON l.email_id = m.id WHERE l.endorsement_id = $1 AND m.kind IN ('request','batch_request','follow_up','inbound')`, [id]);
  const files = staff && m.length ? await tx.all('SELECT id, email_id, file_name, size, blocked FROM email_attachments WHERE email_id = ANY($1::uuid[])', [m.map((x) => x.id)]) : [];
  return [
    ...h.map((x): Event => ({ at: x.created_at, kind: 'status', title: x.to_status, body: x.note, who: x.source === 'insurer_email' ? (staff && x.who ? `Insurer email, confirmed by ${x.who}` : 'Insurance company') : x.source === 'system' ? 'System' : x.who ?? '' })),
    ...c.map((x): Event => ({ at: x.created_at, kind: 'comment', title: x.visibility === 'internal' ? 'Internal note' : 'Message', body: x.body, who: x.who ?? '', internal: x.visibility === 'internal' })),
    ...m.filter((x) => staff || x.direction === 'in' || x.status === 'sent').map((x): Event => ({ at: x.occurred_at ?? x.created_at, kind: 'email', direction: x.direction, emailId: x.id, emailStatus: x.status,
      title: x.direction === 'in' ? 'Reply from the insurance company' : x.kind === 'follow_up' ? 'Follow-up sent to the insurance company' : 'Request emailed to the insurance company',
      // Clients see what the insurer wrote, but not addresses, technical details or outgoing correspondence
      body: x.direction === 'in' ? x.clean_text || x.body_text : staff ? x.body_text : '', who: staff ? (x.direction === 'in' ? x.from_email : x.to_emails.join(', ')) : '',
      detail: staff ? { subject: x.subject, cc: x.cc_emails, error: x.last_error, attempts: x.attempts, visible: x.client_visible, messageId: x.message_id, files: files.filter((f) => f.email_id === x.id) } : undefined })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
}
/** Choices for filters and forms. Only what this person may see is returned. */
export async function choices(tx: Tx) {
  const [orgs, insurers, types, staff] = [await tx.all('SELECT id, name FROM organisations ORDER BY name'), await tx.all('SELECT id, name FROM insurer_directory ORDER BY name'), await tx.all('SELECT id, name FROM endorsement_types ORDER BY sort, name'),
    await tx.all(`SELECT id, name FROM users WHERE role <> 'client' AND active ORDER BY name`)] as { id: string; name: string }[][];
  return { orgs, insurers, types, staff };
}

export async function report(tx: Tx, f: Filters) {
  const w = where(f), q = <T = any>(sql: string) => tx.all<T>(sql.replace('$FROM', `${FROM} ${w.sql}`), w.args);
  const [totals] = await q(`SELECT count(*) total, count(*) FILTER (WHERE e.status = 'completed') completed, count(*) FILTER (WHERE e.status = 'rejected') rejected, count(*) FILTER (WHERE ${VIEWS.open}) pending, count(*) FILTER (WHERE ${OVERDUE}) overdue,
    avg(extract(epoch FROM e.closed_at - e.created_at) / 3600) FILTER (WHERE e.status = 'completed') turnaround, avg(extract(epoch FROM e.first_response_at - e.sent_at) / 3600) FILTER (WHERE e.first_response_at >= e.sent_at) response $FROM`);
  const group = (name: string, extra = '') => q(`SELECT ${name} AS name, count(*) total, count(*) FILTER (WHERE ${VIEWS.open}) open, count(*) FILTER (WHERE e.status = 'completed') completed, count(*) FILTER (WHERE ${OVERDUE}) overdue,
    avg(extract(epoch FROM e.closed_at - e.created_at) / 3600) FILTER (WHERE e.status = 'completed') turnaround, avg(extract(epoch FROM e.first_response_at - e.sent_at) / 3600) FILTER (WHERE e.first_response_at >= e.sent_at) response $FROM ${extra} GROUP BY 1 ORDER BY 2 DESC, 1`);
  const months = await q<{ month: string; received: number; completed: number }>(`SELECT to_char(e.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, count(*) received, count(*) FILTER (WHERE e.status = 'completed') completed $FROM GROUP BY 1 ORDER BY 1`);
  return { totals, months, insurers: await group('i.name'), clients: await group('o.name'), types: await group('t.name'), employees: await group(`coalesce(person_name(e.assigned_to), 'Not assigned')`) };
}
