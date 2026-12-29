import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { EndorsementRow } from '@/lib/queries';
import { fmtDate } from '@/lib/format';
import { StatusBadge } from './ui';

export const ClientList = ({ rows }: { rows: EndorsementRow[] }) => <ul className="divide-y divide-line">{rows.map((e) => <li key={e.id}><Link href={`/endorsements/${e.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-mist">
  <span className="min-w-0 flex-1"><span className="line-clamp-1 font-medium text-navy">{e.description.startsWith(e.type) ? e.description : `${e.type}: ${e.description}`}</span><span className="block truncate text-sm text-soft">{e.ref} · Policy {e.policy_number} · {e.insurer}</span><span className="mt-1.5 block sm:hidden"><StatusBadge status={e.status} infoKind={e.info_kind} /></span></span>
  <span className="shrink-0 text-right max-sm:hidden"><StatusBadge status={e.status} infoKind={e.info_kind} /><span className="mt-1 block text-[13px] text-soft">Submitted {fmtDate(e.created_at)}</span></span><ChevronRight size={18} className="shrink-0 text-soft" /></Link></li>)}</ul>;
