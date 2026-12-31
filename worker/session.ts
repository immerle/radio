// Signed cookies. The purpose is part of what is signed, so that a cookie of one
// kind is never accepted as another.
type Purpose = 'session' | 'oauth';

// __Host- makes browsers require Secure, Path=/ and no Domain.
const cookieName = (purpose: Purpose) => `__Host-radio-${purpose}`;
const encoder = new TextEncoder();

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export async function sealCookie(purpose: Purpose, secret: string, value: object, maxAge: number): Promise<string> {
  const payload = toB64(encoder.encode(JSON.stringify({ ...value, exp: Date.now() + maxAge * 1000 })));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(`${purpose}.${payload}`));
  return `${cookieName(purpose)}=${payload}.${toB64(new Uint8Array(signature))}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export const clearCookie = (purpose: Purpose) => `${cookieName(purpose)}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export async function openCookie<T extends object>(purpose: Purpose, secret: string, req: Request): Promise<T | null> {
  const prefix = `${cookieName(purpose)}=`;
  const cookie = req.headers.get('Cookie')?.split(/;\s*/).find((c) => c.startsWith(prefix));
  const [payload, signature, ...rest] = cookie?.slice(prefix.length).split('.') ?? [];
  if (!payload || !signature || rest.length) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64(signature), encoder.encode(`${purpose}.${payload}`));
    if (!ok) return null;
    const value = JSON.parse(new TextDecoder().decode(fromB64(payload))) as T & { exp: number };
    return value.exp > Date.now() ? value : null;
  } catch {
    return null;
  }
}
