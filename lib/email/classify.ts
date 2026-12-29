// Fixed rules that read an insurer's reply. Pure functions, covered by tests/unit/classify.test.ts.
import type { Status } from '../status';

export type Verdict = { status: Status | null; infoKind?: 'information' | 'documents' | 'clarification'; confidence: number; source: 'rules' | 'ai'; requested?: string; reason: string; conflict?: boolean };

/** Keeps only what the sender wrote now: no quoted emails, no disclaimer. */
export function freshText(text: string): string {
  const L = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n'), out: string[] = [];
  for (let i = 0; i < L.length; i++) {
    const s = L[i].trim();
    if (s.startsWith('>')) continue;
    const intro = /^on\b.{6,200}\bwrote:\s*$/i.test(s) ? 1 : /^on\b.{6,}/i.test(s) && /^.{0,160}\bwrote:\s*$/i.test((L[i + 1] ?? '').trim()) ? 2 : 0;
    if (intro) { const next = L.slice(i + intro).find((x) => x.trim()); if (next?.trim().startsWith('>')) { i += intro - 1; continue; } break; }
    if (/^-{2,}\s*(original message|forwarded message|original appointment)/i.test(s) || /^_{10,}$/.test(s) || /^begin forwarded message:/i.test(s)) break;
    if (/^\*?from:\*?\s/i.test(s) && L.slice(i + 1, i + 6).some((x) => /^\*?(sent|date|to|subject):/i.test(x.trim()))) break;
    if (/^(\*+\s*)?(disclaimer|confidentiality notice|confidentiality)\b/i.test(s) || /^this (e-?mail|message)( message)?( and any| \(|, including| is (confidential|intended)| contains)/i.test(s)) break;
    out.push(L[i].trimEnd());
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const sentences = (t: string) => t.replace(/\b(no|nos|mr|mrs|ms|dr|pvt|ltd|rs|ref|sr)\./gi, '$1').replace(/([^\n.!?:;])\n(?=[a-z(])/g, '$1 ').split(/(?<=[.!?;])\s+|\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

const NOT_YET = /\b(will|shall|would|to) be\b|\b(once|after|when|until|till|unless|if|before|upon|pending|yet to|not yet|subject to|in order to|so that|cannot|can not|can't|could not|unable|not (been )?(processed|issued|completed|approved|endorsed)|has not|have not|hasn't|awaiting)\b/i;
const DONE = [
  /\b(has|have|is|are|was|were|stands?|been|got)( now| already| been| successfully| duly)* (processed|completed|issued|endorsed|effected|incorporated|passed|executed|carried out|updated in (the|our) (policy|system|records))\b/i,
  /\b(we|team) (have |has )?(successfully |duly |now )*(processed|completed|issued|passed|effected|incorporated)\b/i,
  /\b(attached|enclosed|attaching|enclosing|find|sharing|pfa)\b.{0,60}\b(endorsement (copy|copies|certificate|schedule|letter|document)|endorsed (policy|copy)|updated policy (copy|schedule)|revised policy (copy|schedule))\b/i,
  /\b(endorsement (copy|certificate|schedule)|endorsed policy)\b.{0,30}\b(is|are) (attached|enclosed)\b/i,
  /^(processed|completed|done|issued)( successfully)?[.!]?$/i, /\bsuccessfully (processed|completed|issued|endorsed)\b/i,
];
const REJECT = [
  /\b(has|have|is|are|been|stands?)( been| hereby)* (rejected|declined|disapproved|repudiated)\b/i, /\b(we|underwriters?|team) (have |has |hereby |must |regret to )*(reject|rejected|decline|declined)\b/i,
  /\b(request|endorsement|change|proposal) (is |are )?(not (feasible|possible|permissible|admissible|acceptable|allowed|approved)|cannot be (accepted|processed|considered|approved|done|endorsed))/i,
  /\b(unable|not able|not in a position|regret our inability) to (accept|process|consider|approve|proceed|endorse|entertain)\b/i, /\bcannot (accept|process|approve|consider|entertain)\b/i,
];
const HOLD = [/\b(on|under) hold\b/i, /\bkept (in abeyance|pending)\b/i, /\bput on hold\b/i];
const ASK = [
  /\b(please|kindly|pls|plz|request you to|requested to|requesting you to|need you to|could you|can you|you may)\b.{0,40}\b(provide|share|submit|send|furnish|upload|forward|attach|arrange|clarify|resend|re-?share|mention|specify|fill|complete|sign|confirm)\b/i,
  /\b(we|team|underwriters?)( will| would|'d)?( also| still| further)? (require|need|requires|needs)\b/i, /\b(is|are) (still )?(required|needed|missing|awaited|not (received|attached|legible|clear|provided))\b/i,
  /\b(following|below|additional|further|pending|mandatory|missing) (documents?|details?|information|requirements?|data|clarifications?)\b/i, /\bawaiting (your|the|for)\b.{0,50}\b(documents?|details?|confirmation|clarification|information|reply|response)\b/i, /\b(clarification|discrepancy|mismatch)\b.{0,40}\b(required|needed|observed|found)\b/i,
];
const ASK_NOT = /\b(feedback|rate (us|our)|survey|share (the|this|it|same).{0,30}\b(with|to) (the )?(client|customer|insured|member)|forward (the|this|it|same).{0,30}\bto (the )?(client|customer|insured)|(call|contact|reach|write to|get in touch)|confirm (the )?receipt|do not (reply|share)|for (any|further) (further )?(queries|assistance|information|details|clarification)|if you (have|need|require)|should you (have|need|require)|let us know if|feel free|no (further|additional) (documents?|details?|information|action) (is |are )?(required|needed)|bear with|allow us)\b/i;
const APPROVED = [/\b(has|have|is|are|been)( been)? approved\b/i, /\bapproval (is|has been|was) (granted|received|given)\b/i, /\bwe (hereby |have )?approve[d]?\b/i];
const WORKING = [/\b(is|are|being|currently|still)( being| currently| now)? (under process|in process|processed|in progress|under review|reviewed|under consideration|under processing|worked (up)?on|with (the|our) (underwrit|operations|concerned))/i,
  /\b(will|shall) be (processed|issued|completed|done|shared|updated|endorsed|actioned)\b/i, /\b(working on|under process|in process|under progress|work in progress|\bwip\b)\b/i, /\b(forwarded|assigned|escalated|marked|shared) .{0,40}\b(team|department|underwriters?|operations)\b/i, /\bwe (will|shall) (process|revert|update|get back|share|issue)\b/i, /\ballow us\b.{0,30}\b(days?|hours?|time)\b/i];
const RECEIVED = [/\b(received|acknowledge|in receipt of|acknowledging)\b.{0,50}\b(request|e?-?mail|endorsement|query|communication|documents?|case)\b/i, /\b(request|e?-?mail|endorsement|query|case|ticket|sr|service request)\b.{0,60}\b(received|registered|logged|created|raised|acknowledged|generated)\b/i, /\b(ticket|service request|sr|case|interaction) (no|number|id)\b/i, /^(noted|received|acknowledged)\b/i];

export function classify(raw: string): Verdict {
  const S = sentences(raw), hit = (rs: RegExp[], ok: (s: string) => boolean = () => true) => S.filter((s) => rs.some((r) => r.test(s)) && ok(s));
  const ask = hit(ASK, (s) => !ASK_NOT.test(s) && !/\b(please|kindly|pls) (find|note|refer|see)\b/i.test(s));
  const done = hit(DONE, (s) => !NOT_YET.test(s) && !ask.includes(s) && !/\b(rejected|declined)\b/i.test(s));
  const reject = hit(REJECT, (s) => !/\b(without|until|unless|till|in the absence|due to (the )?(non|missing|pending|incomplete)|as (the )?(documents?|details?|information))\b/i.test(s));
  const blocked = hit(REJECT).filter((s) => !reject.includes(s)); // "cannot process until documents are received" asks for something
  const hold = hit(HOLD), approved = hit(APPROVED, (s) => !NOT_YET.test(s)), working = hit(WORKING), received = hit(RECEIVED);
  const wants = [...new Set([...ask, ...blocked])];
  const requested = wants.join('\n').slice(0, 1500), all = wants.join(' ');
  const infoKind = /\bclarif|discrepan|mismatch/i.test(all) ? 'clarification' as const : /\b(documents?|copy|copies|proof|certificate|form|kyc|aadhaar|pan card|invoice|rc book|scanned?|attachments?|letterhead|annexure)\b/i.test(all) && !/\b(details|information)\b.{0,60}\b(and|&)\b/i.test(all) ? 'documents' as const : 'information' as const;
  const strong: [Status, string[]][] = ([['completed', done], ['rejected', reject], ['info_required', wants]] as [Status, string[]][]).filter(([, h]) => h.length);
  const v = (status: Status, h: string[], confidence: number): Verdict => ({ status, confidence, source: 'rules', reason: h[0].slice(0, 300), ...(status === 'info_required' ? { infoKind, requested } : {}) });
  if (strong.length > 1) return { ...v(strong.find(([s]) => s === 'info_required')?.[0] ?? strong[0][0], strong.flatMap(([, h]) => h), 0.4), conflict: true, reason: `The email says different things: ${strong.map(([, h]) => `"${h[0].slice(0, 140)}"`).join(' and ')}` };
  if (strong.length) return v(strong[0][0], strong[0][1], 0.92);
  if (hold.length) return v('on_hold', hold, 0.9);
  if (approved.length) return v('approved', approved, 0.9);
  if (working.length) return v('under_process', working, 0.88);
  if (received.length) return v('acknowledged', received, 0.88);
  return { status: null, confidence: 0, source: 'rules', reason: 'The wording was not recognised' };
}
