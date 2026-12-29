import { config, type Tx } from './db';
import { env } from './env';
import { queueEmail } from './email/queue';

export type ClientEvent = 'submitted' | 'sent' | 'info_required' | 'response' | 'completed' | 'rejected';
export type StaffEvent = 'new' | 'email_sent' | 'email_failed' | 'response' | 'client_reply' | 'overdue' | 'unmatched';
type Note = { event: string; title: string; body?: string; link: string; endorsementId?: string; dedupe?: string; email?: boolean };
type Person = { id: string; name: string; email: string; email_notifications: boolean };

/** One delivery route. To add WhatsApp or SMS: write a channel and add it to `channels`. */
export type Channel = { name: string; deliver(tx: Tx, to: Person, n: Note, notificationId: string): Promise<void> };
const emailChannel: Channel = {
  name: 'email',
  async deliver(tx, to, n, notificationId) {
    if (!to.email_notifications) return;
    await queueEmail(tx, { kind: 'notification', key: `notification:${notificationId}`, to: [to.email], subject: n.title,
      body: `Dear ${to.name},\n\n${n.body || n.title}\n\nOpen in the portal: ${env.appUrl}${n.link}\n\nShare India Insurance Brokers\nThis is an automatic message.` });
  },
};
const channels: Channel[] = [emailChannel];

async function send(tx: Tx, people: Person[], n: Note, external: boolean) {
  for (const p of people) {
    const row = await tx.one<{ id: string }>(`INSERT INTO notifications (user_id, endorsement_id, event, title, body, link, dedupe_key) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`, [p.id, n.endorsementId ?? null, n.event, n.title, n.body ?? '', n.link, n.dedupe ?? null]);
    if (row && external) for (const c of channels) await c.deliver(tx, p, n, row.id);
  }
}
/** Tells every active login of the client organisation. Needs an elevated transaction. */
export async function notifyClient(tx: Tx, orgId: string, event: ClientEvent, n: Omit<Note, 'event'>) {
  const people = await tx.all<Person>('SELECT u.id, u.name, u.email, u.email_notifications FROM users u JOIN clients c ON c.user_id = u.id WHERE c.org_id = $1 AND u.active', [orgId]);
  await send(tx, people, { ...n, event }, n.email !== false && (await config(tx)).client_email_events.includes(event));
}
/** Tells the assigned employee. Without one: everyone who can see all clients, or else the super admins. */
export async function notifyStaff(tx: Tx, assignedTo: string | null, event: StaffEvent, n: Omit<Note, 'event'>) {
  const cols = 'u.id, u.name, u.email, u.email_notifications';
  let people = assignedTo ? await tx.all<Person>(`SELECT ${cols} FROM users u WHERE id = $1 AND active`, [assignedTo]) : [];
  if (!people.length) people = await tx.all<Person>(`SELECT ${cols} FROM users u JOIN employees e ON e.user_id = u.id WHERE u.active AND e.can_view_all`);
  if (!people.length) people = await tx.all<Person>(`SELECT ${cols} FROM users u WHERE active AND role = 'super_admin'`);
  await send(tx, people, { ...n, event }, n.email !== false && (await config(tx)).staff_email_events.includes(event));
}
