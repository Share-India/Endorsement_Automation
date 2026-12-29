import { Download } from 'lucide-react';
import { BarList, MonthChart } from '@/components/charts';
import { FilterBar } from '@/components/filters';
import { Card, Empty, PageHead } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtHours } from '@/lib/format';
import { choices, report, type Filters } from '@/lib/queries';
import { requirePage, STAFF } from '@/lib/session';

export const metadata = { title: 'Reports' };
export default async function Page({ searchParams }: { searchParams: Promise<Filters> }) {
  const { actor } = await requirePage(...STAFF), f = await searchParams;
  const { r, c } = await withCtx(actor, async (tx) => ({ r: await report(tx, f), c: await choices(tx) })), t = r.totals;
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
  const table = (title: string, rows: any[]) => <Card title={title} flush><div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{['Name', 'Total', 'Pending', 'Completed', 'Overdue', 'Average turnaround', 'Average insurer response'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{rows.map((x) => <tr key={x.name}><td className="td font-medium text-navy">{x.name}</td><td className="td">{x.total}</td><td className="td">{x.open}</td><td className="td">{x.completed}</td><td className={`td ${x.overdue ? 'font-semibold text-bad' : ''}`}>{x.overdue}</td><td className="td whitespace-nowrap">{fmtHours(x.turnaround)}</td><td className="td whitespace-nowrap">{fmtHours(x.response)}</td></tr>)}</tbody></table></div></Card>;
  return <><PageHead title="Reports" sub="Based on the submission date"><a className="btn btn-ghost" href={`/api/export/report?${q}`}><Download size={17} />Export to Excel</a></PageHead><FilterBar params={f} orgs={c.orgs} insurers={c.insurers} types={c.types} />
    {!t.total ? <Card><Empty title="No endorsements in this selection">Change or clear the filters.</Empty></Card> : <div className="space-y-6">
      <div className="flex flex-wrap gap-px overflow-hidden rounded-card border border-line bg-line">{[['Received', t.total], ['Completed', t.completed], ['Rejected', t.rejected], ['Pending', t.pending], ['Overdue', t.overdue], ['Average turnaround', fmtHours(t.turnaround)], ['Average insurer response', fmtHours(t.response)]].map(([l, v]) => <div key={l} className="flex-[1_1_140px] bg-white px-4 py-3.5"><div className="text-2xl font-semibold text-navy tabular-nums">{v}</div><div className="text-[13px] text-soft">{l}</div></div>)}</div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"><Card title="Endorsements per month"><MonthChart data={r.months} /></Card><Card title="By endorsement type"><BarList rows={r.types} /></Card></div>
      {table('Insurance companies', r.insurers)}{table('Clients', r.clients)}{table('Employees', r.employees)}<p className="text-sm text-soft">Turnaround runs from submission to completion. Insurer response runs from the first email sent to the first reply. Both use recorded times.</p></div>}</>;
}
