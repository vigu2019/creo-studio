import { NextResponse } from "next/server";
import {
  createSessionToken,
  isAuthConfigured,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  verifyLoginCredentials,
} from "@/lib/auth";

export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "Login is not configured on the server." },
      { status: 503 }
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
    return NextResponse.json(
      { error: "The login ID or password is incorrect." },
      { status: 401 }
    );
  }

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
