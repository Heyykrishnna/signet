# Hosted login & SSO

Signet acts as a centralized OpenID Connect (OIDC) Identity Provider with mandatory PKCE (`S256`), first-party single sign-on (`sso_sessions`), per-application consent, `ES256` token signing, RFC 9700 authorization code replay protection and local or global RP-Initiated logout.

## Discovery and endpoints

Standard OIDC clients can configure themselves from the discovery document (`Cache-Control: public, max-age=300`) and verify tokens against the public JWKS endpoint (`ETag` + `304 Not Modified` support).

| Endpoint | Method & path | Behavior |
| --- | --- | --- |
| Discovery | `GET /.well-known/openid-configuration` | Returns `issuer`, `authorization_endpoint`, `token_endpoint`, `userinfo_endpoint`, `jwks_uri`, `end_session_endpoint`, `revocation_endpoint` and supported algorithms (`ES256`) and PKCE (`S256`) |
| JWKS | `GET /.well-known/jwks.json` | Publishes active and retiring `ES256` P-256 public keys (`kty: "EC"`, `crv: "P-256"`, `use: "sig"`) |
| Authorization | `GET /oauth2/authorize` | Validates client, exact `redirect_uri` and `S256` PKCE challenge; evaluates SSO policy and either issues a code or redirects to `/portal/*` |
| Token | `POST /oauth2/token` | Exchanges `authorization_code` or `refresh_token` (`application/x-www-form-urlencoded` or JSON) with `Cache-Control: no-store` |
| UserInfo | `GET /oauth2/userinfo` | Validates `Bearer` access token (`openid` scope required); returns `sub`, `app_user_id` and conditional `profile` / `email` claims |
| Revocation | `POST /oauth2/revoke` | RFC 7009 token revocation; revokes the refresh token family and its owning `app_session` |
| Logout | `GET` / `POST /oauth2/logout` | Supports local (`global=false`) or global (`global=true`) logout with `id_token_hint`, `post_logout_redirect_uri` and `state` |

See `apps/auth-api/src/routes/oidc.rs`, `apps/auth-api/src/handlers/oidc_provider.rs` and `apps/auth-api/src/services/oidc_provider.rs`.

## Authorization Code + PKCE flow

Start authentication by redirecting the user's browser to `/oauth2/authorize` with a randomly generated `state`, `nonce` and `S256` `code_challenge`:

```http
GET /oauth2/authorize
  ?client_id=pk_live_...
  &redirect_uri=https://app.example.com/auth/callback
  &response_type=code
  &scope=openid%20profile%20email%20offline_access
  &state=43-char-random-state
  &nonce=random-id-token-nonce
  &code_challenge=BASE64URL_SHA256_VERIFIER
  &code_challenge_method=S256
```

### Validation guarantees on `/oauth2/authorize`

- **`client_id`**: Resolves to a single `application_environment` via either the `environment_id` UUID or an active publishable key (`pk_test_*` / `pk_live_*`).
- **`redirect_uri`**: Verified by **exact string equality** against `application_domains.redirect_uris` for that environment. Unknown `client_id` or unregistered `redirect_uri` returns a direct validation error on the IdP and **never** issues a `302` redirect (preventing open redirects).
- **PKCE (`S256`)**: `code_challenge` and `code_challenge_method=S256` are mandatory. Missing challenges or `plain` are rejected before creating a transaction.
- **Transaction TTL**: Each authorization request creates a row in `authentication_transactions` (`flow_type = 'oidc_authorize'`) with `OIDC_TX_TTL_SECS = 600` (10 minutes) and a per-transaction `portal_csrf_token`.

### Optional OIDC parameters

| Parameter | Supported values | Effect |
| --- | --- | --- |
| `scope` | `openid` (required), `profile`, `email`, `offline_access` | `offline_access` triggers issuing an `rt_*` refresh token; `profile` and `email` govern `/oauth2/userinfo` claims |
| `prompt` | `login`, `consent`, `none` | `login` forces interactive sign-in; `consent` forces consent review; `none` fails with `login_required` or `consent_required` redirect errors instead of showing `/portal/*` |
| `max_age` | Non-negative integer seconds | Forces re-authentication if the active `sso_session.authenticated_at` age exceeds `max_age` (`0` always re-authenticates) |

## Central SSO policy evaluation

Signet tracks first-party SSO state in an `HttpOnly`, `SameSite=Lax` cookie: `__Host-idp_sso_session` when `COOKIE_SECURE=true`, or `idp_sso_session` in HTTP development (`SSO_SESSION_TTL_SECS = 604800`, 7 days).

When a request arrives at `/oauth2/authorize`, `evaluate_sso_policy` evaluates the session and target environment:

1. **No active `sso_session`**, `prompt=login`, expired `max_age`, unverified email (when `require_email_verification` is enabled) or missing MFA (`require_mfa` without `"mfa"` in `sso_session.amr`) → redirects to `{PORTAL_ORIGIN}/portal/login?tx={tx_id}` (or returns `error=login_required` if `prompt=none`).
2. **Suspended global user (`users.status != 'active'`) or suspended membership (`application_users.status != 'active'`)** → revokes the transaction and redirects to `redirect_uri?error=access_denied`.
3. **Existing active `application_users` membership** → immediately issues a 60-second single-use authorization code with **no password prompt** (`IssueCode`).
4. **First visit to this environment** (no `application_users` row yet):
   - `auto_join` → atomically creates `application_users`, assigns default environment roles, emits `membership.created`, and issues the authorization code immediately (`AutoJoinAndIssueCode`).
   - `consent_required` → marks the transaction `authenticated` and redirects to `{PORTAL_ORIGIN}/portal/consent?tx={tx_id}` (or returns `error=consent_required` if `prompt=none`).
   - `invite_only` → revokes the transaction and redirects to `redirect_uri?error=access_denied`.

## Hosted portal pages (`/portal/*`)

Hosted end-user pages live under `/portal/*` in `apps/web` with strict framing and referrer protections (`X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer` in `apps/web/next.config.ts`) and submit transaction-bound `csrf_token` payloads to `/oauth2/portal/transactions/:tx_id/*`.

| Route | Purpose & behavior | Backend API calls |
| --- | --- | --- |
| `/portal/login?tx=<id>` | Stepped sign-in UI (`email` → `password` → optional 6-digit MFA `factor`), active SSO session switcher (`PortalActiveSession`) and per-environment Google/GitHub buttons (`ProviderButtons`) | `GET /oauth2/portal/transactions/:tx_id`, `POST .../login`, `POST .../oauth/:provider/start`, `POST .../oauth/factor` |
| `/portal/sign-up?tx=<id>` | Global registration + 6-digit OTP verification; detects global email collisions (`isGlobalEmailCollisionError`) and links to sign-in with email prefilled | `POST /oauth2/portal/transactions/:tx_id/sign-up`, `POST .../sign-up/verify` |
| `/portal/consent?tx=<id>` | Displays requested OIDC scopes (`describeOidcScopes`) and active user email (`AccessRequest`); approves or denies enrollment | `POST /oauth2/portal/transactions/:tx_id/consent` |
| `/portal/logout` | Shows the current SSO account, connected applications with active session counts, and active `sso_sessions` for local or global revocation | `GET /oauth2/portal/account`, `POST /oauth2/portal/sessions/:sso_id/revoke`, `POST /oauth2/logout` |

See `apps/web/src/app/portal/login/page.tsx`, `apps/web/src/app/portal/login/LoginForm.tsx`, `apps/web/src/app/portal/sign-up/page.tsx`, `apps/web/src/app/portal/consent/page.tsx` and `apps/web/src/app/portal/logout/page.tsx`.

## Code exchange and token claims

Exchange the 60-second authorization code at `POST /oauth2/token`:

```bash
curl --fail-with-body -X POST "$AUTH_ORIGIN/oauth2/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=authorization_code" \
  -d "client_id=$AUTH_PUBLISHABLE_KEY" \
  -d "code=$AUTH_CODE" \
  -d "redirect_uri=$AUTH_REDIRECT_URI" \
  -d "code_verifier=$PKCE_VERIFIER"
```

### Replay protection and session binding

- Authorization codes are 256-bit random values stored SHA-256 hashed (`AUTH_CODE_TTL_SECS = 60`).
- Exchange runs inside a transaction with `SELECT ... FOR UPDATE`.
- Presenting an already-consumed authorization code triggers **RFC 9700 replay defense**: the server immediately revokes `issued_app_session_id` and all `refresh_tokens` in that session, emits a `session.revoked` outbox event (`reason: "authorization_code_replay"`), logs `OIDC_CODE_REPLAY_DETECTED` and returns `401 INVALID_TOKEN`.

### Claims in `id_token` and `access_token`

Verify both JWTs using `ES256` against `/.well-known/jwks.json` with `issuer = ISSUER_URL` and `audience = environment_id` (not the publishable key).

| Token | Header `typ` | Key claims |
| --- | --- | --- |
| `id_token` | `JWT` | `iss`, `sub`, `aud` (`environment_id`), `nonce`, `auth_time`, `amr`, `acr`, `email`, `email_verified`, `name`, `picture`, `app_user_id`, `ver`, `iat`, `exp` |
| `access_token` | `at+jwt` | `iss`, `sub`, `aud` (`environment_id`), `azp` (`client_id`), `app_user_id`, `sid` (`app_session_id`), `org_id`, `org_slug`, `org_role`, `org_permissions`, `scope`, `roles`, `permissions`, `amr`, `acr`, `ver`, `iat`, `exp`, `jti` |

## Refresh tokens and logout

### Refresh grant

```http
POST /oauth2/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&client_id=pk_live_...&refresh_token=rt_...
```

Refresh tokens rotate on every use inside a token family (`refresh_tokens`). Reusing a rotated refresh token invalidates the family.

### Local vs. global logout

| Mode | Request | Behavior |
| --- | --- | --- |
| Token revocation | `POST /oauth2/revoke` with `token` (and optional `client_id`) | Revokes the refresh family and its `app_session`, emitting `session.revoked` (`reason: "oidc_local_revoke"`) |
| Local RP logout | `GET /oauth2/logout?id_token_hint=...&post_logout_redirect_uri=...&global=false` | Revokes the user's `app_sessions` and `refresh_tokens` in the `id_token_hint` environment only; preserves central SSO session |
| Global SSO logout | `GET /oauth2/logout?id_token_hint=...&post_logout_redirect_uri=...&global=true` | Revokes the central `sso_session`, revokes **all** `app_sessions` and `refresh_tokens` for that user across every environment, emits `session.revoked` events everywhere, and clears the SSO cookie |

When `post_logout_redirect_uri` is supplied, `id_token_hint` is required and the destination must match an exact registered URI in `post_logout_redirect_uris` / `redirect_uris` / `allowed_origins` for that environment (`is_exact_registered_post_logout_uri`).
