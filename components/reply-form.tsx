'use client';
import { useState } from 'react';
import { api, Button, FilePicker, formOf, useAction } from './client';

export function ReplyForm({ id, needed }: { id: string; needed: boolean }) {
  const [open, setOpen] = useState(needed), [message, setMessage] = useState(''), [files, setFiles] = useState<File[]>([]), { busy, run } = useAction();
  if (!open) return <Button kind="ghost" onClick={() => setOpen(true)}>Send a message or document</Button>;
  return <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api(`/api/endorsements/${id}/reply`, formOf({ message }, files)), 'Sent to Share India')) { setMessage(''); setFiles([]); setOpen(false); } }}>
    <label className="block"><span className="mb-1 block text-sm font-medium text-navy">Your reply</span><textarea className="input" rows={3} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
    <FilePicker files={files} onChange={setFiles} accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.docx,.doc,.zip,.csv" label="Add the requested documents" />
    <div className="flex gap-2"><Button type="submit" busy={busy} disabled={!message.trim() && !files.length}>Send reply</Button>{!needed && <Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button>}</div></form>;
}
