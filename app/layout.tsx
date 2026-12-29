import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Toasts } from '@/components/client';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Endorsement Portal | Share India', template: '%s | Share India' }, icons: { icon: '/logo.png' }, robots: { index: false, follow: false } };
export default function Root({ children }: { children: ReactNode }) { return <html lang="en-IN"><body>{children}<Toasts /></body></html>; }
