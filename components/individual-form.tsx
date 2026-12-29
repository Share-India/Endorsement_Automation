'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Field as F } from '@/lib/fields';
import { autoValue, type ClientFormat, type Known } from '@/lib/format-fields';
import type { FormOptions } from '@/lib/form-options';
import { showValue } from '@/lib/fields';
import { api, Button, Field, FilePicker, formOf, save, toast, useAction } from './client';
import { FormatView } from './format-view';
import { PolicyPicker, usePolicy } from './policy-picker';
import { Card } from './ui';

export function FieldInput({ f, value, onChange, error }: { f: F; value: string; onChange: (v: string) => void; error?: string }) {
  const p = { className: 'input', value, 'aria-invalid': !!error, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return <Field label={f.label} required={f.required} error={error} help={f.help} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>{f.type === 'select' ? <select {...p}><option value="">Choose</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</select>
    : f.type === 'textarea' ? <textarea {...p} rows={3} maxLength={f.max} /> : <input {...p} type={f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} maxLength={f.type === 'text' ? f.max : undefined} />}</Field>;
}
/** What stands in every place of the insurer's form right now. */
export const formatValues = (f: ClientFormat, known: Known, v: Record<string, string>) => Object.fromEntries(f.fields.map((q) => [q.at, q.source ? autoValue(q, f.fields, known, v) : v[q.key] ? showValue(q, v[q.key]) : '']));
export function IndividualForm({ o }: { o: FormOptions }) {
  const p = usePolicy(o), draft = useAction(), fm = p.format, router = useRouter(), key = useRef(crypto.randomUUID());
  const [details, setDetails] = useState<Record<string, string>>({}), [d, setD] = useState({ insuredName: '', description: '', effectiveDate: '', remarks: '' }), [files, setFiles] = useState<File[]>([]), [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!p.ready) return toast('Choose the insurance company, the policy and the type of endorsement first.', true);
    setBusy(true); setErrors({});
    try {
      const e = await api('/api/endorsements', formOf(fm ? { policy: p.payload, typeId: p.typeId, formatId: fm.id, details: Object.fromEntries(fm.questions.map((q) => [q.key, details[q.key] ?? ''])), idempotencyKey: key.current } : { policy: p.payload, typeId: p.typeId, ...d, insuredName: d.insuredName || p.insuredName, details: Object.fromEntries(p.type!.fields.map((f) => [f.key, details[f.key] ?? ''])), idempotencyKey: key.current }, files));
      toast(`Submitted. Your reference number is ${e.ref}`); router.push(`/endorsements/${e.id}`);
    } catch (x: any) { setErrors(x.fields ?? {}); toast(x.message, true); setBusy(false); }
  };
  return <form onSubmit={(e) => { e.preventDefault(); submit(); }} className={fm && p.type ? 'grid grid-cols-1 items-start gap-5 *:min-w-0 xl:grid-cols-2 xl:grid-rows-[auto_auto_auto_1fr] xl:*:col-start-1' : 'max-w-3xl space-y-5'} noValidate>
    <Card title="1. Company, policy and type of change"><PolicyPicker o={o} p={p} onChange={() => setErrors({})} /></Card>
    {fm && p.type && <div className="xl:sticky xl:top-5 xl:!col-start-2 xl:row-span-4 xl:row-start-1"><Card title={`Form of ${p.insurer}`} action={<Button small kind="ghost" busy={draft.busy} onClick={() => draft.run(() => save('/api/formats', { formatId: fm.id, details, known: { policy_number: p.known.policy_number, policy_type: p.known.policy_type, insured_name: p.known.insured_name } }))}><Download size={15} />Download a draft</Button>}><FormatView view={fm.view} values={formatValues(fm, p.known, details)} onPick={(at) => { const q = fm.fields.find((x) => x.at === at); if (q && !q.source) document.querySelector<HTMLElement>(`#answer-${q.key} .input`)?.focus(); }} /><p className="mt-3 text-sm text-soft">Fill in the fields of step 2 and your answers appear here. You can also click a highlighted place to go to its field. The completed {fm.kind === 'xlsx' ? 'Excel' : 'Word'} file is emailed to {p.insurer} by Share India.</p></Card></div>}
    {p.type && <>{fm ? <Card title={`2. Fill in the form of ${p.insurer}`}><div className="grid gap-4 sm:grid-cols-2">{fm.questions.map((f) => <div key={fm.id + f.key} id={`answer-${f.key}`} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}><FieldInput f={f} value={details[f.key] ?? ''} error={errors[f.key]} onChange={(v) => setDetails({ ...details, [f.key]: v })} /></div>)}</div></Card> : <Card title="2. Details of the change"><div className="grid gap-4 sm:grid-cols-2">{p.type.fields.map((f) => <FieldInput key={p.typeId + f.key} f={f} value={details[f.key] ?? ''} error={errors[f.key]} onChange={(v) => setDetails({ ...details, [f.key]: v })} />)}
      <Field label="Describe the change" required className="sm:col-span-2" error={errors.description}><textarea className="input" rows={3} maxLength={3000} aria-invalid={!!errors.description} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></Field>
      <Field label="Effective date of the endorsement" required error={errors.effectiveDate}><input className="input" type="date" aria-invalid={!!errors.effectiveDate} value={d.effectiveDate} onChange={(e) => setD({ ...d, effectiveDate: e.target.value })} /></Field>
      <Field label="Insured name" required error={errors.insuredName}><input className="input" maxLength={160} value={d.insuredName || p.insuredName} onChange={(e) => setD({ ...d, insuredName: e.target.value })} /></Field>
      <Field label="Remarks" className="sm:col-span-2"><textarea className="input" rows={2} maxLength={2000} value={d.remarks} onChange={(e) => setD({ ...d, remarks: e.target.value })} /></Field></div></Card>}
      <Card title="3. Supporting documents"><FilePicker files={files} onChange={setFiles} accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.docx,.doc,.zip,.csv" hint="PDF, image, Word, Excel or ZIP. Up to 10 files of 10 MB, 20 MB together." /></Card>
      <div className="flex items-center gap-4"><Button type="submit" busy={busy} className="px-7">Submit request</Button><p className="text-sm text-soft">You will get a reference number straight away.</p></div></>}</form>;
}
