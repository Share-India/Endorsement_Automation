import type { Tx } from '../db';

export type Match = { ids: string[]; confidence: number; reason: string; candidates: { id: string; ref: string; org: string; why: string }[]; insurerId: string | null };
type Cand = { id: string; ref: string; org_id: string; org: string; insurer_id: string; policy_number: string; status: string };
const COLS = 'e.id, e.ref, e.org_id, o.name org, e.insurer_id, p.policy_number, e.status FROM endorsements e JOIN organisations o ON o.id = e.org_id JOIN policies p ON p.id = e.policy_id';

/** Finds SI-END-2026-000001, also when it was retyped with spaces or other dashes. */
export const findRefs = (t: string) => [...new Set([...t.matchAll(/\bSI\s*[-–—_/ ]\s*END\s*[-–—_/ ]\s*(\d{4})\s*[-–—_/ ]\s*(\d{6})\b/gi)].map((m) => `SI-END-${m[1]}-${m[2]}`))];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The number must stand alone: 4471 must not match inside 9944710. */
const mentions = (text: string, n: string) => { const c = n.replace(/[^a-z0-9]/gi, ''); return c.length >= 5 && new RegExp(`(?<![a-z0-9])${[...c].join('[-\\s/._]*')}(?![a-z0-9])`, 'i').test(text); };

/** Which insurers write from this address: a listed sender or endorsement address first, then a listed domain. */
export async function insurersOf(tx: Tx, from: string) {
  const domain = from.split('@')[1] ?? '';
  const exact = await tx.all<{ id: string }>(`SELECT id FROM insurance_companies WHERE lower(endorsement_email) = $1 UNION SELECT insurer_id FROM insurance_company_contacts WHERE email = $1 AND kind = 'sender'`, [from]);
  if (exact.length) return exact.map((r) => r.id);
  return (await tx.all<{ id: string }>(`SELECT id FROM insurance_companies WHERE EXISTS (SELECT 1 FROM unnest(sender_domains) d WHERE $1 = lower(d) OR $1 LIKE '%.' || lower(d))`, [domain])).map((r) => r.id);
}

export async function matchEmail(tx: Tx, m: { from: string; subject: string; fresh: string; full: string; threadIds: string[] }): Promise<Match> {
  const insurers = await insurersOf(tx, m.from), own = `${m.subject}\n${m.fresh}`;
  const inText = findRefs(m.fresh), refs = inText.length ? inText : findRefs(m.subject).length ? findRefs(m.subject) : findRefs(m.full);
  const byRef = refs.length ? await tx.all<Cand>(`SELECT ${COLS} WHERE e.ref = ANY($1)`, [refs]) : [];
  // The nearest known email in the conversation decides
  let byThread: Cand[] = [];
  for (const id of m.threadIds) { byThread = await tx.all<Cand>(`SELECT ${COLS} JOIN email_message_endorsements l ON l.endorsement_id = e.id JOIN email_messages x ON x.id = l.email_id WHERE x.message_id = $1`, [id]); if (byThread.length) break; }
  const open = insurers.length ? await tx.all<Cand>(`SELECT ${COLS} WHERE e.insurer_id = ANY($1::uuid[]) AND e.status NOT IN ('completed','rejected')`, [insurers]) : [];
  const byPolicy = open.filter((c) => mentions(own, c.policy_number)), named = (c: Cand) => norm(own).includes(norm(c.org).replace(/(privatelimited|pvtltd|limited|ltd|llp)$/, ''));
  const pool = new Map<string, { c: Cand; why: string[] }>();
  const add = (list: Cand[], why: string) => list.forEach((c) => { const p = pool.get(c.id) ?? { c, why: [] }; p.why.push(why); pool.set(c.id, p); });
  add(byRef, 'reference number'); add(byThread, 'same conversation'); add(byPolicy, 'policy number');
  const candidates = [...pool.values()].sort((a, b) => b.why.length - a.why.length).slice(0, 25).map(({ c, why }) => ({ id: c.id, ref: c.ref, org: c.org, why: why.join(', ') }));
  const insurerId = insurers.length === 1 ? insurers[0] : null;
  const no = (reason: string, confidence = 0): Match => ({ ids: [], confidence, reason, candidates, insurerId });
  const yes = (c: Cand, confidence: number, reason: string): Match => {
    if (!insurers.length) return no('The sender is not a known address of an insurance company', 0.5);
    if (!insurers.includes(c.insurer_id)) return no(`The sender belongs to another insurance company than ${c.ref}`, 0.2);
    return { ids: [c.id], confidence, reason, candidates, insurerId: c.insurer_id };
  };
  if (refs.length > byRef.length) return no('The email mentions a reference number that does not exist', 0.2);
  if (byRef.length > 1) return no(`The email mentions ${byRef.length} endorsements`, 0.5);
  if (byRef.length === 1) {
    const c = byRef[0];
    if (byThread.length && !byThread.some((t) => t.id === c.id)) return no(`The reference ${c.ref} and the conversation point to different endorsements`, 0.3);
    if (byPolicy.length && !byPolicy.some((p) => p.policy_number === c.policy_number) && !mentions(own, c.policy_number)) return no(`The email has the reference ${c.ref} but the policy number of another request`, 0.3);
    return yes(c, byThread.length ? 0.99 : 0.95, `Reference number${byThread.length ? ' and conversation' : ''}`);
  }
  if (byThread.length > 1) return no(`The conversation is about ${byThread.length} endorsements`, 0.5);
  if (byThread.length === 1) {
    if (byPolicy.length && !byPolicy.some((p) => p.id === byThread[0].id)) return no('The conversation and the policy number point to different endorsements', 0.3);
    return yes(byThread[0], 0.92, 'Conversation');
  }
  if (byPolicy.length === 1) return named(byPolicy[0]) ? yes(byPolicy[0], 0.85, 'Policy number and client name; the only open request on this policy') : no('Only the policy number matches', 0.65);
  if (byPolicy.length > 1) return no(`The policy has ${byPolicy.length} open requests`, 0.4);
  return no(insurers.length ? 'No reference number, conversation or policy number was recognised' : 'Nothing in the email matches an endorsement');
}
