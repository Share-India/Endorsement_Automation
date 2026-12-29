'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { CheckCircle2, FileText, Loader2, UploadCloud, X, XCircle } from 'lucide-react';

export class ApiError extends Error { constructor(m: string, public fields?: Record<string, string>) { super(m); } }
/** Calls the server. Pass a FormData for uploads, or any object for JSON. */
export async function api<T = any>(url: string, body?: unknown, method = 'POST'): Promise<T> {
  let r: Response;
  try { r = await fetch(url, { method, headers: body instanceof FormData || body === undefined ? {} : { 'content-type': 'application/json' }, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new ApiError('The server could not be reached. Check your connection and try again.'); }
  if (r.status === 401 && !location.pathname.startsWith('/login')) { location.href = '/login'; }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(j?.error ?? 'Something went wrong. Try again.', j?.fields);
  return j as T;
}
/** Posts, then saves the file that comes back. */
export async function save(url: string, body: unknown) {
  const r = await fetch(url, { method: 'POST', headers: body instanceof FormData ? {} : { 'content-type': 'application/json' }, body: body instanceof FormData ? body : JSON.stringify(body) }).catch(() => { throw new ApiError('The server could not be reached. Check your connection and try again.'); });
  if (!r.ok) throw new ApiError((await r.json().catch(() => null))?.error ?? 'Something went wrong. Try again.');
  const name = r.headers.get('content-disposition')?.match(/filename\*=UTF-8''([^;]+)/)?.[1], a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob()); a.download = name ? decodeURIComponent(name) : 'file'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const formOf = (data: unknown, files: File[] = [], sheet?: File) => { const f = new FormData(); f.set('data', JSON.stringify(data)); files.forEach((x) => f.append('files', x)); if (sheet) f.set('sheet', sheet); return f; };

type Toast = { id: number; text: string; bad?: boolean };
export const toast = (text: string, bad = false) => window.dispatchEvent(new CustomEvent('si-toast', { detail: { text, bad } }));
export function Toasts() {
  const [list, set] = useState<Toast[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (e: Event) => { const t = { id: ++n, ...(e as CustomEvent).detail }; set((l) => [...l.slice(-3), t]); setTimeout(() => set((l) => l.filter((x) => x.id !== t.id)), t.bad ? 9000 : 4500); };
    window.addEventListener('si-toast', on); return () => window.removeEventListener('si-toast', on);
  }, []);
  return <div role="status" aria-live="polite" className="fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">{list.map((t) => <div key={t.id} className="flex items-start gap-2 rounded-lg bg-navy px-4 py-3 text-sm text-white shadow-lg">
    {t.bad ? <XCircle size={18} className="mt-0.5 shrink-0 text-[#ff9b94]" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-[#6fe0cd]" />}<span>{t.text}</span></div>)}</div>;
}
/** Runs a server action, shows the result, and reloads the page data. */
export function useAction() {
  const router = useRouter(), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); if (done) toast(done); router.refresh(); return true; } catch (e: any) { toast(e.message, true); return false; } finally { setBusy(false); }
  };
  return { busy, run };
}
export function Button({ busy, kind = 'primary', small, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; kind?: 'primary' | 'ghost' | 'danger'; small?: boolean }) {
  return <button type="button" {...p} disabled={busy || p.disabled} className={`btn btn-${kind} ${small ? 'btn-sm' : ''} ${className}`}>{busy && <Loader2 size={16} className="animate-spin" />}{children}</button>;
}
export function Dialog({ title, open, onClose, children, wide }: { title: string; open: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (open && !d?.open) d?.showModal(); if (!open && d?.open) d.close(); }, [open]);
  return <dialog ref={ref} onClose={onClose} aria-label={title} className={`m-auto w-[calc(100vw-2rem)] rounded-card p-0 shadow-2xl ${wide ? 'max-w-4xl' : 'max-w-xl'}`}>{open && <>
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white px-5 py-3.5"><h2 className="text-lg">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1.5 text-soft hover:bg-mist"><X size={20} /></button></div>
    <div className="p-5">{children}</div></>}</dialog>;
}
export function Field({ label, error, help, required, children, className = '' }: { label: string; error?: string; help?: string; required?: boolean; children: ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="mb-1 block text-sm font-medium text-navy">{label}{required && <span className="text-bad"> *</span>}</span>{children}
    {error ? <span role="alert" className="mt-1 block text-[13px] text-bad">{error}</span> : help && <span className="mt-1 block text-[13px] text-soft">{help}</span>}</label>;
}
export function FilePicker({ files, onChange, accept, multiple = true, label = 'Choose files or drop them here', hint }: { files: File[]; onChange: (f: File[]) => void; accept: string; multiple?: boolean; label?: string; hint?: string }) {
  const [over, setOver] = useState(false), add = (l: FileList | null) => { const n = [...(l ?? [])]; if (n.length) onChange(multiple ? [...files, ...n.filter((x) => !files.some((f) => f.name === x.name && f.size === x.size))] : n.slice(0, 1)); };
  return <div>
    <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
      className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm focus-within:border-royal ${over ? 'border-royal bg-sky' : 'border-[#c5cedb] hover:bg-mist'}`}>
      <UploadCloud size={24} className="text-royal" /><span className="font-medium text-navy">{label}</span>{hint && <span className="text-[13px] text-soft">{hint}</span>}
      <input type="file" className="sr-only" accept={accept} multiple={multiple} onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
    {files.length > 0 && <ul className="mt-2 space-y-1.5">{files.map((f, i) => <li key={f.name + i} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm"><FileText size={16} className="shrink-0 text-soft" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
      <span className="text-[13px] text-soft">{f.size < 1048576 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1048576).toFixed(1)} MB`}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))} className="rounded p-1 text-soft hover:bg-mist"><X size={16} /></button></li>)}</ul>}
  </div>;
}
/** Reloads the page data when something changed on the server. Pauses while the tab is hidden. */
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    let last: string | null = null, off = false;
    const check = async () => { if (off || document.hidden) return; try { const r = await fetch('/api/live'); if (r.status === 401) { location.href = '/login'; return; } if (!r.ok) return; const { version } = await r.json(); if (last !== null && version !== last) router.refresh(); last = version; } catch {} };
    check(); const t = setInterval(check, 8000); document.addEventListener('visibilitychange', check);
    return () => { off = true; clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, [router]);
  return null;
}
