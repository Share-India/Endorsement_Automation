import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { userFromToken, type User } from './auth';
import type { Actor, Role } from './db';

export const COOKIE = 'si_session';
export const currentUser = cache(async (): Promise<(User & { token: string }) | null> => {
  const token = (await cookies()).get(COOKIE)?.value; if (!token) return null;
  const u = await userFromToken(token); return u ? { ...u, token } : null;
});
export const actorOf = (u: User): Actor => ({ userId: u.id, role: u.role, orgId: u.orgId });
/** First line of every page: who is signed in, and may they see this page? */
export async function requirePage(...roles: Role[]) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.mustChange) redirect('/account?change=1');
  if (roles.length && !roles.includes(user.role)) redirect('/');
  return { user, actor: actorOf(user) };
}
export const STAFF: Role[] = ['employee', 'super_admin'];
