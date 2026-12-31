# Quickstart

Run Signet locally, initialize cryptographic secrets, register your first developer workspace and application, and verify end-to-end authentication from both the frontend and backend.

## Prerequisites

- **Rust toolchain** (`cargo` and `rustc`) for `apps/auth-api` and `webhook-worker`
- **Node.js** `^22.17.0` or `>=24.0.0` and `npm` for the root workspace, `apps/web` and `packages/*`
- **PostgreSQL 16** and **Redis 7** (or **Docker** + **Docker Compose** to run the full stack with observability)

## Start the platform locally

1. Install JavaScript dependencies and build the shared TypeScript SDK packages from the repository root:

```bash
npm ci
npm run build:sdks
```

2. Generate a local `.env` file with unique random `JWT_SECRET` and `SIGNING_KEY_KEK` values (`scripts/setup-env.mjs` reads `.env.example` and refuses to overwrite an existing `.env`):

```bash
npm run setup:env
```

3. Choose either **Docker Compose** (starts PostgreSQL 16, Redis 7, `auth-api`, `web`, OpenTelemetry Collector, Tempo, Loki, Prometheus and Grafana) or **native local processes**:

```bash
# Option A: Full Docker Compose stack
npm run dev

# Option B: Native processes (requires Postgres 16 + Redis 7 running locally)
cd apps/auth-api && cargo run
# In a second terminal from the repository root:
npm run dev:web
```

`auth-api` runs `sqlx::migrate!("./migrations")` automatically on startup, applying `001` through `020`, and binds the main API on `0.0.0.0:8080` plus the Prometheus `/metrics` listener on `127.0.0.1:9090`. The Next.js app listens on `http://localhost:3000` and proxies `/api/*`, `/v1/*`, `/oauth2/*`, `/.well-known/*` and `/health` through `apps/web/src/proxy.ts` to `API_INTERNAL_URL`.

### Verify health and readiness

```bash
curl --fail-with-body http://localhost:8080/health
curl --fail-with-body http://localhost:8080/ready
curl --fail-with-body http://localhost:8080/.well-known/openid-configuration
```

`/ready` checks PostgreSQL connectivity (`SELECT 1`), Redis (`PING`) and active `ES256` signing key decryption using `SIGNING_KEY_KEK`.

## Create a developer account and application

1. Open `http://localhost:3000/control/login?mode=signup`, enter your display name, workspace name, email and password, and submit the 6-digit email verification code.
   - If no email provider (`RESEND_API_KEY`, `BREVO_API_KEY` or `SMTP_HOST`) is configured in local development, check the `auth-api` server logs (`RUST_LOG=auth_api=debug`) for the verification code or configure Resend/SMTP in `.env`.
2. In `/control`, open **Applications** and click **Create application**.
   - Enter an application name (2–120 characters) and slug (2–64 lowercase letters, digits or hyphens).
   - Optionally supply an initial development callback URL such as `http://localhost:5174/auth/callback` to automatically seed the development domain, allowed origin and redirect URI.
3. Copy the one-time credentials from the **Save your development keys** modal:
   - `development_publishable_key` (`pk_test_...`) → safe for client/frontend config
   - `initial_development_secret_key` (`sk_test_...`) → server-side secret storage only (includes `users:read`, `users:write`, `sessions:read`, `sessions:revoke` and `sync:read`)
4. Under **API Keys & Domains**, make sure your app's exact **Allowed Origins** (for example `http://localhost:3000` or `http://localhost:5174`), **Redirect URIs** (for example `http://localhost:5174/auth/callback`) and **Post-Logout Redirect URIs** are registered.

## Connect your application

### Hosted OIDC + PKCE (Next.js example)

For server-rendered apps using `@secure-auth/next`:

```ts
import { createAuthClient } from "@secure-auth/core/client";
import {
  createCallbackRouteHandler,
  createNextAuthServer,
} from "@secure-auth/next/server";

const config = {
  issuerUrl: process.env.AUTH_ISSUER_URL!,
  audience: process.env.AUTH_AUDIENCE!,
  clientId: process.env.AUTH_PUBLISHABLE_KEY!,
  publishableKey: process.env.AUTH_PUBLISHABLE_KEY!,
  redirectUri: process.env.AUTH_REDIRECT_URI!,
};

export async function startSignIn() {
  const client = createAuthClient(config);
  const { url, state, codeVerifier } = await client.buildAuthorizeUrl();
  const cookie = encodeURIComponent(JSON.stringify({ state, codeVerifier }));
  return new Response(null, {
    status: 302,
    headers: {
      location: url,
      "cache-control": "no-store",
      "set-cookie": `sa_oidc_pkce=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=300`,
    },
  });
}

export const callbackHandler = createCallbackRouteHandler({
  ...config,
  cookieSecure: process.env.NODE_ENV === "production",
});

export const authServer = createNextAuthServer({
  issuerUrl: config.issuerUrl,
  audience: config.audience,
  secretKey: process.env.AUTH_SECRET_KEY,
});
```

### Verify keys from a terminal

Confirm your environment ID, publishable key and secret key scopes before going further:

```bash
curl --fail-with-body http://localhost:8080/v1/client/config \
  -H "x-publishable-key: $AUTH_PUBLISHABLE_KEY"

curl --fail-with-body http://localhost:8080/v1/backend/ping \
  -H "Authorization: Bearer $AUTH_SECRET_KEY"
```

The `/v1/backend/ping` response returns `application_id`, `environment_id` (`audience` for JWT verification), `environment_kind` and `scopes`.

## Move to Production

1. In `/control`, switch the environment selector from **Development** to **Production**.
2. Copy the `production_publishable_key` (`pk_live_...`) from **Overview** or **API Keys & Domains**.
3. Create a Production secret key (`sk_live_...`) under **API Keys & Domains**. Verify that its **Scopes** include every permission your server calls (for example `users:read` and `sessions:read` if your server validates sessions via `/v1/backend/sessions/:id`).
4. Register your Production domain, HTTPS **Allowed Origins**, exact HTTPS **Redirect URIs** and **Post-Logout Redirect URIs**.
5. Re-configure Google or GitHub OAuth credentials for the Production environment if using social login (settings are isolated per environment).
6. Run the full workspace validation suite before deploying:

```bash
npm run check
npm run lint
npm run test
```
