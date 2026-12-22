import crypto from "crypto";
import { cookies } from "next/headers";
import { getSessionSecret, getTestToolsPassword } from "./env";

export const TEST_TOOLS_COOKIE_NAME = "prowider_test_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function verifyTestToolsPassword(candidate: string): boolean {
  const expected = getTestToolsPassword();
  return crypto.timingSafeEqual(sha256(candidate), sha256(expected));
}

function signTokenPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payloadB64, "utf8").digest("hex");
}

export function createSessionToken(nowMs: number = Date.now()): string {
  const secret = getSessionSecret();
  const payload = {
    sub: "test-tools",
    iat: Math.floor(nowMs / 1000),
    exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS,
    nonce: crypto.randomBytes(8).toString("hex"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signTokenPayload(payloadB64, secret);
  return `${payloadB64}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, providedHex] = parts;
  if (!payloadB64 || !/^[0-9a-f]{64}$/i.test(providedHex)) return false;

  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    return false;
  }

  const expectedHex = signTokenPayload(payloadB64, secret);
  const providedBuf = Buffer.from(providedHex.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (providedBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      sub?: string;
      exp?: number;
    };
    if (parsed.sub !== "test-tools") return false;
    if (typeof parsed.exp !== "number") return false;
    return parsed.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function getSessionCookieOptions() {
  return {
    name: TEST_TOOLS_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function isTestToolsAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TEST_TOOLS_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}
