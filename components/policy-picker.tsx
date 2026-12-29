'use client';
import { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import type { FormOptions } from '@/lib/form-options';
import { fmtDate, todayIST } from '@/lib/format';
import type { Known } from '@/lib/format-fields';
import { Field } from './client';

export type PolicyValue = { policyId: string; insurerId: string; policyNumber: string; policyType: string; insuredName: string };
const NEW = 'new';
/** Choose the insurance company, then a saved policy with it, or type in one that is not on the list. Also narrows the endorsement types to those this policy and insurer allow. */
export function usePolicy(o: FormOptions, bulk = false) {
  const [v, set] = useState<PolicyValue>({ policyId: '', insurerId: '', policyNumber: '', policyType: '', insuredName: o.orgName }), [typeId, setTypeId] = useState('');
  const insurerId = v.insurerId, policies = o.policies.filter((p) => p.insurer_id === insurerId), saved = policies.find((p) => p.id === v.policyId), manual = !!insurerId && (!policies.length || v.policyId === NEW), formats = o.formats.filter((f) => f.insurer_id === insurerId);
  const policyType = saved?.policy_type ?? v.policyType;
  const types = useMemo(() => { const only = o.insurers.find((i) => i.id === insurerId)?.types ?? []; return o.types.filter((t) => (!bulk || t.bulk_enabled) && (!only.length || only.includes(t.id)) && (!t.policy_types.length || !policyType || t.policy_types.includes(policyType))); }, [o, insurerId, policyType, bulk]);
  const type = types.find((t) => t.id === typeId), format = formats.find((f) => f.type_id === typeId), insurer = o.insurers.find((i) => i.id === insurerId)?.name ?? '';
  const known: Known = { policy_number: saved?.policy_number ?? v.policyNumber, policy_type: policyType, insured_name: saved?.insured_name ?? v.insuredName, client_name: o.orgName, insurer_name: insurer, endorsement_type: type?.name ?? '', broker_name: 'Share India Insurance Brokers', serial: '1', reference: 'Given after submission', today: fmtDate(todayIST()) };
  return { v, set, saved, policies, formats, format, insurer, known, manual, types, type, typeId, setTypeId, insuredName: saved?.insured_name ?? v.insuredName, ready: !!type && (saved ? true : manual && !!v.insurerId && !!v.policyNumber.trim() && !!v.policyType && !!v.insuredName.trim()),
    payload: saved ? { policyId: saved.id } : { insurerId: v.insurerId, policyNumber: v.policyNumber, policyType: v.policyType, insuredName: v.insuredName } };
}
export function PolicyPicker({ o, p, onChange }: { o: FormOptions; p: ReturnType<typeof usePolicy>; onChange?: () => void }) {
  const { v, set } = p, up = (x: Partial<PolicyValue>) => { set({ ...v, ...x }); onChange?.(); };
  const own = p.types.filter((t) => p.formats.some((f) => f.type_id === t.id)), other = p.types.filter((t) => !own.includes(t)), pick = (id: string) => { p.setTypeId(id); onChange?.(); }, option = (t: { id: string; name: string }) => <option key={t.id} value={t.id}>{t.name}</option>;
  const company = (id: string) => { const list = o.policies.filter((x) => x.insurer_id === id); up({ insurerId: id, policyId: list.length === 1 ? list[0].id : '' }); };
  return <div className="grid gap-4 sm:grid-cols-2">
    <Field label="Insurance company" required className="sm:col-span-2"><select className="input" value={v.insurerId} onChange={(e) => company(e.target.value)}><option value="">Choose the insurance company</option>{o.insurers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
    {v.insurerId && <>{p.policies.length > 0 && <Field label="Policy" required className="sm:col-span-2"><select className="input" value={v.policyId} onChange={(e) => up({ policyId: e.target.value })}><option value="">Choose a policy</option>{p.policies.map((x) => <option key={x.id} value={x.id}>{x.policy_number} | {x.policy_type}</option>)}<option value={NEW}>My policy is not on this list</option></select></Field>}
      {p.manual && <><Field label="Policy number" required><input className="input" maxLength={60} value={v.policyNumber} onChange={(e) => up({ policyNumber: e.target.value })} /></Field>
        <Field label="Policy type" required><select className="input" value={v.policyType} onChange={(e) => up({ policyType: e.target.value })}><option value="">Choose</option>{o.policyTypes.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Insured name on the policy" required className="sm:col-span-2"><input className="input" maxLength={160} value={v.insuredName} onChange={(e) => up({ insuredName: e.target.value })} /></Field></>}
      <Field label="Type of endorsement" required className="sm:col-span-2" help={p.type?.description}><select className="input" value={p.type ? p.typeId : ''} onChange={(e) => pick(e.target.value)}><option value="">Choose what you want to change</option>{own.length && other.length ? <><optgroup label={`On the form of ${p.insurer}`}>{own.map(option)}</optgroup><optgroup label="On the standard form">{other.map(option)}</optgroup></> : p.types.map(option)}</select></Field>
      {p.type && <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm sm:col-span-2 ${p.format ? 'bg-sky text-royal-dark' : 'bg-mist text-soft'}`}><FileText size={17} className="mt-0.5 shrink-0" /><span>{p.format ? `This is the form of ${p.insurer}: ${p.format.file_name}` : `There is no form of ${p.insurer} for this change in the portal, so the standard form is used.`}</span></p>}</>}</div>;
}
