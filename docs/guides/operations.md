# Configuration & ops

Reference for all environment variables, startup validation rules, PostgreSQL migrations, dual HTTP listeners, background workers, rate limiting, observability and production deployment.

## Environment variables

All backend configuration is loaded in `apps/auth-api/src/config/mod.rs` (`AppConfig::from_env`) and templated in `.env.example`.

### Core database, Redis and cryptography

| Variable | Default / requirement | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Required (`postgres://` or `postgresql://`) | PostgreSQL 16 connection URI; `auth-api` runs `sqlx::migrate!("./migrations")` on startup |
| `DATABASE_MAX_CONNECTIONS` | `10` | SQLx pool maximum connections |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis 7 URI used for rate limiting, token blacklists, tenant/CORS caching and OTP state |
| `JWT_SECRET` | Required (>= 32 chars, no placeholders) | HMAC secret for verification/reset tokens; placeholders like `change_me` or `dev_jwt` are rejected |
| `SIGNING_KEY_KEK` | Required (>= 32 chars, no placeholders) | AES-256-GCM key-encryption key protecting `signing_keys` and per-environment OAuth client secrets |
| `SIGNING_KEY_KEK_VERSION` | `v1` | Active key-encryption version tag |
| `ISSUER_URL` | `http://localhost:8080` | Public browser-facing API origin (trailing slash stripped); must be `https://` when `APP_ENV=production` |
| `JWT_ACCESS_EXPIRY_SECS` | `900` (code) / `300` (`.env.example`) | Classic access token lifetime in seconds |
| `JWT_REFRESH_EXPIRY_SECS` | `604800` (7 days) | Refresh token lifetime in seconds |

### Server, cookies, CORS and proxies

| Variable | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `development` | Set to `production` to enforce `COOKIE_SECURE=true` and `https://` `ISSUER_URL` at startup |
| `AUTH_API_HOST` / `HOST` | `0.0.0.0` | Main Axum HTTP bind host |
| `AUTH_API_PORT` / `PORT` | `8080` | Main Axum HTTP bind port |
| `METRICS_HOST` | `127.0.0.1` | Dedicated Prometheus `/metrics` listener host (`0.0.0.0` in Docker Compose) |
| `METRICS_PORT` | `9090` | Dedicated Prometheus `/metrics` listener port |
| `PORTAL_ORIGIN` | First `CORS_ORIGINS` entry or `http://localhost:3000` | Origin where `/portal/*` pages are hosted |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated global allowed origins (appended to dynamic per-environment `allowed_origins`) |
| `COOKIE_SECURE` | `false` | Must be `true` in production; switches SSO/social cookies to `__Host-` prefixed host-only cookies |
| `COOKIE_DOMAIN` | Empty (host-only) | Optional domain for Classic auth cookies (`session_token`, `refresh_token`, `csrf_token`) |
| `TRUSTED_PROXY_CIDRS` | Empty | Comma-separated proxy CIDRs (for example `10.0.0.0/8`); required if trusting `X-Forwarded-For` for client IP extraction |
| `RATE_LIMIT_FAIL_CLOSED_SENSITIVE` | `false` | Set `true` to return `503` on sensitive routes if Redis is unreachable instead of falling back to local GCRA |

### Next.js web app variables

| Variable | Default in `.env.example` | Purpose |
| --- | --- | --- |
| `PUBLIC_API_BASE_URL` / `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8080` | Browser-facing Signet API base URL baked into client fetches |
| `API_INTERNAL_URL` | `http://127.0.0.1:8080` | Server-to-server API base URL used by `apps/web/src/proxy.ts` |
| `PORT` / `HOST` / `HOSTNAME` | `3000` / `0.0.0.0` | Next.js standalone listener settings |
| `ORIGIN` | `http://localhost:3000` | Public web origin |

### Email, OAuth, observability and worker settings

| Variable | Default / notes | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | Empty | Preferred HTTPS email provider (recommended on platforms that block outbound SMTP) |
| `BREVO_API_KEY` | Empty | Alternative HTTPS transactional email provider |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME` | `587`, `Signet <support@signet.dev>` | Fallback SMTP relay; if all email providers are empty in development, delivery is skipped with a warning log |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Optional | Platform-managed Google OAuth credentials (and Classic redirect URI) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI` | Optional | Platform-managed GitHub OAuth credentials (and Classic redirect URI) |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OTEL_SERVICE_VERSION` | `http://localhost:4317`, `auth-api` | OpenTelemetry trace export configuration |
| `WEBHOOK_WORKER_POLL_MS` | `1000` | Outbox polling interval in milliseconds |
| `WEBHOOK_WORKER_BATCH_SIZE` | `50` (clamped 1–500) | Outbox events claimed per poll tick |
| `WEBHOOK_WORKER_METRICS_PORT` | `9091` | Worker `/health` and `/metrics` HTTP server port |
| `DATA_RETENTION_DAYS` | `90` (range 30–3650) | Cleanup window for `audit_logs`, terminal `webhook_deliveries`, `outbox_events`, expired `authentication_transactions`, `developer_sessions`, `developer_trusted_devices` and `developer_password_resets` |

## Database migrations and signing keys

- Migrations `001` through `020` in `apps/auth-api/migrations/` run automatically when `auth-api` boots (`sqlx::migrate!("./migrations").run(&db)`).
- **Row-Level Security (`011_tenant_row_level_security.sql`)** isolates multi-tenant tables alongside repository-level `environment_id` filters.
- **Signing keys:** On startup and during `/ready`, `signing_keys::ensure_active_signing_key` ensures an active `ES256` P-256 keypair exists in PostgreSQL, encrypted with `SIGNING_KEY_KEK` (AES-256-GCM). **Never rotate or change `SIGNING_KEY_KEK` in place without migrating stored `signing_keys` and encrypted `application_oauth_providers` secrets**, or `/ready` and token issuance will fail.

## Rate limiting and security middleware

`apps/auth-api/src/routes/mod.rs` applies middleware in layers from outer to inner:
1. Prometheus metric recording + request ID generation/propagation (`x-request-id`) + `TraceLayer` + telemetry correlation
2. `dynamic_cors_middleware`
3. `CatchPanicLayer`, `TimeoutLayer` (30s), `RequestBodyLimitLayer` (64 KiB)
4. `security_headers_middleware` (CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, plus HSTS when `cookie_secure` is enabled)
5. `csrf_protection_middleware`
6. Per-route GCRA rate limiters backed by a Redis Lua script (`apps/auth-api/src/middleware/rate_limit.rs`), with a bounded in-memory fallback (`LOCAL_FALLBACK_MAX_ENTRIES = 10_000`) if Redis is unavailable:
   - `auth_rate_limit_layer`: 2 req/sec, burst 5
   - `sensitive_rate_limit_layer`: 1 req/sec, burst 3
   - `api_rate_limit_layer`: 20 req/sec, burst 60

When deployed behind a load balancer or reverse proxy (Render, Cloudflare, Nginx, Envoy), configure `TRUSTED_PROXY_CIDRS` so `resolve_client_ip` walks `X-Forwarded-For` right-to-left until reaching the real client IP instead of rate-limiting all users under the proxy's IP.

## Health checks, metrics and containers

- **Main API probes:**
  - `GET /health` → `200 OK` (`{ status: "ok", version, timestamp }`)
  - `GET /ready` → `200 OK` only when PostgreSQL (`SELECT 1`), Redis (`PING`) and `ES256` signing key decryption all succeed (`503 Service Unavailable` otherwise)
- **Metrics endpoints:**
  - `auth-api` serves Prometheus text metrics on `METRICS_HOST:METRICS_PORT/metrics` (default `127.0.0.1:9090`), refreshing database infrastructure gauges per scrape.
  - `webhook-worker` (`cargo run --locked --bin webhook-worker`) serves `GET /health` and `GET /metrics` on `0.0.0.0:WEBHOOK_WORKER_METRICS_PORT` (default `9091`). Keep both metrics ports private in production.
- **Docker images:**
  - API container (`docker/Dockerfile.api`) builds `auth-api` and `webhook-worker`.
  - Web container (`apps/web/Dockerfile`) uses Next.js `output: 'standalone'`, copies `docs/guides` via `outputFileTracingIncludes` (`apps/web/next.config.ts`) and starts `node apps/web/server.js` on port `3000`.
- **Local observability stack:** `docker-compose.yml` provisions `otel-collector` (`4317`/`4318`), `tempo` (`3200`), `loki` (`3100`), `prometheus` (`9090`) and `grafana` (`3001` or configured port in `observability/`).

## Production checklist

1. Set `APP_ENV=production`, `COOKIE_SECURE=true` and an `https://` `ISSUER_URL`.
2. Generate distinct, >= 32-character random values for `JWT_SECRET` and `SIGNING_KEY_KEK` and store them securely.
3. Configure `PORTAL_ORIGIN` and `CORS_ORIGINS` with your exact `https://` web origin(s), and set `TRUSTED_PROXY_CIDRS` for your ingress proxies.
4. Configure an HTTPS transactional email API (`RESEND_API_KEY` or `BREVO_API_KEY`) or reachable SMTP credentials so developer OTPs, customer OTPs, password resets and security alerts deliver reliably.
5. Run both `auth-api` and `webhook-worker` against the same PostgreSQL and Redis instances, monitor `/ready` (API) and `/health` (`webhook-worker`), and keep ports `9090`/`9091` internal.
