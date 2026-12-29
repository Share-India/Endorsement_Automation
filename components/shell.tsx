'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { BarChart3, Bell, Building2, ClipboardList, FileSpreadsheet, FileText, History, Inbox, LayoutDashboard, ListChecks, LogOut, Mail, Menu, Plug, Plus, Settings2, Shield, User, Users, X } from 'lucide-react';
import { api, LiveRefresh } from './client';

type Me = { name: string; role: 'client' | 'employee' | 'super_admin'; orgName: string | null };
const signOut = async () => { await api('/api/auth/logout').catch(() => {}); location.href = '/login'; };
const Brand = ({ dark }: { dark?: boolean }) => <Link href="/" className="flex items-center gap-2.5"><span className="grid size-9 place-items-center rounded-lg bg-white"><Image src="/logo.png" alt="" width={30} height={30} /></span>
  <span className="leading-tight"><span className={`block text-[15px] font-semibold ${dark ? 'text-white' : 'text-navy'}`}>Share India</span><span className={`block text-xs ${dark ? 'text-[#b6c4db]' : 'text-soft'}`}>Endorsement Portal</span></span></Link>;
const BellLink = ({ unread, dark }: { unread: number; dark?: boolean }) => <Link href="/notifications" aria-label={`Notifications, ${unread} unread`} className={`relative rounded-lg p-2 ${dark ? 'text-white hover:bg-white/10' : 'text-navy hover:bg-mist'}`}><Bell size={20} />{unread > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-bad px-1 text-[11px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}</Link>;

const DESK = [['/desk', 'Overview', LayoutDashboard], ['/desk/endorsements', 'Endorsements', ClipboardList], ['/desk/review', 'Email review', Inbox], ['/desk/clients', 'Clients', Building2], ['/desk/emails', 'Email log', Mail], ['/desk/reports', 'Reports', BarChart3]] as const;
const ADMIN = [['/admin/organisations', 'Organisations', Building2], ['/admin/clients', 'Client logins', Users], ['/admin/employees', 'Employees', Shield], ['/admin/insurers', 'Insurance companies', FileText], ['/admin/policies', 'Policies', ListChecks], ['/admin/types', 'Endorsement types', Settings2], ['/admin/templates', 'Bulk templates', FileSpreadsheet], ['/admin/workflow', 'Workflow rules', Settings2], ['/admin/integrations', 'Integrations', Plug], ['/admin/audit', 'Audit log', History]] as const;

export function Shell({ me, unread, review, children }: { me: Me; unread: number; review: number; children: ReactNode }) {
  const path = usePathname(), [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const on = (h: string) => (h === '/desk' || h === '/' ? path === h : path === h || path.startsWith(h + '/'));
  if (me.role === 'client') {
    const nav = [['/', 'Home'], ['/endorsements', 'My endorsements']] as const;
    return <div className="min-h-dvh"><LiveRefresh />
      <header className="sticky top-0 z-30 border-b border-line bg-white"><div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4"><Brand />
        <nav aria-label="Main" className="ml-6 hidden gap-1 md:flex">{nav.map(([h, l]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined} className={`rounded-lg px-3 py-2 text-[15px] font-medium ${on(h) ? 'bg-sky text-royal-dark' : 'text-soft hover:text-navy'}`}>{l}</Link>)}</nav>
        <div className="ml-auto flex items-center gap-1"><Link href="/new" className="btn btn-primary max-sm:hidden"><Plus size={18} />New endorsement</Link><BellLink unread={unread} />
          <Link href="/account" aria-label="My account" className="rounded-lg p-2 text-navy hover:bg-mist"><User size={20} /></Link><button type="button" onClick={signOut} aria-label="Sign out" className="rounded-lg p-2 text-navy hover:bg-mist"><LogOut size={20} /></button></div></div>
        <nav aria-label="Main" className="flex border-t border-line md:hidden">{[...nav, ['/new', 'New'] as const].map(([h, l]) => <Link key={h} href={h} className={`flex-1 py-2.5 text-center text-sm font-medium ${on(h) ? 'border-b-2 border-royal text-royal-dark' : 'text-soft'}`}>{l}</Link>)}</nav></header>
      <main className="mx-auto max-w-6xl px-4 py-7">{children}</main></div>;
  }
  const item = ([h, l, I]: readonly [string, string, typeof Bell]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${on(h) ? 'bg-white/14 text-white' : 'text-[#c3cfe2] hover:bg-white/8 hover:text-white'}`}>
    <I size={18} aria-hidden />{l}{h === '/desk/review' && review > 0 && <span className="ml-auto rounded-full bg-[#f3b441] px-1.5 text-xs font-semibold text-navy">{review}</span>}</Link>;
  return <div className="min-h-dvh lg:pl-60"><LiveRefresh />
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col overflow-y-auto bg-navy p-3 [scrollbar-color:#35507c_transparent] [scrollbar-width:thin] transition-transform lg:translate-x-0 ${open ? '' : '-translate-x-full'}`}>
      <div className="mb-5 flex items-center justify-between px-1 pt-1"><Brand dark /><button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="p-1.5 text-white lg:hidden"><X size={20} /></button></div>
      <nav aria-label="Main" className="space-y-0.5">{DESK.map(item)}</nav>
      {me.role === 'super_admin' && <nav aria-label="Administration" className="mt-5 space-y-0.5 border-t border-white/12 pt-4"><p className="px-3 pb-1.5 text-[13px] text-[#8fa3c4]">Administration</p>{ADMIN.map(item)}</nav>}
      <div className="mt-auto flex items-center gap-1 border-t border-white/12 pt-3"><Link href="/account" className="min-w-0 flex-1 rounded-lg px-3 py-1.5 hover:bg-white/8"><span className="block truncate text-sm font-medium text-white">{me.name}</span><span className="block text-xs text-[#b6c4db]">{me.role === 'super_admin' ? 'Super admin' : 'Internal team'}</span></Link>
        <button type="button" onClick={signOut} aria-label="Sign out" className="rounded-lg p-2 text-[#c3cfe2] hover:bg-white/10"><LogOut size={18} /></button></div></aside>
    {open && <div className="fixed inset-0 z-30 bg-navy/50 lg:hidden" onClick={() => setOpen(false)} />}
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-white px-4 lg:px-7"><button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className="rounded-lg p-1.5 text-navy lg:hidden"><Menu size={22} /></button>
      <form action="/desk/endorsements" className="w-full max-w-md"><input name="q" type="search" aria-label="Search endorsements" placeholder="Search reference, policy or client" className="input min-h-9 py-1.5" /></form><div className="ml-auto"><BellLink unread={unread} /></div></header>
    <main className="px-4 py-6 lg:px-7">{children}</main></div>;
}
