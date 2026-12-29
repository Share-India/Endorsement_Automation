import { asSystem, type Role, type Tx } from './db';
import { env } from './env';
import { AppError } from './errors';
import { queueEmail } from './email/queue';
import { hashPassword, newToken, passwordProblem, sha256, verifyPassword } from './password';

export const SESSION_HOURS = 12;
const MAX_TRIES = 6, LOCK_MIN = 15;
export type User = { id: string; name: string; email: string; role: Role; orgId: string | null; orgName: string | null; mustChange: boolean };

let decoy: Promise<string> | undefined;
export async function login(email: string, password: string) {
  const u = await asSystem((tx) => tx.one('SELECT u.id, u.active, u.role, c.password_hash, c.locked_until FROM users u JOIN user_credentials c ON c.user_id = u.id WHERE u.email = $1', [email.trim().toLowerCase()]));
  // The same work is done for an unknown address, so response time does not reveal who has a login
  const ok = await verifyPassword(password, u?.password_hash ?? (await (decoy ??= hashPassword(newToken()))));
  const bad = new AppError('The email or password is not correct.', 401);
  if (!u) throw bad;
  if (u.locked_until && u.locked_until > new Date()) throw new AppError(`Too many wrong attempts. Try again in ${LOCK_MIN} minutes, or reset your password.`, 429);
  if (!ok) {
    await asSystem((tx) => tx.run(`UPDATE user_credentials SET failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END, locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) END WHERE user_id = $1`, [u.id, MAX_TRIES, LOCK_MIN]));
    throw bad;
  }
  if (!u.active) throw new AppError('This login is not active. Contact Share India.', 403);
  const token = newToken();
  await asSystem(async (tx) => {
    await tx.run('UPDATE user_credentials SET failed_attempts = 0, locked_until = NULL WHERE user_id = $1', [u.id]);
    await tx.run('UPDATE users SET last_login_at = now() WHERE id = $1', [u.id]);
    await tx.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3))', [sha256(token), u.id, SESSION_HOURS]);
    await tx.run(`INSERT INTO audit_logs (actor_id, actor_role, action, entity, entity_id) VALUES ($1::uuid,$2,'login','users',$1::uuid::text)`, [u.id, u.role]);
  });
  return token;
}
/** Reads the session on every request, so a deactivated login stops working at once. */
export const userFromToken = (token: string) => asSystem((tx) => tx.one<User>(`SELECT u.id, u.name, u.email, u.role, u.must_change_password "mustChange", c.org_id "orgId", o.name "orgName" FROM sessions s JOIN users u ON u.id = s.user_id
  LEFT JOIN clients c ON c.user_id = u.id LEFT JOIN organisations o ON o.id = c.org_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active AND (u.role <> 'client' OR o.active)`, [sha256(token)]));
export const logout = (token: string) => asSystem((tx) => tx.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]));

export async function changePassword(userId: string, current: string, next: string, keepToken: string) {
  const u = (await asSystem((tx) => tx.one('SELECT u.email, c.password_hash FROM users u JOIN user_credentials c ON c.user_id = u.id WHERE u.id = $1', [userId])))!;
  if (!(await verifyPassword(current, u.password_hash))) throw new AppError('The current password is not correct.', 400);
  if (current === next) throw new AppError('Choose a password you have not used here before.');
  await setPassword(userId, u.email, next, keepToken);
}
async function setPassword(userId: string, email: string, next: string, keepToken = '') {
  const p = passwordProblem(next, email); if (p) throw new AppError(p);
  const hash = await hashPassword(next);
  await asSystem((tx) => storePassword(tx, userId, hash, { keepToken }));
}
/** Stores a new password, signs the person out elsewhere and cancels open links. `by` is the administrator who set it; `temporary` makes the person choose their own at the next sign-in. Needs system rights. */
export async function storePassword(tx: Tx, userId: string, hash: string, { keepToken = '', by, temporary = false }: { keepToken?: string; by?: string; temporary?: boolean }) {
  await tx.run('INSERT INTO user_credentials (user_id, password_hash) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET password_hash = excluded.password_hash, failed_attempts = 0, locked_until = NULL, updated_at = now()', [userId, hash]);
  await tx.run('UPDATE users SET must_change_password = $2 WHERE id = $1', [userId, temporary]);
  await tx.run('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, keepToken && sha256(keepToken)]);
  await tx.run('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
  await tx.run(`INSERT INTO audit_logs (actor_id, action, entity, entity_id) VALUES ($1::uuid,$2,'users',$3)`, [by ?? userId, by ? 'password_set_by_admin' : 'password_changed', userId]);
}
/** Emails a one-time link and returns it, so an admin can also hand it over personally. */
export async function sendPasswordLink(userId: string, reason: 'invite' | 'reset') {
  const token = newToken(), link = `${env.appUrl}/reset?token=${token}`, hours = reason === 'invite' ? 72 : 1;
  await asSystem(async (tx) => {
    const u = (await tx.one('SELECT name, email FROM users WHERE id = $1', [userId]))!;
    await tx.run('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
    await tx.run('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3))', [sha256(token), userId, hours]);
    await queueEmail(tx, { kind: 'account', key: `account:${sha256(token)}`, to: [u.email], subject: reason === 'invite' ? 'Your Share India Endorsement Portal login' : 'Reset your Endorsement Portal password',
      body: `Dear ${u.name},\n\n${reason === 'invite' ? 'A login was created for you on the Share India Endorsement Portal.' : 'A password reset was requested for your login.'}\n\nChoose your password here:\n${link}\n\nThe link works once and expires in ${hours} hour${hours > 1 ? 's' : ''}.${reason === 'reset' ? ' If you did not ask for this, ignore this email.' : ''}\n\nShare India Insurance Brokers` });
  });
  return link;
}
export async function forgotPassword(email: string) {
  const u = await asSystem((tx) => tx.one(`SELECT id FROM users u WHERE email = $1 AND active AND NOT EXISTS (SELECT 1 FROM password_resets r WHERE r.user_id = u.id AND r.used_at IS NULL AND r.created_at > now() - interval '2 minutes')`, [email.trim().toLowerCase()]));
  if (u) await sendPasswordLink(u.id, 'reset');
}
export async function resetPassword(token: string, next: string) {
  const r = await asSystem((tx) => tx.one('SELECT u.id, u.email FROM password_resets p JOIN users u ON u.id = p.user_id WHERE p.token_hash = $1 AND p.used_at IS NULL AND p.expires_at > now() AND u.active', [sha256(token)]));
  if (!r) throw new AppError('This link has expired or was already used. Ask for a new one.');
  await setPassword(r.id, r.email, next);
}
