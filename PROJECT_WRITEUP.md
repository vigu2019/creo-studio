# CREO Studio — Product Engineering Summary

CREO Studio is a Next.js 16 and TypeScript application that turns a user's
creative brief into an image-generation plan, then creates or edits an image
through the FAL SDK. The browser provides a dark workspace, conversation
history, clarification and approval interactions, reference previews, and
request lifecycle feedback.

## Versioned scope

**Version 1 — Core product:** prompt-based creation, the FAL Agent planner,
conversation history, and generated-image previews.

**Version 2 — Assignment hardening:** server-side login, signed sessions,
strict operation-specific model validation, reference-image continuation,
clear API validation, and image-load-aware progress states. Version labels
organize this submission; they are not separately deployed releases.

## Workflow and model controls

The Agent receives the creative brief as user content and uses the
`creo-studio-image-planner` skill to return a plan or request clarification or
approval. Uploaded images are sent to FAL storage; their URLs are associated
with the pending request in the relevant browser conversation. A plan is sent
to the server generation route, which derives the operation from the presence
of references and validates the model before calling `runApprovedModel()`.

The four generation models are `fal-ai/flux/schnell`, `fal-ai/flux/dev`,
`google/nano-banana-2.1`, and `openai/gpt-image-2`. The two editing models are
`google/nano-banana-2.1/edit` and `openai/gpt-image-2/edit`. Editing passes
reference URLs through `image_urls`; generation cannot silently substitute
for an edit when references are present.

## Authentication and security

`/login` uses the server-configured `CREO_LOGIN_ID` and
`CREO_LOGIN_PASSWORD`; sessions are signed using `SESSION_SECRET` and stored
in an eight-hour HTTP-only, SameSite=Lax cookie that is Secure in production.
API routes verify authentication independently. `FAL_KEY` is a separate
server-only credential. All four environment-variable names are documented in
`.env.example`, with no values.

Login failures trigger a temporary per-process cooldown. This is best-effort
only: serverless instances do not share limiter state, so it is not durable
distributed abuse protection. Pending reference URLs are stored with browser
conversation data to resume edits; image bytes are not duplicated.
Each newly authenticated session starts on a fresh conversation, while
refreshing within the same session restores the current one and leaves prior
conversations available for manual reopening.

The FAL SDK version used here does not expose a documented per-run Agent tool
allowlist. The server never returns Agent artifacts as controlled results and
rejects operation/artifact output after pending user input is resolved; only
validated plans reach controlled generation. It cannot prove the Agent did not
execute an internal tool before returning. Live FAL skill activation, internal
Agent execution restrictions, production authentication, and deployment have
not been independently verified.

## Run and deployment

Install dependencies with `npm ci`, configure `FAL_KEY`, `CREO_LOGIN_ID`,
`CREO_LOGIN_PASSWORD`, and a random `SESSION_SECRET` in `.env.local`, then run
`npm.cmd run dev` and open `/login`. Vercel is the recommended host for the
server routes and Next.js 16 proxy. Production is not deployed or verified:
add secrets directly to the hosting provider's server-side settings, use a
no-cost plan only, and verify login, protected APIs, and logout at the real
production URL before claiming deployment.
