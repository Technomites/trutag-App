import type { NextRequest } from 'next/server';

// Tag tap entry point: <VERIFY_BASE_URL>/t/<KEYBATCH>?picc=<32 hex>&cmac=<16 hex>
// Verifies server-side, then sends the phone to the one-time result page.
// The tag link (picc/cmac) never reaches the browser history: we answer 303 to /r/<view_token>.

const API = process.env.API_URL || 'http://localhost:4200';

const HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

function redirect(location: string): Response {
  // A relative Location is valid (RFC 7231) and keeps us independent of proxy host headers.
  return new Response(null, { status: 303, headers: { ...HEADERS, Location: location } });
}

/** Keep inputs short and printable; the API does the real validation. */
function clip(value: string | null, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

/**
 * The forwarding chain as received, passed on unchanged so the API applies the same 'trust proxy' rule it uses for
 * every other request (the rightmost untrusted hop). Taking the first entry would let a phone pick its own IP and
 * dodge the API's per-IP rate limit.
 */
function forwardedFor(request: NextRequest): string | null {
  const fwd = request.headers.get('x-forwarded-for')?.trim();
  if (fwd) return fwd.slice(0, 512);
  return request.headers.get('x-real-ip');
}

/** Route params arrive decoded; a stray '%' must not throw (that would be a 500 instead of a Not genuine result). */
function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ keyBatch: string }> },
) {
  const { keyBatch } = await params;
  const search = request.nextUrl.searchParams;
  const userAgent = clip(request.headers.get('user-agent'), 512);

  const body = {
    key_batch: clip(safeDecode(keyBatch), 32),
    picc: clip(search.get('picc'), 64),
    cmac: clip(search.get('cmac'), 32),
    user_agent: userAgent || undefined,
  };

  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const fwd = forwardedFor(request);
  if (fwd) headers['X-Forwarded-For'] = fwd;
  if (userAgent) headers['User-Agent'] = userAgent;

  try {
    const res = await fetch(`${API}/public/api/verify`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return redirect('/tap-again?error=1');
    const data = (await res.json()) as { view_token?: unknown };
    const token = typeof data.view_token === 'string' ? data.view_token : '';
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(token)) return redirect('/tap-again?error=1');
    return redirect(`/r/${encodeURIComponent(token)}`);
  } catch {
    return redirect('/tap-again?error=1');
  }
}
