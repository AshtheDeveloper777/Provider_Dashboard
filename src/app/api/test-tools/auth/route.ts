import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  getSessionCookieOptions,
  isTestToolsAuthenticated,
  TEST_TOOLS_COOKIE_NAME,
  verifyTestToolsPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const authenticated = await isTestToolsAuthenticated();
  return NextResponse.json({ authenticated });
}

export async function POST(req: NextRequest) {
  let body: { password?: unknown };
  try {
    body = (await req.json()) as { password?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  if (typeof body.password !== "string" || body.password.length === 0) {
    return NextResponse.json(
      { error: "Password is required." },
      { status: 400 }
    );
  }

  let valid = false;
  try {
    valid = verifyTestToolsPassword(body.password);
  } catch (err) {
    console.error("Test tools auth configuration error:", err);
    return NextResponse.json(
      { error: "Server authentication is not configured." },
      { status: 500 }
    );
  }

  if (!valid) {
    return NextResponse.json(
      { error: "Incorrect password." },
      { status: 401 }
    );
  }

  const token = createSessionToken();
  const res = NextResponse.json({ ok: true, authenticated: true });
  res.cookies.set(getSessionCookieOptions().name, token, getSessionCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.cookies.set(TEST_TOOLS_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
