// A real PostgreSQL for development, kept in .devdb. Nothing is installed on the computer. Not for production.
import fs from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';
import { env } from '../lib/env';

const u = new URL(env.migrationUrl);
const dir = process.env.DEV_DB_DIR || '.devdb';
const db = new EmbeddedPostgres({ databaseDir: dir, user: u.username, password: decodeURIComponent(u.password), port: +u.port, persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: (e) => { if (e) console.error(String(e)); } });
if (!fs.existsSync(`${dir}/PG_VERSION`)) await db.initialise();
await db.start();
console.log(`PostgreSQL is running on port ${u.port}. Press Ctrl+C to stop.`);
const stop = async () => { await db.stop(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
