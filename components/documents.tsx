import { Download, Eye } from 'lucide-react';
import { fmtSize, fmtTime } from '@/lib/format';
import { Empty, Pill } from './ui';

export const CATEGORY: Record<string, string> = { final_copy: 'Final endorsement copy', insurer_form: 'Completed form of the insurance company', client_submitted: 'Submitted with the request', additional_information: 'Additional information', insurer_communication: 'From the insurance company', bulk_upload: 'Bulk upload file' };
export function Documents({ docs, staff }: { docs: Record<string, any>[]; staff: boolean }) {
  if (!docs.length) return <Empty title="No documents" />;
  return <div className="divide-y divide-line">{Object.keys(CATEGORY).filter((c) => docs.some((d) => d.category === c)).map((c) => <div key={c} className="px-5 py-3.5"><h3 className="text-sm">{CATEGORY[c]}</h3><ul className="mt-1.5 space-y-2.5">{docs.filter((d) => d.category === c).map((d) => <li key={d.id} className="flex items-start gap-3 text-sm">
    <span className="min-w-0 flex-1"><a href={`/api/documents/${d.id}`} className="link break-all">{d.file_name}</a>{d.version > 1 && <span className="ml-2 text-soft">version {d.version}</span>}<span className="block text-[13px] text-soft">{fmtSize(d.size)}, {d.uploader}, {fmtTime(d.created_at)}{!d.endorsement_id && ', for the whole batch'}</span>
      {staff && <span className="mt-1 flex flex-wrap gap-1.5">{!d.client_visible && <Pill tone="amber">Hidden from client</Pill>}{d.forwarded_at && <Pill tone="blue">Sent to insurer</Pill>}</span>}</span>
    {/pdf|png|jpeg/.test(d.mime) && <a href={`/api/documents/${d.id}?view`} target="_blank" rel="noreferrer" aria-label={`View ${d.file_name}`} className="rounded p-1.5 text-royal hover:bg-sky"><Eye size={17} /></a>}<a href={`/api/documents/${d.id}`} aria-label={`Download ${d.file_name}`} className="rounded p-1.5 text-royal hover:bg-sky"><Download size={17} /></a></li>)}</ul></div>)}</div>;
}
