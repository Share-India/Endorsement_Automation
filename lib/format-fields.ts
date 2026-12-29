import type { Field } from './fields';
import { todayIST } from './format';

/** Values the portal knows itself, so nobody has to type them. */
export const SOURCES = {
  serial: 'Serial number', reference: 'Our reference number', policy_number: 'Policy number', policy_type: 'Policy type', insured_name: 'Insured name', client_name: 'Client name', insurer_name: 'Insurance company',
  broker_name: 'Share India (broker name)', endorsement_type: 'Type of endorsement', today: 'Date of the request',
  age: 'Age, from the date of birth', action: 'Code for add, delete or change', fixed: 'Always the same text',
} as const;
export type Source = keyof typeof SOURCES;
/** For the source "fixed", `options` holds the text. For "action" it holds the codes for an addition, a deletion and a change. */
export type FormatField = Field & { at: string; source?: Source };
/** What the client's screen needs to show and fill in a format. */
export type ClientFormat = { id: string; insurer_id: string; type_id: string; kind: 'xlsx' | 'docx'; file_name: string; fields: FormatField[]; questions: (Field & { at?: string })[]; view: import('./format-files').View; ownFile: boolean; common: string[] };

// These answers have their own place in every request, whatever the insurer calls them
export const EFFECTIVE: Field = { key: '_effective', label: 'Effective Date', type: 'date', required: true };
export const isOwn = (key: string) => key.startsWith('_');

const AUTO: [Source, RegExp][] = [
  ['serial', /^(s|sr|sl|serial)( ?(no|number))?$|^#$/], ['policy_number', /^(master )?policy (no|number|num)( .{0,12})?$/], ['policy_type', /^(policy type|type of policy|product( name)?|line of business)$/],
  ['insured_name', /^(name of (the )?(insured|policy ?holder|corporate|company|group)|(insured|policy ?holder|corporate|company|group)( s)? name|insured|policy ?holder)$/], ['insurer_name', /^(insurer|insurance company)( name)?$|^name of (the )?(insurer|insurance company)$/],
  ['client_name', /^(client|customer)( name)?$/], ['broker_name', /^(broker|intermediary)( name)?$|^name of (the )?(broker|intermediary)$/], ['endorsement_type', /^(type of endorsement|endorsement ?type|nature of endorsement)$/],
  ['reference', /^((broker|our) )?ref(erence)?( (no|number))?$/], ['today', /^(date|(request|letter|submission) date|date of (request|submission|letter))$/],
];
const EFFECT = /^((endorsement )?effective (date|from)|date of (effect|endorsement)|endorsement date|w e f|with effect from|effective date of .{0,30})$/;
export const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9#]+/g, ' ').trim();
export const keyFrom = (label: string, used: string[]) => { let k = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 34) || 'field'; const base = k; for (let n = 2; used.includes(k); n++) k = `${base}_${n}`; return k; };

export const autoSource = (label: string) => AUTO.find(([, r]) => r.test(norm(label)))?.[0];

export type Action = 'add' | 'delete' | 'change';
const ACTIONS: [Action, RegExp][] = [['add', /\b(add|addition|additions|inclusion|joining)\b/i], ['delete', /\b(del|delete|deletion|deletions|removal|exit|leaving)\b/i], ['change', /\b(change|changes|correction|corrections|modification|modify|alteration|rectification|update)\b/i]];
/** Whether a type of endorsement (or a sheet) is about adding, deleting or changing. Null when it is unclear, or both. */
export const actionOf = (name: string): Action | null => { const f = ACTIONS.filter(([, r]) => r.test(name.replace(/_/g, ' '))); return f.length === 1 ? f[0][0] : null; };
/** The action all of these types have in common. */
export const commonAction = (names: string[]) => { const a = new Set(names.map(actionOf)); return a.size === 1 ? [...a][0] : null; };
/** The sheet of a file that belongs to these types, for a file with one sheet for additions, one for deletions and so on. */
export const sheetFor = (sheets: string[], types: string[]) => { const a = commonAction(types); return a ? sheets.find((s) => actionOf(s) === a) : undefined; };

type SpotLike = { at: string; label: string; options?: string[]; isDate?: boolean; required?: boolean; help?: string; fixed?: string; max?: number };
/** The same thing under the names insurers use. The right side is the name of the portal's own field. */
const ALIAS: [string, RegExp][] = [
  ['employee id', /^emp(loyee)? ?(id|code|no|number)( member id)?$/], ['member name', /^(name of (the )?)?(member|insured|insured (member|person))( name)?$/], ['relationship', /^relation(ship)?( type| (with|to) .{0,30})?$/], ['gender', /^(gender|sex)$/],
  ['date of birth', /^(dob|d o b|birth ?date|date of birth)$/], ['date of joining', /^(doj|d o j|date of joining)$/], ['date of leaving', /^(dol|d o l|date of (leaving|exit|resignation|relieving))$/], ['sum insured', /^(si|sum insured)$/],
];
const PEOPLE = /\b(dob|birth|relation(ship)?|gender|emp(loyee)?|member|card no)\b/, CODES = /\b([A-Z]{1,3})\s*[-–=]\s*([A-Z][a-z]+)\b/g;
const BY_INSURER = /\bpremium\b|service tax|\bgst\b|amount payable|pro ?rata|^(ro bo|ro|bo|etpa|tpa|uw|underwriter|office|insurer)\b.*\bremarks?$/, LEAVING = /^(dol|d o l)$|date of (leaving|deletion|exit|resignation|relieving)|relieving date|reason for .*(deletion|leaving)/;
const EXTRA = /\b(department|designation|grade|location|other|others|e ?mail|mobile|phone|contact|remarks?|branch|pan|aadhaar|uhid|marriage|age|abha)\b/, CORE = /^(name of (the )?)?(member|insured|insured (member|person))( name)?$/;
const cleanName = (s: string) => s.replace(/["“”][^"“”]*["“”]/g, ' ').replace(/\(\s*dd?[-/. ]m{2,3}[-/. ]yyyy\s*\)/gi, ' ').replace(/_/g, ' ').replace(/[*:]+/g, ' ').replace(/(?<=\w\s*)#/g, ' ').replace(/\s+/g, ' ').replace(/[-–.\s]+$/, '').trim().slice(0, 80);
export type Context = { /** What the request does; null when the format is for several kinds */ action?: Action | null; /** The places are columns of a list of people */ people?: boolean; hasBirth?: boolean };

/** A first suggestion for one place in the insurer's file. The administrator checks it. `known` are the portal's own fields, whose rules are reused when the name is the same. */
export function guess(spot: SpotLike, known: Field[], used: string[], starred: boolean, { action = null, people = false, hasBirth = false }: Context = {}): FormatField {
  const at = spot.at, column = /^([A-Z]{1,3}|col\d+)$/.test(at), inList = people && column, codes = [...spot.label.replace(/\s+/g, ' ').matchAll(CODES)].map((m) => [m[1], m[2]]).filter(([a, b]) => b.startsWith(a[0])), coded = codes.length > 1;
  const label = (coded && cleanName(spot.label.slice(0, spot.label.search(/\b[A-Z]{1,3}\s*[-–=]\s*[A-Z][a-z]+/)))) || (coded ? 'Type of change' : cleanName(spot.label)), n = norm(label), named = (key: string) => (used.includes(key) ? keyFrom(label, used) : key), auto = (source: Source, options?: string[]): FormatField => ({ key: `auto_${source}_${used.length}`, label, type: 'text', required: false, at, source, ...(options ? { options } : {}) });
  if (spot.fixed) return auto('fixed', [spot.fixed]);
  if (coded) { const by = ACTIONS.map(([, r]) => codes.find(([, w]) => r.test(w))?.[0]); if (by.every(Boolean)) return auto('action', by as string[]); }
  if (inList && hasBirth && n === 'age') return auto('age');
  const source = spot.options ? undefined : autoSource(label);
  if (source && !(source === 'insured_name' && inList)) return auto(source);
  if (EFFECT.test(n) && !used.includes('_effective')) return { ...EFFECTIVE, label, at };
  const single = /(?<!\*)\*(?!\*)/.test(spot.label), star = single || /mandatory/i.test(spot.label), conditional = /\(\s*(for|in ?case|if)\b|if applicable|if any|optional/i.test(spot.label), leaving = LEAVING.test(n);
  /** `rest` counts when the file does not mark anything as mandatory. */
  const needed = (rest: boolean) => (inList && CORE.test(n)) || (inList && leaving && action === 'delete' && !/reason/.test(n)) || (inList && /\*\*/.test(spot.label) && /joining/.test(n) && action === 'add') || (!conditional && !(inList && leaving && action !== 'delete') && (spot.required ?? (starred ? star : inList && /joining/.test(n) && action ? action === 'add' : rest)));
  const extra = { ...(spot.help ? { help: spot.help } : {}) };
  if (/^(remarks?|comments?)( (for|on) corrections?)?$/.test(n) && !used.includes('_remarks')) return { key: '_remarks', label, type: 'text', required: needed(false) || (action === 'change' && /correction/.test(n)), max: spot.max ?? 1000, at, ...extra };
  const alias = column || !people ? ALIAS.find(([, r]) => r.test(n))?.[0] : undefined, k = known.find((f) => norm(f.label) === n || (n.length > 5 && norm(f.label).replace(/ inr$/, '') === n)) ?? (inList ? known.find((f) => norm(f.label) === alias) : undefined), options = spot.options ?? (coded ? codes.map(([c]) => c) : undefined);
  if (coded) extra.help = codes.map(([c, w]) => `${c} = ${w}`).join(', ');
  const identity = /\b(emp(loyee)?|member|staff|card) ?(id|code|no|number|name)\b|registration (no|number)|vehicle (no|number)|chassis/.test(n) || (inList && action === 'change' && /\b(correct(ed)?|modified|new|details?|endorsement ?type|type of change)\b/.test(n));
  if (k) { const own = options ?? (inList ? k.options?.map((o) => (o === 'Employee' ? 'Self' : o)) : k.options); return { ...k, key: named(k.key), label, required: needed(k.required), options: own, type: options ? 'select' : k.type, ...(options ? { min: undefined, max: undefined, pattern: undefined, past: undefined } : {}), ...(/^contact/.test(n) ? { identity: undefined } : {}), at, ...extra }; }
  const type: Field['type'] = /\b(date|dob|doj|dol|doc|dom)\b/.test(n) && !/[a-z] or [a-z]/.test(n) ? 'date' : options ? 'select' : spot.isDate && !/\b(name|id|no|number|code|policy)\b/.test(n) ? 'date' : /\be ?mail\b/.test(n) ? 'email' : /\b(mobile|phone|contact no|contact number)\b/.test(n) ? 'phone' : /\b(sum insured|premium|amount|salary|age|idv|si)\b/.test(n) ? 'number' : /\b(address|reason|description|details?)\b/.test(n) ? 'textarea' : 'text';
  return { key: named(keyFrom(label, used)), label, type, required: needed(!/remark/i.test(label) && type !== 'email' && !(inList && EXTRA.test(n))), ...(options && type === 'select' ? { options } : {}), ...(type === 'date' && /birth|dob/.test(n) ? { past: true } : {}), ...(identity ? { identity: true } : {}), at, ...extra };
}
/** Suggestions for the whole file. `skipped` are columns nobody should fill in for this kind of request, such as the insurer's own premium columns. */
export function suggest(spots: SpotLike[], known: Field[], types: string[]): { fields: FormatField[]; skipped: FormatField[] } {
  const action = commonAction(types), columns = spots.filter((s) => /^([A-Z]{1,3}|col\d+)$/.test(s.at)), people = columns.filter((s) => PEOPLE.test(norm(s.label))).length >= 2, hasBirth = columns.some((s) => /\b(dob|birth)\b/.test(norm(s.label)));
  const starred = spots.some((s) => /\*|mandatory/i.test(s.label) || s.required), used: string[] = [], fields: FormatField[] = [], skipped: FormatField[] = [];
  // A Male/Female list on another column is a slip in the insurer's file
  const sexes = (s: SpotLike) => !!s.options?.some((o) => /^(fe)?male$/i.test(o)), stray = columns.find((s) => sexes(s) && !/gender|sex/i.test(s.label)), list = spots.map((s) => (s === stray ? { ...s, options: undefined } : stray && !s.options && /^(gender|sex)$/.test(norm(s.label)) ? { ...s, options: stray.options } : s));
  for (const s of list) {
    const f = guess(s, known, used, starred, { action, people, hasBirth }), n = norm(f.label); used.push(f.key);
    const useless = people && columns.some((c) => c.at === s.at) && !f.source && (BY_INSURER.test(n) || (LEAVING.test(n) && (action === 'add' || action === 'change')) || (action === 'delete' && /marriage|\bdom\b|dependant addition/.test(n)));
    (useless ? skipped : fields).push(f);
  }
  return { fields, skipped };
}
/** The value the portal fills in itself, for the live picture on the client's screen and for the real file. */
export type Known = Partial<Record<Source, string>>;

const ageOn = (birth: string, day: string) => { const [y, m, d] = birth.split('-').map(Number), [Y, M, D] = day.split('-').map(Number), n = Y - y - (M < m || (M === m && D < d) ? 1 : 0); return n >= 0 && n < 130 ? String(n) : ''; };
/** What the portal writes into a place it fills in itself. `answers` are the client's answers of the same record, by key. */
export function autoValue(q: FormatField, fields: FormatField[], known: Known, answers: Record<string, string>): string {
  if (q.source === 'fixed') return q.options?.[0] ?? '';
  if (q.source === 'action') return q.options?.[['add', 'delete', 'change'].indexOf(actionOf(known.endorsement_type ?? '') ?? '')] ?? '';
  if (q.source === 'age') { const b = answers[fields.find((f) => f.type === 'date' && /birth|\bdob\b/i.test(f.label))?.key ?? ''], on = answers._effective; return /^\d{4}-\d\d-\d\d$/.test(b ?? '') ? ageOn(b, /^\d{4}-\d\d-\d\d$/.test(on ?? '') ? on : todayIST()) : ''; }
  return known[q.source!] ?? '';
}
