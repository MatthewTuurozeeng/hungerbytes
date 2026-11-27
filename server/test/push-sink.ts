/**
 * Stands in for the push services (FCM, Apple, Mozilla) in tests: every fetch
 * the Worker makes to the internet arrives here (miniflare's outboundService).
 * It checks the VAPID signature like a real push service, then answers:
 * 410 for endpoints containing "/gone/", 201 for good pushes, 401 for bad ones.
 * Runs in Node, inside the Vitest config.
 */
const fromB64url = (t: string) =>
  Uint8Array.from(Buffer.from(t.replace(/-/g, "+").replace(/_/g, "/"), "base64"));

export async function verifyVapid(request: Request): Promise<boolean> {
  const auth = request.headers.get("authorization") ?? "";
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(auth);
  if (!m) return false;
  const [, jwt, k] = m;
  const [h, c, sig] = jwt!.split(".");
  const key = await crypto.subtle.importKey(
    "raw",
    fromB64url(k!),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    fromB64url(sig!),
    new TextEncoder().encode(`${h}.${c}`),
  );
  const claims = JSON.parse(Buffer.from(fromB64url(c!)).toString()) as { aud: string; exp: number };
  return ok && claims.aud === new URL(request.url).origin && claims.exp > Date.now() / 1000;
}

export async function pushSink(request: Request): Promise<Response> {
  if (request.url.includes("/gone/")) return new Response(null, { status: 410 });
  if (request.method !== "POST" || request.headers.get("ttl") === null) {
    return new Response(null, { status: 400 });
  }
  return new Response(null, { status: (await verifyVapid(request)) ? 201 : 401 });
}
