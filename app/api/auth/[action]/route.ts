import { NextResponse, type NextRequest } from 'next/server';
import { limit, open, sendSoon } from '@/lib/api';
import { changePassword, forgotPassword, login, logout, resetPassword, SESSION_HOURS } from '@/lib/auth';
import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { COOKIE, currentUser } from '@/lib/session';

const str = (v: unknown, max = 300) => { if (typeof v !== 'string' || !v || v.length > max) throw new AppError('Fill in every field.'); return v; };
export const POST = async (req: NextRequest, ctx: { params: Promise<{ action: string }> }) => {
  const { action } = await ctx.params;
  return open(async () => {
    const b = action === 'logout' ? {} : await req.json();
    const cookie = (value: string, maxAge: number) => { const r = NextResponse.json({ ok: true }); r.cookies.set(COOKIE, value, { httpOnly: true, sameSite: 'lax', path: '/', maxAge, secure: env.appUrl.startsWith('https:') }); return r; };
    switch (action) {
      case 'login': limit(req, 'login', 30); return cookie(await login(str(b.email), str(b.password)), SESSION_HOURS * 3600);
      case 'logout': { const u = await currentUser(); if (u) await logout(u.token); return cookie('', 0); }
      case 'password': { const u = await currentUser(); if (!u) throw new AppError('Please sign in again.', 401); limit(req, 'password', 15); return changePassword(u.id, str(b.current), str(b.next), u.token); }
      case 'forgot': limit(req, 'forgot', 8); await forgotPassword(str(b.email)); sendSoon(); return { ok: true };
      case 'reset': limit(req, 'reset', 15); return resetPassword(str(b.token), str(b.next));
      default: throw new AppError('Not found', 404);
    }
  })(req);
};
