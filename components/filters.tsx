'use client';
import { usePathname, useRouter } from 'next/navigation';
import { STATUS_LABEL, STATUSES } from '@/lib/status';

type C = { id: string; name: string }[];
/** One row of filters. The address holds the filters, so a view can be bookmarked or shared. */
export function FilterBar({ params, orgs, insurers, types, staff, policyTypes, search, views }: { params: Record<string, string | undefined>; orgs: C; insurers: C; types?: C; staff?: C; policyTypes?: string[]; search?: boolean; views?: boolean }) {
  const router = useRouter(), path = usePathname();
  const go = (k: string, v: string) => router.push(path + '?' + new URLSearchParams(Object.entries({ ...params, [k]: v, page: undefined }).filter((x): x is [string, string] => !!x[1])));
  const S = (k: string, all: string, o: [string, string][]) => <select aria-label={all} className={`input min-h-9 w-auto max-w-52 py-1.5 text-sm ${params[k] ? 'border-royal font-medium' : ''}`} value={params[k] ?? ''} onChange={(e) => go(k, e.target.value)}><option value="">{all}</option>{o.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>, L = (c: C): [string, string][] => c.map((x) => [x.id, x.name]);
  return <div className="mb-4 flex flex-wrap items-center gap-2">
    {search && <form onSubmit={(e) => { e.preventDefault(); go('q', String(new FormData(e.currentTarget).get('q'))); }}><input key={params.q} name="q" type="search" defaultValue={params.q} aria-label="Search" placeholder="Reference, policy, name" className="input min-h-9 w-56 py-1.5 text-sm" /></form>}
    {views && S('view', 'All work', [['open', 'Open'], ['attention', 'Needs attention'], ['today', 'New today'], ['not_sent', 'Not sent yet'], ['with_insurer', 'With insurer'], ['processing', 'Under process'], ['client', 'Awaiting client'], ['overdue', 'Overdue'], ['unassigned', 'Not assigned']])}
    {S('status', 'All statuses', STATUSES.map((s) => [s, STATUS_LABEL[s]]))}{S('insurer', 'All insurers', L(insurers))}{S('org', 'All clients', L(orgs))}{types && S('type', 'All types', L(types))}{policyTypes && S('policyType', 'All policy types', policyTypes.map((p) => [p, p]))}{staff && S('assigned', 'Everyone', L(staff))}
    <label className="flex items-center gap-1.5 text-sm text-soft">From<input type="date" className="input min-h-9 w-auto py-1 text-sm" value={params.from ?? ''} onChange={(e) => go('from', e.target.value)} /></label><label className="flex items-center gap-1.5 text-sm text-soft">to<input type="date" className="input min-h-9 w-auto py-1 text-sm" value={params.to ?? ''} onChange={(e) => go('to', e.target.value)} /></label>
    {Object.entries(params).some(([k, v]) => v && !['sort', 'dir', 'page'].includes(k)) && <button type="button" className="link text-sm" onClick={() => router.push(path)}>Clear</button>}</div>;
}
