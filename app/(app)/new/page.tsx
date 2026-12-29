import Link from 'next/link';
import { ArrowRight, FileSpreadsheet, FileText } from 'lucide-react';
import { PageHead } from '@/components/ui';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'New endorsement' };
export default async function Page() {
  await requirePage('client');
  const options = [['/new/individual', FileText, 'One change', 'Fill in a short form for a single member, vehicle, address or other change.', 'Fill in the form'], ['/new/bulk', FileSpreadsheet, 'Many changes together', 'Download an Excel template, fill in up to 500 records and upload it. Each record gets its own reference number.', 'Use an Excel file']] as const;
  return <><PageHead title="New endorsement" sub="How many changes do you want to request?" /><div className="grid gap-5 md:grid-cols-2">{options.map(([h, I, t, d, a]) => <Link key={h} href={h} className="card group flex flex-col p-6 hover:border-royal"><I size={30} strokeWidth={1.6} className="text-royal" /><h2 className="mt-4 text-xl">{t}</h2><p className="mt-1 mb-6 text-soft">{d}</p><span className="mt-auto flex items-center gap-2 font-semibold text-royal">{a}<ArrowRight size={18} className="transition-transform group-hover:translate-x-1" /></span></Link>)}</div></>;
}
