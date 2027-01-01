# Troubleshooting

Use this guide to decode structured API errors and resolve the most common setup, OIDC, social login, CORS, webhook and production deployment failures.

## Read the API error envelope

Every JSON error from `apps/auth-api/src/errors/mod.rs` follows a consistent `ApiErrorEnvelope` shape:

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Secret key lacks required scope 'sessions:read'",
    "request_id": "8c2f4b1a-...",
    "details": null
  },
  "status": 403
}
```

Include `error.code` and `error.request_id` when correlating browser failures with `auth-api` structured logs (`x-request-id` response header).

| HTTP | `error.code` | Meaning & first check |
| --- | --- | --- |
| `401` | `INVALID_CREDENTIALS` | Wrong email or password (or dummy-hash rejection for missing account) |
| `401` | `SECOND_FACTOR_REQUIRED` | User has TOTP/MFA enabled; prompt for 6-digit TOTP or backup code and retry |
| `401` | `INVALID_SECOND_FACTOR` | Wrong, expired or already-used TOTP / backup code |
| `401` | `INVALID_TOKEN` / `TOKEN_EXPIRED` | Expired/tampered JWT, consumed OIDC code replay, or mismatched `pkce` / `redirect_uri` |
| `401` | `UNAUTHORIZED` | Missing, expired or revoked Bearer token, publishable key, secret key or session cookie |
| `403` | `FORBIDDEN` | Insufficient workspace role, missing secret key scope, suspended user, unverified email or blocked origin |
| `403` | `STEP_UP_REQUIRED` | Sensitive developer security action needs recent password/MFA/passkey confirmation (5-min window) |
| `403` | `CSRF_TOKEN_INVALID` | Missing or mismatched `x-csrf-token` header vs `csrf_token` cookie on a cookie-authenticated mutation |
| `409` | `EMAIL_ALREADY_EXISTS` | Global user already owns that email; prompt sign-in instead of creating a duplicate account |
| `422` | `VALIDATION_ERROR` | Invalid slug, malformed URI/origin, unknown `client_id` or bad request payload |
| `429` | `TOO_MANY_REQUESTS` | GCRA rate limit exceeded; honor the `Retry-After` response header |
| `502` | `OIDC_ERROR` / `EMAIL_DELIVERY_FAILED` | Upstream Google/GitHub token/JWKS exchange failed, or Resend/Brevo/SMTP rejected delivery |

## Production login fails while development works

### Secret key missing `sessions:read` or other scopes

**Symptom:** OIDC login succeeds on Signet and redirects back to your app's `/auth/callback`, and `POST /oauth2/token` succeeds, but your server's subsequent verification call fails with `403 Forbidden: Secret key lacks required scope 'sessions:read'` (often surfaced by an app as a generic *"This login could not be verified"* error).

**Why it happens:** Creating an app automatically generates an initial **Development** secret key (`sk_test_...`) with `users:read`, `users:write`, `sessions:read`, `sessions:revoke` and `sync:read`, whereas **Production** requires creating an `sk_live_...` key manually. If an existing `sk_live_...` key was created without `sessions:read` (or with mismatched scopes), `GET /v1/backend/sessions/:session_id` fails.

**Fix:**
1. Open [Control](/control) → switch to **Production** → **API Keys & Domains**.
2. Inspect the **Scopes** column for your active `sk_live_...` key. Confirm it includes every scope your server calls (for example `users:read` and `sessions:read`).
3. If a scope is missing, create a new `sk_live_...` key with the required scopes checked, update `SIGNET_SECRET_KEY` on your server, verify `GET /v1/backend/ping` and `GET /v1/backend/sessions/:id`, then revoke the old key.

### Development vs. Production environment separation

Everything in Signet is scoped per `environment_id`:
- Make sure `pk_live_...` is paired with `sk_live_...` from the **same** Production environment (`GET /v1/backend/ping` returns `environment_id`, which must match the `aud` claim in your tokens).
- Make sure the signing-in user has `email_verified = true` and any required application role (such as `admin`) in the **Production** environment—roles assigned in Development do not carry over to Production.
- Check **Domains** in Production: Production domains require `https://` origins and exact HTTPS `redirect_uris`.

## Hosted OIDC and PKCE errors

| Symptom | Cause & fix |
| --- | --- |
| `Invalid or unregistered redirect_uri for this client` on `/oauth2/authorize` | The `redirect_uri` query parameter does not match an entry in `application_domains.redirect_uris` byte-for-byte (check scheme, host, port, path and trailing slash). |
| `PKCE code_verifier verification failed` on `/oauth2/token` | Your callback did not pass the exact `code_verifier` paired with the `code_challenge` sent to `/oauth2/authorize`, or `code_challenge_method` was not `S256`. |
| `Authorization code replay detected; issued session has been revoked` | The same 60-second `code` was submitted to `/oauth2/token` more than once (for example duplicate callback requests or a browser prefetch/retry). Start a fresh `/oauth2/authorize` flow. |
| `Sign-in link required` on `/portal/login` | `/portal/login` was opened directly without `?tx=<uuid>`, or the 10-minute `authentication_transactions` row expired (`OIDC_TX_TTL_SECS = 600`). Always start sign-in from the client app's `/oauth2/authorize` redirect. |
| `Invalid audience` or `Invalid issuer` during JWT verification | Verify `aud` against `environment_id` (UUID from `/v1/backend/ping` or Overview), **not** `pk_live_...` or the app slug. Match `iss` to `ISSUER_URL` without a trailing slash. |
| `access_denied` redirect right after login | User is suspended (`users.status` or `application_users.status != 'active'`), `enrollment_policy` is `invite_only` for a first-time user, or the user clicked Deny on `/portal/consent`. |

## Google & GitHub social sign-in errors

| Symptom | Cause & fix |
| --- | --- |
| Provider button missing on `/portal/login` | The provider is not enabled in `application_oauth_providers` for that specific `environment_id`. Open **Authentication & SSO** in the target environment, enable the provider and save. |
| Redirect URI mismatch on Google or GitHub | For Hosted OIDC Portal flows, Google/GitHub must be configured with `{ISSUER_URL}/v1/client/auth/oauth/google/callback` or `{ISSUER_URL}/v1/client/auth/oauth/github/callback`, **not** your app's `/auth/callback`. |
| Returned to `/portal/login?tx=...&social=failed` | Either the `__Host-portal_social` / `portal_social` cookie was not sent back (check that `ISSUER_URL` and `PORTAL_ORIGIN` share the same site/hostname and `COOKIE_SECURE=true` matches HTTPS), or provider code exchange/email verification failed. |
| `Use your existing sign-in method or contact the application owner` | An account with that email already exists without a link to that OAuth provider. Signet refuses to silently link accounts by email to prevent takeover; sign in with the original password or provider. |
| Returned to `/portal/login?tx=...&social=factor` | Social identity succeeded, and the user has MFA enabled. Enter the 6-digit TOTP or backup code to submit `POST /oauth2/portal/transactions/:tx_id/oauth/factor`. |

## CORS, cookies and CSRF issues

- **Preflight `OPTIONS` returns `403 Forbidden`:** Your frontend's `Origin` is not registered under `allowed_origins` for any active environment (or in global `CORS_ORIGINS`). Register the exact scheme + host + port in **API Keys & Domains**; dynamic CORS caches invalidate immediately on domain updates.
- **Cookies missing in production (`__Host-idp_sso_session`, `__Host-portal_social`):** `__Host-` cookies require HTTPS (`COOKIE_SECURE=true`), `Path=/` and **no `Domain` attribute**. If `ISSUER_URL` is served behind a TLS-terminating proxy, ensure `COOKIE_SECURE=true` is set and the browser hits `ISSUER_URL` over `https://`.
- **`403 CSRF_TOKEN_INVALID`:** Cookie-authenticated browser mutations (`POST`/`PUT`/`PATCH`/`DELETE` to `/v1/control/*` or `/auth/*`) require the `x-csrf-token` header to match the `csrf_token` cookie. Use `apps/web/src/lib/api/client.ts` or include `credentials: 'include'` with `x-csrf-token`.

## Readiness, email, passkeys and webhooks

- **`GET /ready` returns `503`:** Inspect the JSON `checks` object (`postgres`, `redis`, `signing_key`). If `signing_key` is `"error"`, `SIGNING_KEY_KEK` does not match the KEK that encrypted the active `signing_keys` row in PostgreSQL.
- **OTPs or password resets not arriving:** Many free hosting tiers block outbound SMTP port `587`. Configure `RESEND_API_KEY` or `BREVO_API_KEY` for HTTPS email delivery, and inspect `auth-api` logs for `EMAIL_DELIVERY_FAILED`.
- **Passkeys fail on Control:** WebAuthn origins are bound to the exact browser origin. Confirm you opened `/control` on `https://` or `http://localhost` and that `CORS_ORIGINS` lists that console origin first.
- **Webhooks stopped delivering:** After 10 consecutive failures, `webhook-worker` auto-pauses the endpoint (`status = 'paused'`). Fix your receiver (verify raw body HMAC-SHA256 before JSON parsing, return `2xx` within 10s, avoid HTTP redirects), `PATCH` the endpoint back to `active`, send a test ping and replay the missed range from **Webhooks & Sync**.
- **Unexpected `429 Too Many Requests` for all users:** Set `TRUSTED_PROXY_CIDRS` to your reverse proxy / load balancer subnet(s) so `auth-api` extracts the true client IP from `X-Forwarded-For` rather than rate-limiting the proxy IP.
