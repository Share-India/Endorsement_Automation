// Creates the first super admin and prints a one-time link to choose the password.
// Usage: npm run admin:create -- "Full Name" name@shareindia.co.in
import { asSystem, pool } from '../lib/db';
import { sendPasswordLink } from '../lib/auth';
import { EMAIL_RE } from '../lib/fields';

const [name, mail] = process.argv.slice(2);
try {
  if (!name || !EMAIL_RE.test(mail ?? '')) throw new Error('Usage: npm run admin:create -- "Full Name" name@shareindia.co.in');
  const id = await asSystem(async (tx) => { const u = (await tx.one(`INSERT INTO users (name, email, role, must_change_password) VALUES ($1,$2,'super_admin',false) RETURNING id`, [name, mail.toLowerCase()]))!; await tx.run('INSERT INTO employees (user_id, designation, can_view_all) VALUES ($1,$2,true)', [u.id, 'Administrator']); return u.id as string; });
  console.log(`Super admin created. Open this link within 72 hours to choose the password:\n${await sendPasswordLink(id, 'invite')}`);
} catch (e: any) { console.error(e.code === '23505' ? 'A login with this email already exists.' : e.message); process.exitCode = 1; } finally { await pool().end(); }
