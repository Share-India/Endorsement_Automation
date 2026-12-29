import { IndividualForm } from '@/components/individual-form';
import { PageHead } from '@/components/ui';
import { formOptions } from '@/lib/form-options';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'New endorsement' };
export default async function Page() { const { user, actor } = await requirePage('client'); return <><PageHead title="Request one change" sub={user.orgName} /><IndividualForm o={await formOptions(actor)} /></>; }
