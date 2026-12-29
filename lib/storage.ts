import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { env } from './env';
import { AppError } from './errors';
import { sha256 } from './password';

// Files live outside the web root and are only served by /api/documents after an access check.
export type StoredFile = { fileName: string; mime: string; size: number; sha256: string; storageKey: string };
const MB = 1048576;
export const MAX_FILE = 10 * MB, MAX_TOTAL = 20 * MB, MAX_FILES = 10;
const zip = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])), ole = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
const TYPES: Record<string, [string, (b: Buffer) => boolean]> = {
  pdf: ['application/pdf', (b) => b.subarray(0, 1024).includes('%PDF-')],
  jpg: ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8], jpeg: ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8],
  png: ['image/png', (b) => b.subarray(1, 4).toString() === 'PNG'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip], docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip],
  xls: ['application/vnd.ms-excel', ole], doc: ['application/msword', ole], zip: ['application/zip', zip],
  csv: ['text/csv', (b) => !b.includes(0)], txt: ['text/plain', (b) => !b.includes(0)],
};
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.xlsx,.xls,.docx,.doc,.zip,.csv';
export const cleanName = (n: string) => n.replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e]/g, '_').replace(/^\.+/, '_').slice(-140) || 'file';

export function fileProblem(name: string, data: Buffer): string | null {
  const t = TYPES[name.split('.').pop()?.toLowerCase() ?? ''];
  if (!t) return `${name}: this file type is not accepted. Use PDF, image, Word, Excel, CSV or ZIP.`;
  if (!data.length) return `${name} is empty.`;
  if (data.length > MAX_FILE) return `${name} is larger than 10 MB.`;
  return t[1](data) ? null : `${name}: the content does not match the file type. Save it again and retry.`;
}
export async function store(name: string, data: Buffer): Promise<StoredFile> {
  const n = new Date(), key = `${n.getUTCFullYear()}/${String(n.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}`, p = path.join(env.storageDir, key);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, data, { flag: 'wx' });
  return { fileName: cleanName(name), mime: TYPES[name.split('.').pop()?.toLowerCase() ?? '']?.[0] ?? 'application/octet-stream', size: data.length, sha256: sha256(data), storageKey: key };
}
export async function load(key: string) {
  if (!/^\d{4}\/\d\d\/[0-9a-f-]{36}$/.test(key)) throw new AppError('File not found.', 404);
  return fs.readFile(path.join(env.storageDir, key)).catch(() => { throw new AppError('The file is missing from storage. Contact the administrator.', 404); });
}
export const discard = (files: StoredFile[]) => Promise.all(files.map((f) => fs.unlink(path.join(env.storageDir, f.storageKey)).catch(() => {})));

export type Upload = { name: string; data: Buffer };
export function checkUploads(files: Upload[]) {
  if (files.length > MAX_FILES) throw new AppError(`Attach at most ${MAX_FILES} files.`);
  for (const f of files) { const p = fileProblem(f.name, f.data); if (p) throw new AppError(p); }
  if (files.reduce((n, f) => n + f.data.length, 0) > MAX_TOTAL) throw new AppError('The files together are larger than 20 MB. Attach smaller files.');
}
/** Saves files, runs the database work, and removes the files again if that work fails. */
export async function withStored<T>(files: Upload[], fn: (stored: StoredFile[]) => Promise<T>): Promise<T> {
  checkUploads(files);
  const stored: StoredFile[] = [];
  try { for (const f of files) stored.push(await store(f.name, f.data)); return await fn(stored); }
  catch (e) { await discard(stored); throw e; }
}
