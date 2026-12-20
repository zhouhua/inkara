import { createHmac, timingSafeEqual } from "node:crypto";

const PREFIX = "gs1";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

function secret(): string {
  const key = process.env.AUTH_SECRET;
  if (!key) throw new Error("AUTH_SECRET is required");
  return key;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

/** Desktop bearer token: `gs1.<userId>.<exp>.<sig>`. */
export function mintDesktopToken(
  userId: string,
  now: number = Date.now(),
): { token: string; expiresAt: number } {
  const expiresAt = now + TTL_MS;
  const payload = `${PREFIX}.${userId}.${expiresAt}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt };
}

export function verifyDesktopToken(
  token: string,
  now: number = Date.now(),
): string | null {
  const parts = token.split(".");
  if (!process.env.AUTH_SECRET || parts.length < 4) return null;
  const prefix = parts[0];
  const sig = parts[parts.length - 1];
  const expStr = parts[parts.length - 2];
  const userId = parts.slice(1, -2).join(".");
  if (prefix !== PREFIX || !userId || !sig || !expStr) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < now) return null;
  const payload = `${PREFIX}.${userId}.${expStr}`;
  const expected = sign(payload);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return userId;
}

export function readBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] ?? null;
}
