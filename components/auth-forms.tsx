'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, Button, Field } from './client';

function useSubmit(fn: (f: Record<string, string>) => Promise<void>) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return { busy, error, submit: async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; setBusy(true); setError(''); try { await fn(f); } catch (x: any) { setError(x.message); } setBusy(false); } };
}
const Problem = ({ text }: { text: string }) => text ? <p role="alert" className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{text}</p> : null;
export function LoginForm() {
  const s = useSubmit(async (f) => { await api('/api/auth/login', f); location.href = '/'; });
  return <form onSubmit={s.submit} className="space-y-4"><Problem text={s.error} />
    <Field label="Email"><input className="input" name="email" type="email" autoComplete="username" required autoFocus /></Field><Field label="Password"><input className="input" name="password" type="password" autoComplete="current-password" required /></Field>
    <Button type="submit" busy={s.busy} className="w-full">Sign in</Button><p className="text-center text-sm"><Link className="link" href="/forgot">Forgot your password?</Link></p></form>;
}
export function ForgotForm() {
  const [sent, setSent] = useState(false), s = useSubmit(async (f) => { await api('/api/auth/forgot', f); setSent(true); });
  if (sent) return <p>If this address has a login, a link to choose a new password is on its way. It works for one hour.</p>;
  return <form onSubmit={s.submit} className="space-y-4"><Problem text={s.error} /><Field label="Email"><input className="input" name="email" type="email" required autoFocus /></Field><Button type="submit" busy={s.busy} className="w-full">Email me a link</Button></form>;
}
const same = (f: Record<string, string>) => { if (f.next !== f.again) throw new Error('The two new passwords are not the same.'); };
const NewPassword = () => <><Field label="New password" help="At least 10 characters, with letters and a number"><input className="input" name="next" type="password" autoComplete="new-password" minLength={10} required /></Field><Field label="New password again"><input className="input" name="again" type="password" autoComplete="new-password" required /></Field></>;
export function ResetForm({ token }: { token: string }) {
  const [done, setDone] = useState(false), s = useSubmit(async (f) => { same(f); await api('/api/auth/reset', { token, next: f.next }); setDone(true); });
  if (done) return <p>Your password is saved. <Link className="link" href="/login">Sign in</Link></p>;
  return <form onSubmit={s.submit} className="space-y-4"><Problem text={s.error} /><NewPassword /><Button type="submit" busy={s.busy} className="w-full">Save password</Button></form>;
}
export function PasswordForm() {
  const s = useSubmit(async (f) => { same(f); await api('/api/auth/password', f); location.href = '/'; });
  return <form onSubmit={s.submit} className="max-w-sm space-y-4"><Problem text={s.error} /><Field label="Current password"><input className="input" name="current" type="password" autoComplete="current-password" required /></Field><NewPassword /><Button type="submit" busy={s.busy}>Change password</Button></form>;
}
