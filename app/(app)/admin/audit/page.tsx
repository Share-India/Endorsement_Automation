import { Card, Empty, PageHead, Pager } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtTime } from '@/lib/format';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Audit log' };
const SIZE = 50, show = (v: unknown) => { const s = v == null ? 'empty' : typeof v === 'string' ? v || 'empty' : JSON.stringify(v); return s.length > 90 ? s.slice(0, 90) + '…' : s; };
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { actor } = await requirePage('super_admin'), p = await searchParams, q = `%${(p.q ?? '').trim().replace(/[\\%_]/g, '\\$&')}%`;
  const W = `FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE $1 = '%%' OR u.name ILIKE $1 OR a.entity ILIKE $1 OR a.action ILIKE $1 OR a.entity_id ILIKE $1`;
  const d = await withCtx(actor, async (tx) => { const total = (await tx.one(`SELECT count(*) n ${W}`, [q]))!.n, pages = Math.max(1, Math.ceil(total / SIZE)), page = Math.min(pages, Math.max(1, parseInt(p.page ?? '1') || 1)); return { total, pages, page, rows: await tx.all(`SELECT a.*, u.name ${W} ORDER BY a.id DESC LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, [q]) }; });
  return <><PageHead title="Audit log" sub="Entries cannot be changed or deleted"><form><input className="input w-72" type="search" name="q" defaultValue={p.q} aria-label="Search" placeholder="Person, action or record" /></form></PageHead><Card flush>{d.rows.length ? <div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{['Time', 'Who', 'Action', 'Record', 'Changes'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{d.rows.map((r) => <tr key={r.id}><td className="td whitespace-nowrap">{fmtTime(r.created_at)}</td><td className="td whitespace-nowrap">{r.name ?? 'System'}</td><td className="td">{r.action.replace(/_/g, ' ')}</td><td className="td">{r.entity.replace(/_/g, ' ')}</td>
    <td className="td text-[13px]">{Object.keys(r.changes).length > 0 && <details><summary className="link">{Object.keys(r.changes).length} fields</summary><ul className="mt-1 space-y-0.5">{Object.entries(r.changes as Record<string, any>).map(([k, v]) => <li key={k} className="break-all"><b>{k}</b>: {v && typeof v === 'object' && 'to' in v ? `${show(v.from)} → ${show(v.to)}` : show(v)}</li>)}</ul></details>}</td></tr>)}</tbody></table></div> : <Empty title="No entries found" />}<Pager {...d} params={p} /></Card></>;
}
