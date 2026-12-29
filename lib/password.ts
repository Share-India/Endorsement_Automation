import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const N = 32768, R = 8, P = 1;
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string) { const salt = randomBytes(16); return `${salt.toString('base64')}.${(await derive(pw, salt)).toString('base64')}`; }
export async function verifyPassword(pw: string, stored: string) {
  const [salt, key] = stored.split('.').map((x) => Buffer.from(x, 'base64'));
  return timingSafeEqual(await derive(pw, salt), key);
}
export const sha256 = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export function passwordProblem(pw: string, email = '') {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'Use at most 200 characters.';
  if (!/[a-z]/i.test(pw) || !/\d/.test(pw)) return 'Use letters and at least one number.';
  if (email && pw.toLowerCase().includes(email.split('@')[0].toLowerCase())) return 'Do not use your email name in the password.';
  return null;
}
