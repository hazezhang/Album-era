# Album / Bouquet

The engineering MVP is available at `/demo`: upload → `/api/generate` → vision → validated interpretation → real image generation → browser display. It uses replaceable provisional prompts and never substitutes a fallback image. See [implementation, audit, configuration and acceptance status](docs/DEMO_IMPLEMENTATION.md).

A mobile-first prototype that turns an uploaded album or song cover into a unique, florist-ready bouquet. The browser handles upload and presentation; a server-side Worker analyses the image, extracts one Primary Gesture, generates the bouquet, runs visual art-direction QA, and automatically retries once when a hard-reject condition is found.

The four art-directed studies remain as loading references and an explicitly labelled fallback when live generation is unavailable.

## Live generation

The browser coordinates three bounded Worker calls so vision, rendering and QA do not exceed one synchronous request window:

- `POST /api/analyse` accepts `image` and `mode`, and returns the runtime visual analysis.
- `POST /api/render` accepts `image`, `mode`, the analysis JSON and optional QA rejection reasons, and returns one generated bouquet.
- `POST /api/qa` accepts the reference image, generated candidate and analysis JSON, and returns the Visual QA verdict.

When QA returns a hard reject, the browser calls render and QA once more. JPEG, PNG and WebP uploads up to 8 MB are supported. API credentials never enter the browser bundle.

Runtime art direction lives in [`docs/BOUQUET_AESTHETIC_RUNTIME.md`](docs/BOUQUET_AESTHETIC_RUNTIME.md). Historical cases, material references and production notes remain in [`docs/BOUQUET_DESIGN_REFERENCE.md`](docs/BOUQUET_DESIGN_REFERENCE.md) and are not injected into normal generation requests. The executable prompt builders and QA contract live in `worker/aesthetic-runtime.ts`.

DeepSeek `deepseek-flash` handles source-image analysis and visual QA. SiliconFlow
`Kwai-Kolors/Kolors` renders the bouquet from the botanical design prompt. The
source image is sent to DeepSeek for analysis. The API downloads the result
and uses DeepSeek to check that it shows a bouquet on the main upload flow.

For local development, copy [`.env.example`](.env.example) to `.dev.vars` and fill
in `DEEPSEEK_API_KEY` and `SILICONFLOW_API_KEY`, then run `npm run dev`. For
production, the GitHub Pages frontend calls the Render API. Its build command is
`npm ci --include=dev && npm run build:api`, and its start command is
`npm run start:api`. Set `DEEPSEEK_API_KEY` and `SILICONFLOW_API_KEY` in the
server runtime environment. Keep the keys out of `NEXT_PUBLIC_*` variables.

The Pages workflow sets `NEXT_PUBLIC_GENERATION_API_URL` to the public generation
endpoint and uses `NEXT_PUBLIC_GENERATION_HEALTH_URL` to wait for Render to start
after an idle period. The API accepts the GitHub Pages and local development
origins through CORS.

## Development

A clean full-stack starter running on [vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`
- Linux with `flock`, `curl`, and GNU `timeout`

## Sites Lifecycle

The Sites lifecycle CLI runs the locked dependency install before returning this checkout. Edit the source under `app/`, then checkpoint when a coherent milestone is ready to inspect or share. The remote Sites builder runs `npm run build` against the pushed commit. Do not repeat install or build as a normal pre-checkpoint step.

This starter does not use `wrangler.jsonc`.

`install:ci` is intentionally a single, non-retrying `npm ci`. It refuses a concurrent install for the same project, consumes a matching image-seeded npm cache with `--prefer-offline` while retaining registry fallback for a missing cache object, otherwise downloads and verifies the complete vinext tarball recorded in `package-lock.json`, limits npm to one socket, and terminates a stalled install. `build` applies a short timeout. These helpers target Linux and use GNU `timeout`; they are not native macOS scripts.

Scripts that need writable project-scoped home, npm, XDG, and temporary paths use `scripts/sites-env.sh`. The `dev` and `start` scripts honor the caller's runtime environment and keep Wrangler logs inside the checkout. The generated `.sites-runtime/` directory is disposable and ignored by Git.

## Included Shape

- edit site code under `app/`
- `app/chatgpt-auth.ts` provides optional dispatch-owned ChatGPT sign-in helpers
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/index.ts` reads the D1 binding from the Cloudflare Worker environment
- `db/schema.ts` starts intentionally empty
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

OpenAI workspace sites can read the current user's email from `oai-authenticated-user-email`.

SIWC-authenticated workspace sites may also receive `oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty `name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by `oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send anonymous visitors through Sign in with ChatGPT.
- In a Server Component, start sign-in with `<a href={chatGPTSignInPath(returnTo)} target="_top">`. The auth helper module is server-only; do not import it into a Client Component.
- Do not use `fetch`, XHR, a client-side router, or a framework link that can prefetch the sign-in route. SIWC must start as a top-level navigation.
- Never request the AuthAPI authorization endpoint directly. The dispatch-owned `/signin-with-chatgpt` route must start the SIWC flow.
- Use `chatGPTSignOutPath(returnTo)` for browser sign-out links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the OAuth cookies, and identity header injection. Do not implement app routes for those reserved paths. Routes that do not import and call the helper remain anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the Sites hosting platform's access policy controls for workspace-wide restrictions, or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write actions tied to the current ChatGPT user. Leave public content anonymous.

## Diagnostic Commands

- `npm run install:ci`: perform the one bounded lockfile install
- `npm run dev`: start the Vite/Vinext development server
- `npm run build`: build the deployable Sites artifact
- `npm run start`: start the built Vinext application
- `npm test`: build and verify the rendered development-preview metadata
- `npm run db:generate`: generate Drizzle migrations after schema changes

Use build commands for targeted diagnosis after a remote failure, not as part of the normal checkpoint path.

The timeout defaults can be overridden for a controlled canary with `SITES_INSTALL_TIMEOUT`, `SITES_INSTALL_KILL_AFTER`, `SITES_BUILD_TIMEOUT`, and `SITES_BUILD_KILL_AFTER`. A timeout fails the command; the helpers never retry an unchanged install or build.

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)

## Existing OpenAI-compatible deployments

Deployments with neither of the new secret bindings can continue to use the
OpenAI-compatible gateway. For the Zendure gateway, set:

- `OPENAI_BASE_URL`: `https://llmgateway.zendure.tech/litellm/v1`
- `OPENAI_API_KEY`: a gateway-issued key, stored as a runtime secret
- `OPENAI_VISION_MODEL`: the gateway's vision-capable model alias
- `OPENAI_IMAGE_MODEL`: the gateway's image-editing model alias (default `gpt-image-2`)

The base URL already includes `/v1`; do not append `/responses` or `/images/edits`.
The gateway must support Responses image inputs and multipart Images edits with
`b64_json` output. An unauthenticated 401 confirms reachability only, not model
permissions or endpoint compatibility. Never expose the key in `NEXT_PUBLIC_*`
variables.
