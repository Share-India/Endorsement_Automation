// Demo data for development. All companies, people and addresses are invented; .test addresses can never receive email.
import { asSystem, pool, type Tx } from '../lib/db';
import { hashPassword } from '../lib/password';
import { DEFAULT_SUBJECT, DEFAULT_TEMPLATE } from '../lib/email/requests';

export async function seed(password: string) {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo data is not for production. Use npm run admin:create.');
  if (password.length < 10) throw new Error('Set SEED_PASSWORD in .env (10 characters or more).');
  const hash = await hashPassword(password);
  await asSystem(async (tx: Tx) => {
    if (await tx.one('SELECT 1 FROM users')) throw new Error('The database already has users. Nothing was changed.');
    const user = async (name: string, email: string, role: string, extra: { org?: string; all?: boolean; designation?: string } = {}) => {
      const { id } = (await tx.one('INSERT INTO users (name, email, role, must_change_password) VALUES ($1,$2,$3,false) RETURNING id', [name, email, role]))!;
      await tx.run('INSERT INTO user_credentials (user_id, password_hash) VALUES ($1,$2)', [id, hash]);
      if (role === 'client') await tx.run('INSERT INTO clients VALUES ($1,$2,$3)', [id, extra.org, extra.designation ?? 'HR Manager']); else await tx.run('INSERT INTO employees VALUES ($1,$2,$3)', [id, extra.designation ?? '', !!extra.all]);
      return id as string;
    };
    await user('Demo Super Admin', 'admin@portal.test', 'super_admin', { all: true, designation: 'Administrator' });
    const lead = await user('Demo Team Lead', 'lead@portal.test', 'employee', { all: true, designation: 'Service Lead' }), exec = await user('Demo Executive', 'executive@portal.test', 'employee', { designation: 'Service Executive' });
    const org = async (name: string, rm: string, domain: string) => (await tx.one('INSERT INTO organisations (name, relationship_manager_id, contact_email) VALUES ($1,$2,$3) RETURNING id', [name, rm, `hr@${domain}`]))!.id as string;
    const a = await org('Aarohan Textiles Pvt Ltd', lead, 'aarohan.test'), b = await org('Bluepeak Logistics Ltd', exec, 'bluepeak.test');
    await user('Demo Client A', 'hr@aarohan.test', 'client', { org: a }); await user('Demo Client B', 'hr@bluepeak.test', 'client', { org: b, designation: 'Fleet Manager' });
    const insurer = async (name: string, domain: string, mode: string, cc: string[] = []) => {
      const { id } = (await tx.one('INSERT INTO insurance_companies (name, endorsement_email, sender_domains, subject_format, email_template, bulk_mode) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [name, `endorsements@${domain}`, [domain], DEFAULT_SUBJECT, DEFAULT_TEMPLATE, mode]))!;
      for (const c of cc) await tx.run(`INSERT INTO insurance_company_contacts (insurer_id, kind, email) VALUES ($1,'cc',$2)`, [id, c]); return id as string;
    };
    const i1 = await insurer('Suraksha General Insurance (Demo)', 'suraksha.test', 'individual', ['corporate@suraksha.test']), i2 = await insurer('Nirvaan Health Insurance (Demo)', 'nirvaan.test', 'consolidated');
    for (const p of [[a, i1, 'SGI-GMC-10045871', 'Group Health (GMC)', 'Aarohan Textiles Pvt Ltd'], [a, i2, 'NHI/GPA/2026/55210', 'Group Personal Accident (GPA)', 'Aarohan Textiles Pvt Ltd'], [b, i1, 'SGI-FLT-20093312', 'Motor / Fleet', 'Bluepeak Logistics Ltd'], [b, i2, 'NHI/GMC/2026/77104', 'Group Health (GMC)', 'Bluepeak Logistics Ltd']])
      await tx.run(`INSERT INTO policies (org_id, insurer_id, policy_number, policy_type, insured_name, start_date, end_date) VALUES ($1,$2,$3,$4,$5, current_date - 90, current_date + 275)`, p);
  });
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/seed.ts')) seed(process.env.SEED_PASSWORD ?? '').then(() => console.log('Demo data added. Logins: admin@portal.test, lead@portal.test, executive@portal.test, hr@aarohan.test, hr@bluepeak.test. Password: SEED_PASSWORD in .env.')).catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool().end());
