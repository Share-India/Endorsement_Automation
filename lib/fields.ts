import { todayIST } from './format';

export type Field = {
  key: string; label: string; type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'email' | 'phone'; required: boolean;
  options?: string[]; min?: number; max?: number; pattern?: string; help?: string;
  past?: boolean;      // a date that cannot be in the future
  identity?: boolean;  // identity fields together tell two records apart, for finding duplicates
};
export const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Accepts 2026-12-31, 31-12-2026, 31/12/2026, 31-Dec-2026, 31 December 2026 and real Excel dates. Returns YYYY-MM-DD, or null when it is not a real date. */
export function parseDate(v: unknown): string | null {
  if (v instanceof Date) return isNaN(+v) ? null : v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), n = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/), w = s.match(/^(\d{1,2})[-/. ]+([a-z]{3,9})[-/., ]+(\d{4})$/i);
  const [y, mo, d] = m ? [+m[1], +m[2], +m[3]] : n ? [+n[3], +n[2], +n[1]] : w ? [+w[3], MONTHS.findIndex((x) => x === w[2].toLowerCase().slice(0, 3)) + 1, +w[1]] : [0, 0, 0];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1900 && y <= 2200 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

export function checkField(f: Field, raw: unknown): { value: string; error?: string } {
  const s = raw instanceof Date ? (parseDate(raw) ?? '') : String(raw ?? '').trim().replace(/\r\n/g, '\n');
  if (!s) return { value: '', error: f.required ? `${f.label} is missing` : undefined };
  const bad = (m: string) => ({ value: s, error: `${f.label}: ${m}` });
  switch (f.type) {
    case 'date': { const d = parseDate(raw); if (!d) return bad('enter a real date as DD-MM-YYYY'); if (f.past && d > todayIST()) return bad('cannot be in the future'); return { value: d }; }
    case 'number': {
      const c = s.replace(/[, ]|₹/g, '');
      if (!/^-?\d+(\.\d+)?$/.test(c)) return bad('enter a number');
      if (f.min !== undefined && +c < f.min) return bad(`must be ${f.min} or more`);
      if (f.max !== undefined && +c > f.max) return bad(`must be ${f.max} or less`);
      return { value: String(+c) };
    }
    case 'select': { const o = f.options?.find((x) => x.toLowerCase() === s.toLowerCase()); return o ? { value: o } : bad(`choose one of: ${f.options?.join(', ')}`); }
    case 'email': return EMAIL_RE.test(s) ? { value: s.toLowerCase() } : bad('enter a valid email address');
    case 'phone': { const c = s.replace(/[\s()-]/g, ''); return /^(\+?91|0)?[6-9]\d{9}$/.test(c) || /^\+\d{8,15}$/.test(c) ? { value: c } : bad('enter a 10-digit mobile number'); }
    default:
      if (s.length > (f.max ?? 1000)) return bad(`use at most ${f.max ?? 1000} characters`);
      if (f.pattern && !new RegExp(f.pattern).test(s)) return bad(f.help || 'the format is not valid');
      return { value: s };
  }
}
export function checkFields(fields: Field[], input: Record<string, unknown>) {
  const values: Record<string, string> = {}, errors: Record<string, string> = {};
  for (const f of fields) { const r = checkField(f, input[f.key]); if (r.value) values[f.key] = r.value; if (r.error) errors[f.key] = r.error; }
  return { values, errors };
}
/** Same key = same record. Empty when the type has no identity fields. */
export const identityKey = (fields: Field[], v: Record<string, string>) => {
  const ids = fields.filter((f) => f.identity); return ids.length ? ids.map((f) => (v[f.key] ?? '').toLowerCase().replace(/\s+/g, ' ')).join('|') : '';
};
export const showValue = (f: Field, v?: string) => !v ? '-' : f.type === 'date' ? v.split('-').reverse().join('-') : f.type === 'number' && /sum|value|idv|amount/i.test(f.key + f.label) ? Number(v).toLocaleString('en-IN') : v;
