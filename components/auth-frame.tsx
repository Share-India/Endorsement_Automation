import Image from 'next/image';
import type { ReactNode } from 'react';

export const AuthFrame = ({ title, children }: { title: string; children: ReactNode }) => <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
  <section className="hidden flex-col justify-between bg-navy p-12 text-white lg:flex"><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-lg bg-white"><Image src="/logo.png" alt="" width={36} height={36} /></span><span className="text-lg font-semibold">Share India Insurance Brokers</span></div>
    <div className="max-w-md"><p className="text-[34px] leading-tight font-semibold text-balance">Every policy change, from request to endorsement copy.</p><p className="mt-4 text-[17px] text-[#c3cfe2]">Raise a request, answer the insurer’s questions and download the final copy, without following up by email.</p></div>
    <p className="text-sm text-[#8fa3c4]">Need a login? Contact your relationship manager.</p></section>
  <section className="flex items-center justify-center p-6"><div className="w-full max-w-sm"><Image src="/logo.png" alt="Share India" width={52} height={52} className="mb-5 lg:hidden" /><h1 className="mb-6 text-2xl">{title}</h1>{children}</div></section></main>;
