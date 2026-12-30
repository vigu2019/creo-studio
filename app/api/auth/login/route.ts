import { NextResponse } from "next/server";
import {
  createSessionToken,
  isAuthConfigured,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  verifyLoginCredentials,
} from "@/lib/auth";
import {
  clearLoginAttempts,
  getLoginCooldownSeconds,
  recordFailedLogin,
} from "@/lib/login-rate-limit";

export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "Login is not configured on the server." },
      { status: 503 }
    );
  }

  const cooldownSeconds = getLoginCooldownSeconds(request);
  if (cooldownSeconds > 0) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(cooldownSeconds) },
      }
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid login request." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Invalid login request." },
      { status: 400 }
    );
  }

  const { loginId, password } = body as {
    loginId?: unknown;
    password?: unknown;
  };

  if (
    typeof loginId !== "string" ||
    typeof password !== "string" ||
    !verifyLoginCredentials(loginId, password)
  ) {
    recordFailedLogin(request);
    return NextResponse.json(
      { error: "The login ID or password is incorrect." },
      { status: 401 }
    );
  }

  clearLoginAttempts(request);

  const sessionToken = createSessionToken();

  if (!sessionToken) {
    return NextResponse.json(
      { error: "Login is not configured on the server." },
      { status: 503 }
    );
  }

  const response = NextResponse.json({ authenticated: true });

  response.cookies.set(
    SESSION_COOKIE_NAME,
    sessionToken,
    sessionCookieOptions()
  );

  return response;
}
