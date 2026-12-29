import { BulkForm } from '@/components/bulk-form';
import { PageHead } from '@/components/ui';
import { formOptions } from '@/lib/form-options';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Bulk upload' };
export default async function Page() { const { user, actor } = await requirePage('client'); return <><PageHead title="Request many changes" sub={user.orgName} /><BulkForm o={await formOptions(actor)} /></>; }
