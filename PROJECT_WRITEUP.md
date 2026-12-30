# CREO Studio Project Write-up

CREO Studio is a Next.js 16 and TypeScript application for text-to-image
generation and reference-image editing through the FAL AI SDK. The FAL
credential is used only by server-side code. The approved generation and
editing models are validated before inference.

## Login and sessions

The public entry point is `/login`. Users sign in with the server-configured
`CREO_LOGIN_ID` and `CREO_LOGIN_PASSWORD`; credentials are not embedded in the
application. The workspace and application APIs require a signed session.

The server issues an HTTP-only, SameSite=Lax cookie with an eight-hour
expiration and the Secure flag in production. Next.js 16 `proxy.ts` redirects
unauthenticated page visits and rejects unauthenticated API requests. Each
application API handler also verifies the signed session before doing work.
The workspace has a Log out action that expires the session cookie.

## Required environment variables

Configure these only in local ignored environment files or in the hosting
provider's server-side environment settings:

- `FAL_KEY` — FAL API key; independent from user login.
- `CREO_LOGIN_ID` — login ID.
- `CREO_LOGIN_PASSWORD` — strong, unique login password.
- `SESSION_SECRET` — random secret, at least 32 bytes, for signing sessions.

None should use a `NEXT_PUBLIC_` prefix. Do not commit their values or include
them in logs. Changing `SESSION_SECRET` invalidates all existing sessions.
`.env.example` lists the variable names without secret values.

On the first new prompt, the server installs and activates the versioned
`creo-studio-image-planner` skill through the FAL Agent SDK. The configured
`FAL_KEY` must have Agent skill-management access. This operation manages Agent
instructions; it does not invoke an image-generation or editing endpoint. The
server verifies any existing skill's exact name and instruction body before
activating it.

## Deployment preparation

Vercel is the recommended deployment target because it supports Next.js 16,
`proxy.ts`, server-side route handlers, and runtime environment variables.
The project has no platform-specific deployment configuration or additional
deployment dependency. Vercel Hobby is intended for eligible personal use;
check current plan requirements and limits before proceeding.

Deployment is **not complete**: no hosting-account authorization, production
environment configuration, deployment, or live-URL verification has been
performed.

### Deployment steps

1. Push the repository to a Git provider that can be connected to Vercel.
2. In your Vercel account, import the repository and retain the detected
   Next.js settings and `npm run build`.
3. Add `FAL_KEY`, `CREO_LOGIN_ID`, `CREO_LOGIN_PASSWORD`, and `SESSION_SECRET`
   to the project's server-side Production environment (and Preview only if
   desired). Ensure the FAL key has Agent skill-management access. Generate a
   fresh session secret locally. Never send these values through chat.
4. Deploy on the no-cost plan only. Do not add a paid subscription or payment
   card; stop if the provider requires either.
5. Open the production URL and verify:
   - `/login` is reachable without a session.
   - `/` redirects to `/login` when unauthenticated.
   - a protected route such as `/api/models` returns `401` without a session.
   - signing in grants access and logging out removes it.
6. Record the deployment as complete only after the actual production URL and
   these checks have been verified.

Do not validate production image generation by submitting prompts unless
consuming FAL credits is explicitly intended.

## Production security considerations

- Require HTTPS in production; the session cookie is Secure in production.
- Use a unique, high-entropy login password and a cryptographically random
  `SESSION_SECRET`.
- Keep FAL and login secrets in server-side environment settings and out of
  frontend bundles, logs, screenshots, and repository files.
- The current login is a single shared credential and stateless session,
  rather than per-user accounts. Rotating the session secret invalidates all
  sessions; a copied session token remains valid until expiration or rotation.
- Keep authentication checks in API handlers as well as `proxy.ts`, so API
  authorization does not depend solely on routing configuration.
- Agent instructions are installed as a verified FAL Agent skill. The creative
  brief is sent only in a user-role input block; it is not interpolated into
  privileged instruction text. The FAL content screen remains enabled.

## Progress indicator

The client displays request preparation and upload stages, followed by a
continuous indeterminate animation during the combined Agent and FAL request.
The current request path does not expose a genuine model percentage, so the
animation does not report a fabricated numeric estimate. Clarification and
approval responses remain in an action-needed state; a result is marked
complete only when an image artifact is received. Request errors stop the
animation and show an error state.
