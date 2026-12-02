export const SESSION_COOKIE_NAME = "gapfinder_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionPayload {
  userId: number;
  email: string;
  name: string;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey() {
  const rawSecret =
    process.env.AUTH_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.GROQ_API_KEY?.trim();

  if (!rawSecret) {
    throw new Error(
      "AUTH_SECRET is missing. Set AUTH_SECRET in .env.local and Vercel environment variables."
    );
  }

  // Hash secret material to a fixed 32-byte HMAC key via SHA-256 so any configured length works cleanly.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(rawSecret)
  );

  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/**
 * Signs a compact Edge-compatible HMAC-SHA256 session token using Web Crypto.
 */
export async function signSessionToken(
  user: { id: number; email: string; name: string },
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    name: user.name,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };

  const payloadEncoded = toBase64Url(
    new TextEncoder().encode(JSON.stringify(payload))
  );
  const key = await importHmacKey();
  const sigBytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadEncoded)
  );
  const sigEncoded = toBase64Url(new Uint8Array(sigBytes));
  return `${payloadEncoded}.${sigEncoded}`;
}

/**
 * Verifies an HMAC-SHA256 session token in both Edge Middleware and Node API routes.
 */
export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionPayload | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadEncoded, sigEncoded] = parts;
  if (!payloadEncoded || !sigEncoded) return null;

  try {
    const key = await importHmacKey();
    const sigBytes = fromBase64Url(sigEncoded);
    const sigBuffer = new Uint8Array(sigBytes).buffer;
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      new TextEncoder().encode(payloadEncoded)
    );
    if (!valid) return null;

    const decodedJson = new TextDecoder().decode(
      fromBase64Url(payloadEncoded)
    );
    const parsed = JSON.parse(decodedJson) as SessionPayload;

    if (
      typeof parsed.userId !== "number" ||
      typeof parsed.email !== "string" ||
      typeof parsed.name !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
