import { timingSafeEqual } from 'node:crypto';
import { after, NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';
import type { Actor, Role } from './db';
import type { User } from './auth';
import { env } from './env';
import { AppError } from './errors';
import { sha256 } from './password';
import { actorOf, currentUser } from './session';
import type { Upload } from './storage';

type Params = { params: Promise<Record<string, string>> };
type Call = { req: NextRequest; params: Record<string, string>; actor: Actor; user: User & { token: string } };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function failure(e: any) {
  if (e instanceof AppError) return json({ error: e.message, fields: e.fields }, e.status);
  if (e instanceof ZodError) return json({ error: e.issues[0].message, fields: Object.fromEntries(e.issues.map((i) => [i.path.join('.'), i.message])) }, 422);
  if (e instanceof SyntaxError) return json({ error: 'The request could not be read.' }, 400);
  if (e?.code === '22P02') return json({ error: 'The address of this record is not valid.' }, 400);
  if (e?.code === '23505') return json({ error: 'A record with the same details already exists.' }, 409);
  if (e?.code === '23503') return json({ error: 'This record is still in use, or a linked record is missing.' }, 409);
  if (e?.code === '42501') return json({ error: 'You do not have permission for this.' }, 403);
  console.error('Request failed:', e); // details stay on the server
  return json({ error: 'Something went wrong on the server. Try again, and contact support if it continues.' }, 500);
}
/** Other websites must not be able to use a signed-in person's session. */
function sameOrigin(req: NextRequest) {
  const o = req.headers.get('origin'), ok = [req.headers.get('host'), new URL(env.appUrl).host];
  return o ? URL.canParse(o) && ok.includes(new URL(o).host) : req.headers.get('sec-fetch-site') !== 'cross-site';
}
/** Wraps every API route: origin check, sign-in, role, and errors without internal details. An empty role list means any signed-in person. */
export const route = (roles: Role[], fn: (c: Call) => Promise<unknown>) => async (req: NextRequest, ctx: Params) => {
  try {
    if (req.method !== 'GET' && !sameOrigin(req)) throw new AppError('This request came from another website.', 403);
    const user = await currentUser();
    if (!user) throw new AppError('Please sign in again.', 401);
    if (user.mustChange && !req.nextUrl.pathname.startsWith('/api/auth/')) throw new AppError('Choose a new password first.', 403);
    if (roles.length && !roles.includes(user.role)) throw new AppError('You do not have permission for this.', 403);
    const out = await fn({ req, params: await ctx.params, actor: actorOf(user), user });
    return out instanceof Response ? out : json(out ?? { ok: true });
  } catch (e) { return failure(e); }
};
/** For routes without a session (sign-in, password reset). */
export const open = (fn: (req: NextRequest) => Promise<unknown>) => async (req: NextRequest) => {
  try { if (!sameOrigin(req)) throw new AppError('This request came from another website.', 403); const out = await fn(req); return out instanceof Response ? out : json(out ?? { ok: true }); } catch (e) { return failure(e); }
};
/** For n8n: a shared secret in the Authorization header. */
export const automation = (fn: (req: NextRequest, p: Record<string, string>) => Promise<unknown>) => async (req: NextRequest, ctx: Params) => {
  try {
    const given = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
    if (env.automationToken.length < 32) throw new AppError('AUTOMATION_TOKEN is not set on the server.', 503);
    if (!timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(env.automationToken)))) throw new AppError('The automation token is not correct.', 401);
    return json(await fn(req, await ctx.params));
  } catch (e) { return failure(e); }
};
const hits = new Map<string, { n: number; until: number }>();
/** A small per-address limit for sign-in routes. Nginx should add its own limit (docs/DEPLOYMENT.md). */
export function limit(req: NextRequest, name: string, max: number, minutes = 10) {
  const k = `${name}:${req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ?? 'direct'}`, now = Date.now(), h = hits.get(k);
  if (hits.size > 10_000) hits.clear();
  if (!h || h.until < now) hits.set(k, { n: 1, until: now + minutes * 6e4 }); else if (++h.n > max) throw new AppError(`Too many attempts. Try again in ${minutes} minutes.`, 429);
}
/** Reads a form with one JSON part named "data" and any number of files. */
export async function readForm(req: NextRequest) {
  if (+(req.headers.get('content-length') ?? 0) > 32 * 1048576) throw new AppError('The files together are too large.', 413);
  const f = await req.formData(), get = async (k: string): Promise<Upload[]> => Promise.all(f.getAll(k).filter((x): x is File => x instanceof File && !!x.name).map(async (x) => ({ name: x.name, data: Buffer.from(await x.arrayBuffer()) })));
  return { data: JSON.parse(String(f.get('data') ?? '{}')), files: await get('files'), sheet: (await get('sheet'))[0] };
}
/** Sends waiting emails right after the answer has gone out, so people do not wait for the mail server. The worker or n8n picks up anything left. */
export const sendSoon = () => after(async () => { try { const { processOutbox } = await import('./email/outbox'); await processOutbox(); } catch (e: any) { console.error('Sending failed:', e.message); } });
export const download = (data: Buffer, name: string, mime: string, inline = false) => new Response(new Uint8Array(data), { headers: { 'Content-Type': mime, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" } });
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
