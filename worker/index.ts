// Background worker: sends the queue, reads the inbox, checks time limits. Run it next to the web app, or let n8n call /api/automation instead. Both together are safe.
import { pool } from '../lib/db';
import { processOutbox } from '../lib/email/outbox';
import { pollInbox } from '../lib/email/inbound';
import { cleanUp, slaReminders } from '../lib/jobs';

const say = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
let stopping = false;
function every(name: string, seconds: number, job: () => Promise<unknown>) {
  let running: Promise<void> = Promise.resolve();
  const loop = () => { if (stopping) return; running = job().then((r) => { const s = JSON.stringify(r); if (r && /:[1-9]|"note":"[^"]/.test(s)) say(name, s); }, (e) => say(name, 'failed:', e.message)).then(() => { if (!stopping) setTimeout(loop, seconds * 1000).unref(); }); };
  loop(); return () => running;
}
const jobs = [every('outbox', 15, processOutbox), every('inbox', 60, pollInbox), every('sla', 900, slaReminders), every('cleanup', 3600, cleanUp)];
say('Worker started');
const keep = setInterval(() => {}, 1 << 30);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, async () => { if (stopping) return; stopping = true; clearInterval(keep); await Promise.all(jobs.map((j) => j())); await pool().end(); say('Worker stopped'); process.exit(0); });
