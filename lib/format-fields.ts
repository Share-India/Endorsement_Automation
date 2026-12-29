import type { Field } from './fields';

/** Values the portal knows itself, so nobody has to type them. */
export const SOURCES = {
  serial: 'Serial number', reference: 'Our reference number', policy_number: 'Policy number', policy_type: 'Policy type', insured_name: 'Insured name', client_name: 'Client name', insurer_name: 'Insurance company',
  broker_name: 'Share India (broker name)', endorsement_type: 'Type of endorsement', today: 'Date of the request',
} as const;
export type Source = keyof typeof SOURCES;
export type FormatField = Field & { at: string; source?: Source };
/** What the client's screen needs to show and fill in a format. */
export type ClientFormat = { id: string; insurer_id: string; type_id: string; kind: 'xlsx' | 'docx'; file_name: string; fields: FormatField[]; questions: (Field & { at?: string })[]; view: import('./format-files').View; ownFile: boolean; common: string[] };

// These answers have their own place in every request, whatever the insurer calls them
export const EFFECTIVE: Field = { key: '_effective', label: 'Effective Date', type: 'date', required: true };
export const isOwn = (key: string) => key.startsWith('_');

const AUTO: [Source, RegExp][] = [
  ['serial', /^(s|sr|sl|serial)( ?(no|number))?$|^#$/], ['policy_number', /^(master )?policy (no|number|num)( .{0,12})?$/], ['policy_type', /^(policy type|type of policy|product( name)?|line of business)$/],
  ['insured_name', /^(name of (the )?(insured|policy ?holder|corporate|company|group)|(insured|policy ?holder|corporate|company|group)( s)? name|insured|policy ?holder)$/], ['insurer_name', /^(insurer|insurance company)( name)?$|^name of (the )?(insurer|insurance company)$/],
  ['client_name', /^(client|customer)( name)?$/], ['broker_name', /^(broker|intermediary)( name)?$|^name of (the )?(broker|intermediary)$/], ['endorsement_type', /^(type of endorsement|endorsement type|nature of endorsement)$/],
  ['reference', /^((broker|our) )?ref(erence)?( (no|number))?$/], ['today', /^(date|(request|letter|submission) date|date of (request|submission|letter))$/],
];
const EFFECT = /^((endorsement )?effective (date|from)|date of (effect|endorsement)|endorsement date|w e f|with effect from|effective date of .{0,30})$/;
export const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9#]+/g, ' ').trim();
export const keyFrom = (label: string, used: string[]) => { let k = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 34) || 'field'; const base = k; for (let n = 2; used.includes(k); n++) k = `${base}_${n}`; return k; };

/** A first suggestion for one place in the insurer's file. The administrator checks it. `known` are the portal's own fields, whose rules are reused when the name is the same. */
export function guess(spot: { at: string; label: string; options?: string[]; isDate?: boolean }, known: Field[], used: string[], starred: boolean): FormatField {
  const star = /\*|mandatory/i.test(spot.label), label = spot.label.replace(/[*:]+/g, ' ').replace(/\s+/g, ' ').replace(/[-–.\s]+$/, '').trim().slice(0, 80), n = norm(label), at = spot.at;
  const source = AUTO.find(([, r]) => r.test(n))?.[0];
  if (source) return { key: `auto_${source}_${used.length}`, label, type: 'text', required: false, at, source };
  if (EFFECT.test(n) && !used.includes('_effective')) return { ...EFFECTIVE, label, at };
  if (/^(remarks?|comments?)$/.test(n) && !used.includes('_remarks')) return { key: '_remarks', label, type: 'text', required: star, max: 1000, at };
  const k = known.find((f) => norm(f.label) === n || (n.length > 5 && norm(f.label).replace(/ inr$/, '') === n));
  if (k) return { ...k, key: used.includes(k.key) ? keyFrom(label, used) : k.key, label, required: starred ? star : k.required, options: spot.options ?? k.options, type: spot.options ? 'select' : k.type, ...(/^contact/.test(n) ? { identity: undefined } : {}), at };
  const type: Field['type'] = spot.options ? 'select' : spot.isDate || /\b(date|dob|doj|dol)\b/.test(n) ? 'date' : /\be ?mail\b/.test(n) ? 'email' : /\b(mobile|phone|contact no|contact number)\b/.test(n) ? 'phone' : /\b(sum insured|premium|amount|salary|age|idv|si)\b/.test(n) ? 'number' : /\b(address|reason|description|details)\b/.test(n) ? 'textarea' : 'text';
  return { key: keyFrom(label, used), label, type, required: starred ? star : !/remark|optional|if any|if applicable/i.test(label) && type !== 'email', ...(spot.options ? { options: spot.options } : {}), ...(type === 'date' && /birth|dob/.test(n) ? { past: true } : {}),
    ...(/\b(emp(loyee)?|member|staff) ?(id|code|no|number|name)\b|registration (no|number)|vehicle (no|number)|chassis/.test(n) ? { identity: true } : {}), at };
}
/** The value the portal fills in itself, for the live picture on the client's screen and for the real file. */
export type Known = Partial<Record<Source, string>>;
