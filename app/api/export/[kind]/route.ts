import { download, route, XLSX } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { makeWorkbook } from '@/lib/excel';
import { fmtDate, fmtTime, todayIST } from '@/lib/format';
import { listEndorsements, report } from '@/lib/queries';
import { STATUS_LABEL } from '@/lib/status';

export const GET = route([], async ({ req, actor, params }) => {
  const f = Object.fromEntries(req.nextUrl.searchParams), staff = actor.role !== 'client';
  if (params.kind === 'endorsements') {
    const { rows } = await withCtx(actor, async (tx) => { await tx.run(`INSERT INTO audit_logs (actor_id, actor_role, action, entity) VALUES ($1,$2,'export','endorsements')`, [actor.userId, actor.role]); return listEndorsements(tx, f, true); });
    return download(await makeWorkbook([{ name: 'Endorsements', columns: ['Reference', 'Batch', ...(staff ? ['Client'] : []), 'Policy Number', 'Policy Type', 'Insurance Company', 'Endorsement Type', 'Insured Name', 'Change Required', 'Effective Date', 'Submitted (IST)', 'Status', 'Last Updated (IST)', ...(staff ? ['Due (IST)', 'Overdue', 'Assigned To'] : []), 'Insurer Response'],
      rows: rows.map((r) => [r.ref, r.batch_ref, ...(staff ? [r.org] : []), r.policy_number, r.policy_type, r.insurer, r.type, r.insured_name, r.description, fmtDate(r.effective_date), fmtTime(r.created_at), STATUS_LABEL[r.status], fmtTime(r.updated_at), ...(staff ? [fmtTime(r.sla_due_at), r.overdue ? 'Yes' : 'No', r.assignee] : []), r.insurer_response]) }]), `endorsements-${todayIST()}.xlsx`, XLSX);
  }
  if (params.kind !== 'report') throw new AppError('Not found', 404);
  if (!staff) throw new AppError('You do not have permission for this.', 403);
  const r = await withCtx(actor, (tx) => report(tx, f)), n = (x: number | null) => (x == null ? '' : Math.round(x * 10) / 10);
  const group = (name: string, rows: any[]) => ({ name, columns: [name, 'Total', 'Pending', 'Completed', 'Overdue', 'Average turnaround (hours)', 'Average insurer response (hours)'], rows: rows.map((x) => [x.name, x.total, x.open, x.completed, x.overdue, n(x.turnaround), n(x.response)]) });
  return download(await makeWorkbook([{ name: 'Summary', columns: ['Measure', 'Value'], rows: [['Total endorsements', r.totals.total], ['Completed', r.totals.completed], ['Rejected', r.totals.rejected], ['Pending', r.totals.pending], ['Overdue', r.totals.overdue], ['Average turnaround (hours)', n(r.totals.turnaround)], ['Average insurer response (hours)', n(r.totals.response)]] },
    { name: 'By month', columns: ['Month', 'Received', 'Completed so far'], rows: r.months.map((m) => [m.month, m.received, m.completed]) }, group('Insurance company', r.insurers), group('Client', r.clients), group('Endorsement type', r.types), group('Employee', r.employees)]), `endorsement-report-${todayIST()}.xlsx`, XLSX);
});
