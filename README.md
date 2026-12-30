# CREO Studio

CREO Studio is a Next.js 16 and TypeScript application for AI image planning,
generation, and reference-image editing with the FAL SDK. The browser never
receives the FAL API key.

## Scope by version

- **Version 1 — Core workspace:** prompt-based image creation, saved
  conversations, the FAL Agent planner, and generated-image previews.
- **Version 2 — Assignment hardening:** login and signed sessions, separate
  generation/edit allowlists, reference-image continuation, server-side
  validation, and lifecycle-based progress states.

These labels organize the submission scope; they do not represent separately
deployed releases.

## Approved models

Text-to-image:

- `fal-ai/flux/schnell`
- `fal-ai/flux/dev`
- `google/nano-banana-2.1`
- `openai/gpt-image-2`

Reference-image editing:

- `google/nano-banana-2.1/edit`
- `openai/gpt-image-2/edit`

The Agent produces a plan. The server derives the operation from the presence
of reference images, validates the selected model for that operation, and
performs application-controlled inference through `runApprovedModel()`. The
generation endpoint repeats operation/model validation before each model
invocation. Editing uses the endpoint's `image_urls` input.

## Fresh-clone setup

Requirements: Node.js 20 or newer and npm.

```powershell
git clone https://github.com/vigu2019/creo-studio.git
cd creo-studio
npm ci
Copy-Item .env.example .env.local
```

Set the following variables in your ignored `.env.local` file. Keep their
values private and do not add a `NEXT_PUBLIC_` prefix:

| Variable | Purpose |
| --- | --- |
| `FAL_KEY` | Server-side FAL credential for Agent and image requests. |
| `CREO_LOGIN_ID` | Login ID checked by the server. |
| `CREO_LOGIN_PASSWORD` | Login password checked by the server. |
| `SESSION_SECRET` | Random session-signing secret of at least 32 bytes. |

Generate a session secret locally:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Start the app:

```powershell
npm.cmd run dev
```

Open `http://localhost:3000/login` and sign in with the configured CREO login
ID and password. Use **Log out** in the workspace to end the session.

## Architecture and workflow

1. `app/api/agent/route.ts` sends the creative brief as user content to the
   real FAL Agent, activating the `creo-studio-image-planner` skill. Reference
   files are uploaded to FAL storage and their URLs accompany the Agent input.
2. The Agent may return clarification or approval requests. The browser
   associates those pending requests and reference URLs with the saved
   conversation so they can be resumed after switching conversations or
   refreshing.
3. For a valid plan, the browser submits it to `app/api/generate/route.ts`.
   Reference images force `edit`; without references, the operation is
   `generate`. The route checks the operation-specific allowlist and invokes
   `runApprovedModel()` only after validation.
4. The workspace reports planning, generation/editing, image loading,
   clarification, approval, completion, or failure without inventing model
   percentages. Completion is shown only after the output image loads.

Conversation history, pending Agent request IDs, and the minimum reference
URLs needed to continue an edit are stored in browser local storage. Image
files themselves are not duplicated there. Treat shared browser profiles as
private because reference URLs may be access-bearing URLs.

A new authenticated session opens a fresh conversation while keeping earlier
conversations available in the sidebar. Refreshing during the same session
restores its last selected conversation. The workspace also provides prompt
suggestions (which only fill the composer), prompt copying, full-size image
viewing, and image download links.

## Agent and security limitations

On the first prompt, the server checks for the named planner skill and creates
it if missing; later runs activate it by name. The FAL key must allow Agent
skill management. This repository has not verified live skill installation or
activation.

The installed FAL SDK does not expose a documented per-run tool allowlist.
Skill instructions alone cannot enforce that boundary. The application never
returns Agent artifacts as controlled image results; after pending user input
is resolved, it rejects Agent responses containing operation or artifact
output. While input is pending, it returns only the input request and no
artifacts. However, it cannot prove that the FAL Agent did not execute an
internal tool before returning that output. This remains an unresolved
SDK/runtime limitation; do not describe the Agent's internal execution as
restricted to the six models.

Login uses one environment-configured credential pair and an eight-hour,
HTTP-only, SameSite=Lax signed session cookie; `Secure` is enabled in
production. The login route limits failed attempts per observed client address
with a temporary in-process cooldown. Serverless instances do not share this
memory, so it is best-effort abuse protection, not durable or distributed
rate-limiting. Use a trusted hosting proxy for forwarded client-address
headers. Changing `SESSION_SECRET` invalidates existing sessions.

Keep FAL and login secrets in server-side environment configuration. Never
commit `.env.local`, include secrets in frontend bundles, or log credential
values. `.env.example` contains variable names only.

## Deployment

Vercel is the recommended host because the application uses Next.js route
handlers and Next.js 16 `proxy.ts`. No deployment has been completed or
verified. For a free-tier deployment:

1. Push the repository to a Git provider and import it into your own Vercel
   account.
2. Keep the detected Next.js build settings.
3. Add `FAL_KEY`, `CREO_LOGIN_ID`, `CREO_LOGIN_PASSWORD`, and `SESSION_SECRET`
   to Vercel's server-side Production environment. Add Preview values only if
   needed. Never send these values through chat.
4. Use the no-cost plan only. Stop if deployment requires a payment card or a
   paid subscription.
5. After deployment, verify `/login`, an unauthenticated redirect from `/`,
   protected API rejection without a session, successful login, and logout.
   Do not submit a production image request unless you intend to use FAL
   credits.
6. Claim deployment only after visiting and verifying the real production URL.

## Safe checks

```powershell
npm.cmd run lint
npm.cmd run build
git diff --check
```

These checks do not submit image-generation or editing requests.
