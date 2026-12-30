"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";

function LoginForm() {
  const searchParams = useSearchParams();
  const sessionExpired = searchParams.get("expired") === "1";
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginId, password }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Unable to sign in.");
        return;
      }

      window.location.replace("/");
    } catch {
      setError("Unable to sign in. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#0b0b10] px-4 py-10 text-zinc-100 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(124,58,237,0.12),transparent_52%)]"
      />
      <section className="relative w-full max-w-[440px] overflow-hidden rounded-3xl border border-white/[0.09] bg-[#111118] shadow-[0_32px_100px_rgba(0,0,0,0.38)]">
        <div className="h-px bg-gradient-to-r from-transparent via-violet-400/70 to-transparent" />
        <div className="p-6 sm:p-10">
          <div className="mb-9 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-500 text-base font-bold text-white shadow-sm shadow-violet-950/30">
              C
            </div>
            <div>
              <p className="text-sm font-semibold tracking-wide">
                CREO<span className="text-violet-400">.</span>
              </p>
              <p className="mt-1 text-xs text-zinc-500">Creative studio</p>
            </div>
          </div>

          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-300/80">
            Your ideas, in frame
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-[28px]">
            Welcome back
          </h1>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            Sign in to continue to your creative workspace.
          </p>

          {sessionExpired && (
            <p
              role="status"
              className="mt-5 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-4 py-3 text-sm text-amber-200"
            >
              Your session expired. Sign in again to continue.
            </p>
          )}

          <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
            <div>
              <label
                className="mb-2 block text-xs font-medium text-zinc-300"
                htmlFor="login-id"
              >
                Login ID
              </label>
              <input
                autoComplete="username"
                className="w-full rounded-xl border border-white/[0.1] bg-black/20 px-4 py-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet-400/50 focus:ring-2 focus:ring-violet-400/10"
                id="login-id"
                name="loginId"
                onChange={(event) => setLoginId(event.target.value)}
                required
                value={loginId}
              />
            </div>

            <div>
              <label
                className="mb-2 block text-xs font-medium text-zinc-300"
                htmlFor="password"
              >
                Password
              </label>
              <input
                autoComplete="current-password"
                className="w-full rounded-xl border border-white/[0.1] bg-black/20 px-4 py-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet-400/50 focus:ring-2 focus:ring-violet-400/10"
                id="password"
                name="password"
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </div>

            {error && (
              <p
                aria-live="polite"
                className="rounded-xl border border-red-400/20 bg-red-400/[0.06] px-4 py-3 text-sm text-red-200"
                role="alert"
              >
                {error}
              </p>
            )}

            <button
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isSubmitting}
              type="submit"
            >
              {isSubmitting ? "Signing in…" : "Sign in"}
              {!isSubmitting && <span aria-hidden="true">↗</span>}
            </button>
          </form>

          <p className="mt-7 text-center text-[11px] leading-5 text-zinc-600">
            Your credentials are checked securely by the CREO Studio server.
          </p>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-[#0b0b10] px-4 py-10 text-sm text-zinc-500">
          Loading sign-in…
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
