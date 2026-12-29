'use client';
import { useState } from 'react';
import { api, Button, useAction } from './client';

export function IntegrationActions({ live }: { live: boolean }) {
  const { busy, run } = useAction(), [out, setOut] = useState<{ ok: boolean; text: string }[]>([]);
  const go = (action: string) => run(async () => setOut((await api('/api/admin/mailbox', { action })).lines));
  return <div><div className="flex flex-wrap gap-2"><Button busy={busy} disabled={!live} onClick={() => go('test')}>Test the connection</Button><Button kind="ghost" busy={busy} disabled={!live} onClick={() => go('run')}>Send and read now</Button></div>
    {out.length > 0 && <ul className="mt-3 space-y-1 text-sm">{out.map((l, i) => <li key={i} className={l.ok ? 'text-ok' : 'text-bad'}>{l.text}</li>)}</ul>}</div>;
}
