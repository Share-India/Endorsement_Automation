import { AuthFrame } from '@/components/auth-frame';
import { ResetForm } from '@/components/auth-forms';

export const metadata = { title: 'Choose a password', referrer: 'no-referrer' as const };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) { return <AuthFrame title="Choose a password"><ResetForm token={(await searchParams).token ?? ''} /></AuthFrame>; }
