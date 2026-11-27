// Web Crypto based HMAC-SHA256 Session Token Generator and Verifier

const SESSION_MAX_AGE_DAYS = 30;
export const COOKIE_NAME = 'vault_session';

async function getHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret || 'default-secret-salt-vault-key-2025'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBuffer(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes.buffer;
}

export async function createSessionToken(secret: string): Promise<string> {
  const exp = Date.now() + SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const payload = JSON.stringify({ exp, v: 1 });
  const b64Payload = btoa(payload);

  const key = await getHmacKey(secret);
  const enc = new TextEncoder();
  const signatureBuffer = await crypto.subtle.sign('HMAC', key, enc.encode(b64Payload));
  const hexSig = bufferToHex(signatureBuffer);

  return `${b64Payload}.${hexSig}`;
}

export async function verifySessionToken(token: string | null | undefined, secret: string): Promise<boolean> {
  if (!token || !token.includes('.')) return false;

  try {
    const [b64Payload, hexSig] = token.split('.');
    if (!b64Payload || !hexSig) return false;

    const payloadStr = atob(b64Payload);
    const payload = JSON.parse(payloadStr);

    if (!payload.exp || typeof payload.exp !== 'number') return false;
    if (Date.now() > payload.exp) return false;

    const key = await getHmacKey(secret);
    const enc = new TextEncoder();
    const sigBuffer = hexToBuffer(hexSig);

    const isValid = await crypto.subtle.verify('HMAC', key, sigBuffer, enc.encode(b64Payload));
    return isValid;
  } catch {
    return false;
  }
}

export function extractAuthToken(request: Request): string | null {
  // 1. Check Authorization: Bearer <token>
  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.substring(7).trim();
  }

  // 2. Check Cookie: vault_session=<token>
  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader) {
    const cookies = cookieHeader.split(';').map(c => c.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith(`${COOKIE_NAME}=`)) {
        return cookie.substring(COOKIE_NAME.length + 1).trim();
      }
    }
  }

  // 3. Check ?token= query parameter (for native <img> / <video> tag loading on cross-origin Capacitor WebView)
  try {
    const url = new URL(request.url);
    const queryToken = url.searchParams.get('token');
    if (queryToken) {
      return queryToken.trim();
    }
  } catch {}

  return null;
}

export function createCookieHeader(token: string, isProduction = true): string {
  const maxAge = SESSION_MAX_AGE_DAYS * 24 * 60 * 60;
  // Use SameSite=None and Secure for cross-origin or cross-site WebView support if needed, or Lax/Strict
  const secure = isProduction ? 'Secure;' : '';
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; ${secure} SameSite=Lax`;
}

export function createClearCookieHeader(): string {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}
