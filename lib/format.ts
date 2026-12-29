const IST = 'Asia/Kolkata';
const d = (v: string | Date) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T00:00:00+05:30') : new Date(v));
const df = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' });
const tf = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
export const fmtDate = (v?: string | Date | null) => (v ? df.format(d(v)) : '-');
export const fmtTime = (v?: string | Date | null) => (v ? tf.format(d(v)).replace(' am', ' AM').replace(' pm', ' PM') : '-');
export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date());
export const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
export function fmtSpan(ms: number) {
  const h = Math.max(0, ms) / 36e5;
  return h < 1 ? `${Math.floor(h * 60)} min` : h < 48 ? `${Math.floor(h)} hr` : `${Math.floor(h / 24)} days`;
}
export const fmtSince = (v?: string | Date | null) => (v ? fmtSpan(Date.now() - +new Date(v)) : '-');
export const fmtHours = (h?: number | null) => (h == null ? '-' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${(+h).toFixed(1)} hr` : `${(h / 24).toFixed(1)} days`);
