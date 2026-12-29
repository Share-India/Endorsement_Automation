// Creates the database and the restricted app login if missing, then applies new files from db/migrations in order.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { env } from '../lib/env';

export async function migrate(log = console.log) {
  const owner = new URL(env.migrationUrl), app = new URL(env.databaseUrl);
  const user = decodeURIComponent(app.username), password = decodeURIComponent(app.password), db = owner.pathname.slice(1);
  if (user === decodeURIComponent(owner.username)) throw new Error('DATABASE_URL must use a different login than MIGRATION_DATABASE_URL, otherwise row-level security does not apply.');
  const first = new pg.Client({ connectionString: env.migrationUrl });
  try { await first.connect(); await first.end(); } catch (e: any) {
    if (e.code !== '3D000') throw e; // database does not exist
    const u = new URL(owner); u.pathname = '/postgres';
    const c = new pg.Client({ connectionString: u.href }); await c.connect();
    await c.query(`CREATE DATABASE ${pg.escapeIdentifier(db)} ENCODING 'UTF8' TEMPLATE template0`); await c.end();
    log(`Created database ${db}`);
  }
  const c = new pg.Client({ connectionString: env.migrationUrl });
  await c.connect();
  try {
    await c.query('SELECT pg_advisory_lock(815001)');
    const id = pg.escapeIdentifier(user), pw = pg.escapeLiteral(password);
    const exists = (await c.query('SELECT rolsuper OR rolbypassrls AS unsafe FROM pg_roles WHERE rolname = $1', [user])).rows[0];
    if (exists?.unsafe) throw new Error(`The login ${user} can bypass row-level security. Use an ordinary login in DATABASE_URL.`);
    await c.query(`${exists ? 'ALTER' : 'CREATE'} ROLE ${id} LOGIN PASSWORD ${pw}`);
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const dir = path.resolve('db/migrations');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query('BEGIN');
      try { await c.query(fs.readFileSync(path.join(dir, f), 'utf8')); await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]); await c.query('COMMIT'); }
      catch (e: any) { await c.query('ROLLBACK'); throw new Error(`${f}: ${e.message}`); }
      log(`Applied ${f}`);
    }
    await c.query(`GRANT USAGE ON SCHEMA public TO ${id}; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${id}; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${id};
      REVOKE ALL ON schema_migrations FROM ${id}; REVOKE INSERT, UPDATE, DELETE ON insurer_directory FROM ${id};
      REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs, endorsement_status_history, email_processing_logs FROM ${id};`);
  } finally { await c.end(); }
  log('Database is up to date.');
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/migrate.ts')) migrate().catch((e) => { console.error(e.message); process.exit(1); });
