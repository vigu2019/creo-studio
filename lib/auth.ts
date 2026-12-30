import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

export const SESSION_COOKIE_NAME = "creo_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

function getAuthConfiguration() {
  const loginId = process.env.CREO_LOGIN_ID;
  const loginPassword = process.env.CREO_LOGIN_PASSWORD;
  const sessionSecret = process.env.SESSION_SECRET;

  if (
    !loginId ||
    !loginPassword ||
    !sessionSecret ||
    Buffer.byteLength(sessionSecret) < 32
  ) {
    return null;
  }

  return { loginId, loginPassword, sessionSecret };
}

function constantTimeEqual(left: string, right: string) {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();

  return timingSafeEqual(leftHash, rightHash);
}

export function isAuthConfigured() {
  return getAuthConfiguration() !== null;
}

export function verifyLoginCredentials(loginId: string, password: string) {
  const config = getAuthConfiguration();

  if (!config) {
    return false;
  }

  const loginIdMatches = constantTimeEqual(loginId, config.loginId);
  const passwordMatches = constantTimeEqual(
    password,
    config.loginPassword
  );

  return loginIdMatches && passwordMatches;
}

export function createSessionToken() {
  const config = getAuthConfiguration();

  if (!config) {
    return null;
  }

  const payload = Buffer.from(
    JSON.stringify({
      sessionId: randomUUID(),
      expiresAt: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
    })
  ).toString("base64url");
  const signature = createHmac("sha256", config.sessionSecret)
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string | undefined) {
  const config = getAuthConfiguration();

  if (!config || !token) {
    return false;
  }

  const [payload, signature, extra] = token.split(".");

  if (!payload || !signature || extra !== undefined) {
    return false;
  }

  const expectedSignature = createHmac("sha256", config.sessionSecret)
    .update(payload)
    .digest();
  const providedSignature = Buffer.from(signature, "base64url");

  if (
    providedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(providedSignature, expectedSignature)
  ) {
    return false;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );

    return (
      typeof decoded.expiresAt === "number" &&
      Number.isSafeInteger(decoded.expiresAt) &&
      decoded.expiresAt > Date.now()
    );
  } catch {
    return false;
  }
}

export function isAuthenticatedRequest(request: Request) {
  return verifySessionToken(getSessionToken(request));
}

export function getAuthSessionId(request: Request) {
  const token = getSessionToken(request);
  if (!verifySessionToken(token) || !token) return null;

  const payload = token.split(".")[0];
  if (!payload) return null;

  try {
    const decoded: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );
    if (
      typeof decoded === "object" &&
      decoded !== null &&
      "sessionId" in decoded &&
      typeof decoded.sessionId === "string"
    ) {
      return decoded.sessionId;
    }

    return createHash("sha256").update(token).digest("base64url");
  } catch {
    return null;
  }
}

function getSessionToken(request: Request) {
  const sessionCookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`));

  return sessionCookie?.slice(SESSION_COOKIE_NAME.length + 1);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
