'use client';
import { useState } from 'react';

const A = '#1f5cb8', B = '#12a08c';
type Month = { month: string; received: number; completed: number };
const name = (m: string) => new Date(m + '-15').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
/** Paired columns per month, with a tooltip per month and a table underneath the figure for exact values. */
export function MonthChart({ data }: { data: Month[] }) {
  const [on, setOn] = useState<number | null>(null), d = data.slice(-12), H = 190, W = 620, left = 34, band = (W - left) / Math.max(d.length, 4), top = Math.max(...d.map((x) => x.received), 1);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000].find((s) => top / s <= 4) ?? 20000, max = Math.ceil(top / step) * step, y = (v: number) => H - (v / max) * (H - 12), w = Math.min(22, band / 2 - 5);
  const bar = (x: number, v: number, c: string) => { const h = H - y(v), r = Math.min(4, h, w / 2); return v > 0 && <path fill={c} d={`M${x} ${H}V${y(v) + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${H}z`} />; };
  return <figure className="relative"><div className="mb-3 flex gap-5 text-sm">{[['Received', A], ['Of these, completed', B]].map(([l, c]) => <span key={l} className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: c }} />{l}</span>)}</div>
    <svg viewBox={`0 0 ${W} ${H + 24}`} className="w-full" role="img" aria-label="Endorsements received and completed per month. The table below has the values.">{Array.from({ length: max / step + 1 }, (_, i) => i * step).map((v) => <g key={v}><line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke={v ? '#e6eaf0' : '#b9c3d1'} /><text x={left - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#56637a">{v}</text></g>)}
      {d.map((m, i) => { const x = left + band * i + band / 2; return <g key={m.month} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)}><rect x={x - band / 2} width={band} height={H} fill={on === i ? '#eef3fa' : 'transparent'} />{bar(x - w - 1, m.received, A)}{bar(x + 1, m.completed, B)}<text x={x} y={H + 17} textAnchor="middle" fontSize="12" fill="#56637a">{name(m.month)}</text></g>; })}</svg>
    {on !== null && d[on] && <div className="pointer-events-none absolute top-0 right-0 rounded-lg border border-line bg-white px-3 py-2 text-sm shadow-md"><b className="text-navy">{name(d[on].month)}</b><br />Received {d[on].received}<br />Completed {d[on].completed}</div>}
    <details className="mt-2 text-sm"><summary className="link">Show as a table</summary><table className="mt-2 w-full max-w-md"><thead><tr><th className="th">Month</th><th className="th">Received</th><th className="th">Completed</th></tr></thead><tbody>{data.map((m) => <tr key={m.month}><td className="td">{name(m.month)}</td><td className="td">{m.received}</td><td className="td">{m.completed}</td></tr>)}</tbody></table></details></figure>;
}
export function BarList({ rows }: { rows: { name: string; total: number }[] }) {
  const top = Math.max(...rows.map((r) => r.total), 1);
  return <ul className="space-y-3">{rows.slice(0, 10).map((r) => <li key={r.name} title={`${r.name}: ${r.total}`}><div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate">{r.name}</span><span className="font-medium tabular-nums">{r.total}</span></div><div className="h-2.5 rounded-r bg-mist"><div className="h-full rounded-r" style={{ width: `${(r.total / top) * 100}%`, background: A }} /></div></li>)}{rows.length > 10 && <li className="text-sm text-soft">The Excel export has all {rows.length}.</li>}</ul>;
}
