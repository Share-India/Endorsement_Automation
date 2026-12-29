import pg from 'pg';
import { env } from './env';

pg.types.setTypeParser(1082, (v) => v);           // date: keep as YYYY-MM-DD
pg.types.setTypeParser(20, (v) => Number(v));     // bigint: counts and log ids
pg.types.setTypeParser(1700, (v) => Number(v));   // numeric: averages

export type Role = 'client' | 'employee' | 'super_admin';
export type Actor = { userId: string; role: Role; orgId: string | null };
export type Ctx = Actor | 'system';
type Row = Record<string, any>;

export type Tx = {
  all<T = Row>(sql: string, args?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, args?: unknown[]): Promise<T | undefined>;
  run(sql: string, args?: unknown[]): Promise<number>;
  /** Who is acting. Stays the same after elevate(), so the audit trail names the person. */
  actor: Actor | null;
  /** Lets the rest of the transaction write what the actor may not (history, emails, notifications). Call it only after the actor's own access was checked. */
  elevate(): Promise<void>;
};

const g = globalThis as unknown as { __pool?: pg.Pool };
export const pool = () => (g.__pool ??= (() => {
  const p = new pg.Pool({ connectionString: env.databaseUrl, max: 12, idleTimeoutMillis: 30_000 });
  p.on('error', (e) => console.error('Database connection lost:', e.message));
  return p;
})());

/** The only way to reach the database: one transaction, with the caller's identity set for row-level security. */
export async function withCtx<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  const actor = ctx === 'system' ? null : ctx;
  const tx: Tx = {
    all: async (q, a) => (await c.query(q, a as any[])).rows as any,
    one: async (q, a) => (await c.query(q, a as any[])).rows[0] as any,
    run: async (q, a) => (await c.query(q, a as any[])).rowCount ?? 0,
    actor,
    elevate: async () => { await c.query("SELECT set_config('app.role', 'system', true)"); },
  };
  let broken: Error | undefined;
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.role', $1, true), set_config('app.actor_role', $1, true), set_config('app.user_id', $2, true), set_config('app.org_id', $3, true)",
      [actor?.role ?? 'system', actor?.userId ?? '', actor?.orgId ?? '']);
    const out = await fn(tx);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch((x) => { broken = x; });
    throw e;
  } finally { c.release(broken); }
}
export const asSystem = <T>(fn: (tx: Tx) => Promise<T>) => withCtx('system', fn);

/** Runs a job only if no other process is running it. Returns null when it was busy. */
export async function exclusive<T>(job: string, fn: () => Promise<T>): Promise<T | null> {
  const c = await pool().connect();
  try {
    const { rows } = await c.query('SELECT pg_try_advisory_lock(hashtext($1)) ok', [job]);
    if (!rows[0].ok) return null;
    try { return await fn(); } finally { await c.query('SELECT pg_advisory_unlock(hashtext($1))', [job]); }
  } finally { c.release(); }
}

export async function config(tx: Tx): Promise<WorkflowConfig> {
  const rows = await tx.all<{ key: string; value: any }>('SELECT key, value FROM workflow_configurations');
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as WorkflowConfig;
}
export type WorkflowConfig = {
  policy_types: string[]; auto_send: boolean; default_sla_hours: number; auto_apply_statuses: string[]; match_threshold: number;
  ai_enabled: boolean; ai_threshold: number; max_email_attempts: number; client_email_events: string[]; staff_email_events: string[];
};
