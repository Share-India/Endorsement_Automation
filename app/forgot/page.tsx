import { AuthFrame } from '@/components/auth-frame';
import { ForgotForm } from '@/components/auth-forms';

export const metadata = { title: 'Forgot password' };
export default function Page() { return <AuthFrame title="Forgot your password?"><ForgotForm /></AuthFrame>; }
