import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, freshText } from '../../lib/email/classify';
import { findRefs } from '../../lib/email/match';

const CASES: [string, string | null, string?][] = [
  // The two examples from the specification
  ['Dear Team, the requested endorsement has been processed. Please find the attached endorsement copy.', 'completed'],
  ['Please provide the updated employee details and supporting documents.', 'info_required', 'information'],
  // Completed
  ['Dear Sir,\nPFA endorsement copy.\nRegards', 'completed'],
  ['Endorsement has been successfully issued and the schedule is attached.', 'completed'],
  ['We have processed the endorsement. For any further queries please contact us.', 'completed'],
  ['Done.', 'completed'],
  ['Please find attached the endorsement schedule for policy no. 123. Kindly share the same with the client.', 'completed'],
  // Must not be read as completed
  ['The endorsement will be processed within 3 working days.', 'under_process'],
  ['Once the endorsement has been processed we will share the copy.', 'under_process'],
  ['The endorsement has not been processed yet as we are awaiting your confirmation.', 'info_required'],
  ['Your request is being processed.', 'under_process'],
  ['We will share the endorsement copy after approval.', 'under_process'],
  // Information
  ['Kindly share the joining letter and Aadhaar copy of the member.', 'info_required', 'documents'],
  ['There is a mismatch in the date of birth. Kindly clarify.', 'info_required', 'clarification'],
  ['We are unable to process the request without the RC copy.', 'info_required', 'documents'],
  ['Date of joining is missing for 2 members.', 'info_required'],
  // Rejected
  ['We regret to inform you that the endorsement request has been rejected.', 'rejected'],
  ['The request cannot be accepted as backdated additions are not allowed.', 'rejected'],
  ['We are unable to process this endorsement as the policy has expired.', 'rejected'],
  // Others
  ['The case has been kept on hold till the premium is reconciled.', 'on_hold'],
  ['The endorsement request has been approved by underwriting.', 'approved'],
  ['We have received your request. Your ticket number is 88123.', 'acknowledged'],
  ['We acknowledge receipt of your email.', 'acknowledged'],
  ['Our team is working on this.', 'under_process'],
  ['Request forwarded to the underwriting team.', 'under_process'],
  ['Good morning', null],
  ['Thank you for your patience.', null],
];
for (const [text, status, kind] of CASES) test(`${status ?? 'unclear'}: ${text.slice(0, 70).replace(/\n/g, ' ')}`, () => {
  const v = classify(text);
  assert.equal(v.status, status, JSON.stringify(v));
  if (kind) assert.equal(v.infoKind, kind);
  assert.ok(!v.conflict);
});
test('an email that says two things goes to a person', () => {
  assert.ok(classify('The endorsement for Ravi has been processed. For Meena, please provide the Aadhaar copy.').conflict);
  assert.ok(classify('Addition has been processed. The deletion request has been rejected.').conflict);
});
test('quoted history and disclaimers are never read', () => {
  const q = 'Please find attached the endorsement copy.';
  assert.equal(freshText(`Noted.\n\nOn Mon, 5 Jan 2026 at 10:00, Share India <service.ins@shareindia.co.in> wrote:\n> ${q}`), 'Noted.');
  assert.equal(freshText(`Noted.\n\nOn Mon, 5 Jan 2026 at 10:00, Share India Insurance Brokers\n<service.ins@shareindia.co.in> wrote:\n\n${q}`), 'Noted.');
  assert.equal(freshText(`Noted.\n\nFrom: Share India <a@b.c>\nSent: Monday\nTo: X\nSubject: Y\n\n${q}`), 'Noted.');
  assert.equal(freshText(`Noted.\n-----Original Message-----\n${q}`), 'Noted.');
  assert.equal(freshText(`Noted.\nDisclaimer: this has been issued to you`), 'Noted.');
  assert.equal(freshText(`On Mon, 5 Jan 2026, A <a@b.c> wrote:\n> hello\n\nWe have received your request.`), 'We have received your request.');
});
test('reference numbers', () => {
  assert.deepEqual(findRefs('RE: Ref: SI-END-2026-000123 and si end 2026 000124, SI–END–2026–000123'), ['SI-END-2026-000123', 'SI-END-2026-000124']);
  assert.deepEqual(findRefs('SI-END-2026-0001234 SI-END-26-000123 SI-BAT-2026-000001'), []);
});
