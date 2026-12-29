import { PageHead } from '@/components/ui';
import { WorkflowForm } from '@/components/workflow-form';
import { withCtx } from '@/lib/db';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Workflow rules' };
export default async function Page() { const { actor } = await requirePage('super_admin'); return <><PageHead title="Workflow rules" /><div className="max-w-4xl"><WorkflowForm rows={await withCtx(actor, (tx) => tx.all('SELECT key, value, label, help FROM workflow_configurations ORDER BY sort')) as any} /></div></>; }
