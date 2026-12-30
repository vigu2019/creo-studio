# CREO Studio

CREO Studio is a Next.js 16 image-generation and reference-image editing
application using the FAL AI SDK. The workspace and application APIs require a
server-verified login.

## Local setup

1. Install Node.js and npm.
2. Create or extend `.env.local` using `.env.example` as a reference. Preserve
   any existing `FAL_KEY` value when adding the login variables.
3. Set the environment variables described below in `.env.local`. Do not commit
   `.env.local` or share its values.
4. Start the development server:

   ```powershell
   npm.cmd run dev
   ```

5. Open `http://localhost:3000/login` and sign in with `CREO_LOGIN_ID` and
   `CREO_LOGIN_PASSWORD`.

Generate a session secret locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Use the generated value for `SESSION_SECRET`. Keep it private; rotating it
invalidates all existing sessions.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `FAL_KEY` | Server-side FAL API credential used for image requests. |
| `CREO_LOGIN_ID` | Login ID checked by the server. |
| `CREO_LOGIN_PASSWORD` | Password checked by the server. |
| `SESSION_SECRET` | Random secret of at least 32 bytes used to sign sessions. |

These are server environment variables. Do not prefix them with
`NEXT_PUBLIC_`, put their values in source control, or print them in logs.
`FAL_KEY` is separate from the login credentials.

The server uses the FAL Agent SDK's skill API to install and activate the
versioned `creo-studio-image-planner` skill on the first new prompt. The FAL
key must support Agent skill management. This setup does not submit an image
generation request. Subsequent requests reuse the verified skill.

## Authentication

`/login` is the public sign-in page. The main workspace and API routes require a
valid signed session. Sessions are held in an HTTP-only, SameSite=Lax cookie
with an eight-hour lifetime; the cookie is marked Secure in production. Use
**Log out** in the workspace to clear the browser session.

This deployment uses one environment-configured login rather than individual
accounts. Keep the password strong and unique. Since sessions are stateless,
changing `SESSION_SECRET` invalidates every session.

## Production deployment

Vercel is the recommended host: the project uses the Next.js App Router, server
route handlers, and Next.js 16 `proxy.ts`; it does not require static export or
an additional deployment dependency. Vercel's Hobby plan is the no-cost option
for eligible personal projects; review the current plan limits before
deploying. No deployment has been completed or verified yet.

1. Push the project to a Git provider supported by Vercel.
2. Sign in to Vercel using your own account, import the repository, and keep
   the detected Next.js framework and `npm run build` command.
3. Before deploying, add `FAL_KEY`, `CREO_LOGIN_ID`,
   `CREO_LOGIN_PASSWORD`, and `SESSION_SECRET` under the Vercel project's
   server-side Environment Variables. Select Production (and Preview only if
   needed). Ensure `FAL_KEY` is an Agent-capable key with Agent skill
   management enabled. Use a strong, unique login password and a separately
   generated session secret.
4. Deploy using the free plan only. If Vercel requires a paid subscription or
   payment card, stop rather than accepting it.
5. After deployment, verify the live `/login` page, an unauthenticated redirect
   from `/`, and a `401` from a protected API such as `/api/models`. Sign in
   and confirm `/api/models` works with the session. Do not use a production
   test that submits an image-generation request unless you intend to spend
   FAL credits.
6. Only describe deployment as complete after the production URL has been
   opened and these authentication checks have passed.

Never paste passwords, API keys, or account tokens into chat. Enter secrets
directly in the local environment file or hosting-provider settings. Production
authentication requires HTTPS; Vercel provides HTTPS for deployed domains.

## Validation

```powershell
npm.cmd run build
```

This build does not submit image-generation requests or consume FAL credits.
