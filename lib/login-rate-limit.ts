import { createHash } from "node:crypto";

const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_TRACKED_CLIENTS = 10_000;

type AttemptState = {
  failedAttempts: number;
  windowEndsAt: number;
  cooldownUntil: number;
};

const attemptsByClient = new Map<string, AttemptState>();

function clientKey(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const address =
    forwardedFor?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";

  return createHash("sha256").update(address).digest("hex");
}

function removeExpiredAttempts(now: number) {
  for (const [key, state] of attemptsByClient) {
    if (state.windowEndsAt <= now && state.cooldownUntil <= now) {
      attemptsByClient.delete(key);
    }
  }

  while (attemptsByClient.size >= MAX_TRACKED_CLIENTS) {
    const oldestKey = attemptsByClient.keys().next().value;
    if (!oldestKey) break;
    attemptsByClient.delete(oldestKey);
  }
}

export function getLoginCooldownSeconds(request: Request, now = Date.now()) {
  removeExpiredAttempts(now);

  const state = attemptsByClient.get(clientKey(request));
  if (!state || state.cooldownUntil <= now) {
    return 0;
  }

  return Math.ceil((state.cooldownUntil - now) / 1000);
}

export function recordFailedLogin(request: Request, now = Date.now()) {
  const key = clientKey(request);
  const current = attemptsByClient.get(key);
  const state =
    current && current.windowEndsAt > now
      ? current
      : {
          failedAttempts: 0,
          windowEndsAt: now + ATTEMPT_WINDOW_MS,
          cooldownUntil: 0,
        };

  state.failedAttempts += 1;
  if (state.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    state.cooldownUntil = now + COOLDOWN_MS;
    state.windowEndsAt = state.cooldownUntil;
  }

  attemptsByClient.set(key, state);
}

export function clearLoginAttempts(request: Request) {
  attemptsByClient.delete(clientKey(request));
}
