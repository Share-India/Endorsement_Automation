// Shared by server and browser. No secrets here.
export const STATUSES = ['submitted', 'sent', 'acknowledged', 'under_process', 'info_required', 'info_submitted', 'on_hold', 'approved', 'completed', 'rejected'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  submitted: 'Submitted', sent: 'Sent to Insurance Company', acknowledged: 'Acknowledged', under_process: 'Under Process', info_required: 'Additional Information Required',
  info_submitted: 'Information Submitted', on_hold: 'On Hold', approved: 'Approved', completed: 'Completed', rejected: 'Rejected',
};
export const INFO_LABEL: Record<string, string> = { information: 'Additional information required', documents: 'Documents required', clarification: 'Clarification required' };
export type Tone = 'blue' | 'amber' | 'green' | 'red' | 'grey';
export const STATUS_TONE: Record<Status, Tone> = {
  submitted: 'grey', sent: 'blue', acknowledged: 'blue', under_process: 'blue', info_required: 'amber', info_submitted: 'blue', on_hold: 'amber', approved: 'green', completed: 'green', rejected: 'red',
};
export const CLOSED: Status[] = ['completed', 'rejected'];
export const isClosed = (s: Status) => CLOSED.includes(s);
/** Position on the client's progress tracker: Submitted, Sent, Acknowledged, Under process, Completed / Rejected. */
export const STAGES = ['Submitted', 'Sent to Insurer', 'Acknowledged', 'Under Process', 'Completed'] as const;
export const STAGE_OF: Record<Status, number> = { submitted: 0, sent: 1, acknowledged: 2, under_process: 3, info_required: 3, info_submitted: 3, on_hold: 3, approved: 3, completed: 4, rejected: 4 };

/** May an email move an endorsement from one status to another without a person? Late or out-of-order emails must not move it backwards. */
export function mayAutoMove(from: Status, to: Status): 'move' | 'record' | 'review' {
  if (from === to) return to === 'info_required' ? 'move' : 'record';
  if (isClosed(from)) return ['acknowledged', 'under_process'].includes(to) ? 'record' : 'review';
  if (to === 'acknowledged') return ['submitted', 'sent'].includes(from) ? 'move' : 'record';
  if (to === 'under_process') return ['approved', 'info_required'].includes(from) ? 'record' : 'move';
  return 'move';
}
