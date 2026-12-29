import { redirect } from 'next/navigation';
import { AuthFrame } from '@/components/auth-frame';
import { LoginForm } from '@/components/auth-forms';
import { currentUser } from '@/lib/session';

export const metadata = { title: 'Sign in' };
export default async function Page() { if (await currentUser()) redirect('/'); return <AuthFrame title="Sign in"><LoginForm /></AuthFrame>; }
