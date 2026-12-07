import crypto from "crypto";
import { cookies } from "next/headers";
import { isEphemeralVercelSqlite, prisma } from "./prisma";
import { ensureDbReady } from "./bootstrap-db";

export const SESSION_COOKIE_NAME = "tgp_session";
export const CART_COOKIE_NAME = "tgp_cart";

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "the-ghost-perfumes-dev-secret-2026";
}

export function getAdminEmails(): string[] {
  const raw =
    process.env.ADMIN_EMAILS ||
    process.env.ADMIN_EMAIL ||
    "uditrmistry@gmail.com,theghostperfumes@gmail.com";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function getAdminEmail(): string {
  return getAdminEmails()[0] || "uditrmistry@gmail.com";
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return getAdminEmails().includes(normalized);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

interface TokenProfile {
  name?: string;
  phone?: string;
  address?: string;
}

interface TokenPayload {
  userId: string;
  email: string;
  name?: string;
  phone?: string;
  address?: string;
  exp: number;
}

export function signSessionToken(
  userId: string,
  email: string,
  profile?: TokenProfile
): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload: TokenPayload = {
    userId,
    email: email.toLowerCase(),
    ...(profile?.name ? { name: profile.name } : {}),
    ...(profile?.phone ? { phone: profile.phone } : {}),
    ...(profile?.address ? { address: profile.address } : {}),
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30, // 30 days
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = crypto
      .createHmac("sha256", getJwtSecret())
      .update(`${header}.${body}`)
      .digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
    if (!payload.userId || !payload.email || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function signPayloadCookie(data: unknown): string {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  const sig = crypto.createHmac("sha256", getJwtSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyPayloadCookie<T>(raw?: string | null): T | null {
  try {
    if (!raw) return null;
    const [body, sig] = raw.split(".");
    if (!body || !sig) return null;
    const expected = crypto.createHmac("sha256", getJwtSecret()).update(body).digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export async function getSessionUser() {
  try {
    await ensureDbReady();
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    const payload = verifySessionToken(token);
    if (!payload) return null;

    let user = await prisma.user.findFirst({
      where: { OR: [{ id: payload.userId }, { email: payload.email.toLowerCase() }] },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        address: true,
        createdAt: true,
      },
    });

    // Hydrate newly registered user into ephemeral Vercel /tmp/dev.db if Lambda cold-started
    if (!user && isEphemeralVercelSqlite()) {
      user = await prisma.user.upsert({
        where: { email: payload.email.toLowerCase() },
        update: {},
        create: {
          id: payload.userId,
          email: payload.email.toLowerCase(),
          name: payload.name || payload.email.split("@")[0],
          phone: payload.phone || "",
          address: payload.address || "",
          passwordHash: hashPassword(crypto.randomBytes(16).toString("hex")),
        },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          address: true,
          createdAt: true,
        },
      });
    }

    if (!user) return null;
    return {
      ...user,
      isAdmin: isAdminEmail(user.email),
    };
  } catch (err) {
    console.error("getSessionUser error:", err);
    return null;
  }
}
