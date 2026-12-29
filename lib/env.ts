import path from 'node:path';

const s = (k: string, d = '') => (process.env[k] ?? '').trim() || d;

/** Every setting that comes from the environment. Read lazily so scripts and tests can set values first. */
export const env = {
  get appUrl() { return s('APP_URL', 'http://localhost:3000').replace(/\/$/, ''); },
  get storageDir() { return path.resolve(/*turbopackIgnore: true*/ s('STORAGE_DIR', './storage')); },
  get databaseUrl() { const v = s('DATABASE_URL'); if (!v) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.'); return v; },
  get migrationUrl() { const v = s('MIGRATION_DATABASE_URL'); if (!v) throw new Error('MIGRATION_DATABASE_URL is not set. Copy .env.example to .env.'); return v; },
  get automationToken() { return s('AUTOMATION_TOKEN'); },
  get geminiKey() { return s('GEMINI_API_KEY'); },
  get geminiModel() { return s('GEMINI_MODEL', 'gemini-flash-latest'); },
  mail: {
    get live() { return s('MAIL_MODE', 'off') === 'live'; },
    get address() { return s('MAIL_ADDRESS', 'service.ins@shareindia.co.in').toLowerCase(); },
    get fromName() { return s('MAIL_FROM_NAME', 'Share India Insurance Brokers'); },
    get smtp() { return { host: s('SMTP_HOST'), port: +s('SMTP_PORT', '465') }; },
    get imap() { return { host: s('IMAP_HOST'), port: +s('IMAP_PORT', '993') }; },
    get user() { return s('MAIL_USER') || this.address; },
    get password() { return s('MAIL_PASSWORD'); },
    get oauth() { return { url: s('MAIL_OAUTH_TOKEN_URL'), id: s('MAIL_OAUTH_CLIENT_ID'), secret: s('MAIL_OAUTH_CLIENT_SECRET'), refresh: s('MAIL_OAUTH_REFRESH_TOKEN') }; },
    get redirectAllTo() { return s('MAIL_REDIRECT_ALL_TO'); },
    get saveSent() { return s('MAIL_SAVE_SENT', 'true') === 'true'; },
    get backfillDays() { return +s('IMAP_BACKFILL_DAYS', '0'); },
    /** Only the local test mail server (npm run mail:dev) may be used without encryption. */
    isLocal: (host: string) => host === 'localhost' || host === '127.0.0.1',
  },
};
