import { asSystem, exclusive } from './db';
import { fmtSpan, todayIST } from './format';
import { notifyStaff } from './notify';

/** Reminds staff once a day about every endorsement past its time limit. Time spent waiting for the client does not count. */
export async function slaReminders() {
  return (await exclusive('sla', () => asSystem(async (tx) => {
    const rows = await tx.all(`SELECT e.id, e.ref, e.assigned_to, e.sla_due_at, o.name org, i.name insurer FROM endorsements e JOIN organisations o ON o.id = e.org_id JOIN insurance_companies i ON i.id = e.insurer_id
      WHERE e.status NOT IN ('completed','rejected','info_required') AND e.sla_due_at < now() ORDER BY e.sla_due_at`);
    const people = new Map<string | null, typeof rows>();
    for (const r of rows) {
      await notifyStaff(tx, r.assigned_to, 'overdue', { title: `${r.ref} is overdue by ${fmtSpan(Date.now() - +r.sla_due_at)}`, body: `${r.org}, ${r.insurer}`, link: `/endorsements/${r.id}`, endorsementId: r.id, dedupe: `sla:${r.id}:${todayIST()}`, email: false });
      people.set(r.assigned_to, [...(people.get(r.assigned_to) ?? []), r]);
    }
    // One summary email per person instead of one per endorsement
    for (const [who, list] of people) await notifyStaff(tx, who, 'overdue', { title: `${list.length} endorsement${list.length > 1 ? 's are' : ' is'} overdue`, body: list.slice(0, 50).map((r) => `${r.ref}: ${r.org}, ${r.insurer}`).join('\n'), link: '/desk/endorsements?view=overdue', dedupe: `sla-summary:${todayIST()}` });
    return { overdue: rows.length };
  }))) ?? { overdue: 0 };
}
export const cleanUp = () => asSystem(async (tx) => { await tx.run('DELETE FROM sessions WHERE expires_at < now()'); await tx.run(`DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'`); });
