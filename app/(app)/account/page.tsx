import { redirect } from 'next/navigation';
import { PasswordForm } from '@/components/auth-forms';
import { Card, Facts, PageHead } from '@/components/ui';
import { currentUser } from '@/lib/session';

export const metadata = { title: 'My account' };
export default async function Page() {
  const u = await currentUser(); if (!u) redirect('/login');
  return <><PageHead title="My account" /><div className="max-w-2xl space-y-5">{u.mustChange && <p className="rounded-lg bg-warn-bg px-4 py-3 text-warn">Choose your own password before you continue.</p>}
    <Card title="Details"><Facts items={[['Name', u.name], ['Email', u.email], ...(u.orgName ? [['Organisation', u.orgName] as [string, string]] : [])]} /></Card><Card title="Change password"><PasswordForm /></Card></div></>;
}
