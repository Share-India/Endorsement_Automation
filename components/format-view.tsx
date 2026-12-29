'use client';
import type { Seg, View } from '@/lib/format-files';

/** The insurer's form on screen. Highlighted places fill in as the answers are typed. */
export function FormatView({ view, values, onPick }: { view: View; values: Record<string, string>; onPick?: (at: string) => void }) {
  const seg = (s: Seg, i: number) => typeof s === 'string' ? <span key={i} className="whitespace-pre-wrap">{s}</span>
    : <span key={i} onClick={onPick && (() => onPick(s.at))} className={`inline-block min-h-5 min-w-16 rounded-sm px-1 align-bottom whitespace-pre-wrap ${values[s.at] ? 'bg-sky font-medium text-royal-dark' : 'bg-warn-bg/70'} ${onPick ? 'cursor-pointer' : ''}`}>{values[s.at] ?? ''}</span>;
  return <div className="max-h-[560px] overflow-auto rounded-lg border border-line bg-white p-4 text-[13px]" tabIndex={0} role="region" aria-label="The insurance company's form">{view.map((b, i) => 'p' in b ? <p key={i} className="mb-1.5">{b.p.map(seg)}</p>
    : <table key={i} className="my-2 border-collapse">{<tbody>{b.t.map((r, y) => <tr key={y}>{r.map((c, x) => <td key={x} colSpan={c.cs} rowSpan={c.rs} className={`h-7 max-w-72 min-w-14 border border-[#cfd6e0] px-2 py-1 align-top ${c.b ? 'bg-mist font-semibold text-navy' : ''}`}>{c.s.map(seg)}</td>)}</tr>)}</tbody>}</table>)}</div>;
}
