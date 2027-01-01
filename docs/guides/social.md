# Google & GitHub sign-in

Signet supports Google and GitHub authentication through **two** paths: the **Hosted OIDC Portal** (recommended for OIDC apps) and the **Direct Client API** (`/v1/client/auth/oauth/:provider/*`) for custom UIs, plus the **Classic** single-tenant OIDC route (`/auth/oidc/:provider`). Provider credentials and enablement are isolated per `application_environment`.

## Configure providers per environment

Each environment (`development` and `production`) stores its own row in `application_oauth_providers`. Even if platform-wide `GOOGLE_CLIENT_ID` / `GITHUB_CLIENT_ID` variables are set in the server `.env`, a provider does **not** appear on the hosted portal until it is explicitly enabled in that environment.

1. Open [Control](/control), select your application and choose **Development** or **Production**.
2. Open **Authentication & SSO** (`apps/web/src/lib/components/control/AuthConfigPanel.tsx`).
3. Choose either **Use platform-managed OAuth credentials** (uses `GOOGLE_CLIENT_*` / `GITHUB_CLIENT_*` from `AppConfig`) or disable that toggle and supply environment-specific `client_id` and `client_secret` (encrypted at rest using `SIGNING_KEY_KEK` via AES-256-GCM).
4. Copy the callback URL into your Google Cloud Console or GitHub OAuth App settings, toggle **Enable**, and click **Save**.

### Exact callback URLs to register

| Flow | Provider | Callback URL to register with Google / GitHub |
| --- | --- | --- |
| Hosted OIDC Portal & Direct Client API | Google | `{ISSUER_URL}/v1/client/auth/oauth/google/callback` |
| Hosted OIDC Portal & Direct Client API | GitHub | `{ISSUER_URL}/v1/client/auth/oauth/github/callback` |
| Classic single-tenant web app | Google | `GOOGLE_REDIRECT_URI` (default `http://localhost:3000/auth/callback`) |
| Classic single-tenant web app | GitHub | `GITHUB_REDIRECT_URI` (default `http://localhost:3000/auth/callback?provider=github`) |

For Hosted OIDC Portal flows, the callback URL is always derived from `ISSUER_URL`, completely independent of your application's final OIDC `redirect_uri` registered under **API Keys & Domains**.

## Hosted OIDC portal social flow

When `/portal/login?tx={tx_id}` loads, `GET /oauth2/portal/transactions/:tx_id` queries `application_oauth_providers` for enabled `'google'` and `'github'` entries in that transaction's `environment_id` and returns them in `social_providers`. `ProviderButtons` (`apps/web/src/app/portal/login/ProviderButtons.tsx`) renders only those enabled providers.

1. **Start (`POST /oauth2/portal/transactions/:tx_id/oauth/:provider/start`):**
   - Validates `csrf_token` against the locked `authentication_transactions` row (`lock_login`) and checks `application_oauth_providers.enabled = true`.
   - Generates a PKCE `S256` verifier/challenge pair and a 256-bit random `state` token (`nonce = hash(state)`), stores `request_metadata.social` (`provider`, `binding`, `client` hash, `subject`), sets an `HttpOnly`, `SameSite=Lax` cookie (`__Host-portal_social` when `COOKIE_SECURE=true`, else `portal_social`, 10-minute TTL) holding `{tx_id}.{verifier}`, and returns `authorization_url`.
   - `LoginForm` verifies that `authorization_url` targets `https://accounts.google.com/o/oauth2/v2/auth` or `https://github.com/login/oauth/authorize` before navigating.
2. **Provider callback (`GET /v1/client/auth/oauth/:provider/callback`):**
   - Handled by `apps/auth-api/src/handlers/oidc_provider/social.rs` (`social::callback`) when the request carries query params (`state`, `code`, `error`).
   - Validates the `__Host-portal_social` / `portal_social` cookie binding, checks `state`, replaces the single-use binding with a fresh claim token, and exchanges `code` + PKCE `code_verifier` on the server.
   - **Google verification:** Fetches Google's JWKS from `https://www.googleapis.com/oauth2/v3/certs`, verifies the Google `id_token` (`RS256`, issuer `accounts.google.com`, `aud = client_id`, `nonce = hash(state)`), then verifies `sub` matches Google's UserInfo response.
   - **GitHub verification:** Exchanges the code at `https://github.com/login/oauth/access_token`, fetches `/user` and `/user/emails`, and requires a verified primary email (or verified email) plus `email_verified = true`.
3. **Completion & MFA:**
   - **No MFA on user:** Calls `finish_login`, issues the SSO session cookie (`__Host-idp_sso_session` / `idp_sso_session`), clears the social cookie, and redirects directly to the app's `redirect_uri?code=...&state=...` (or `/portal/consent?tx={tx_id}` if consent is required).
   - **MFA enabled on user:** Updates `request_metadata.social.binding` to `factor:{verifier}` with the verified `subject`, and redirects to `{PORTAL_ORIGIN}/portal/login?tx={tx_id}&social=factor`. Submitting the 6-digit TOTP or backup code posts to `POST /oauth2/portal/transactions/:tx_id/oauth/factor` (`social::factor`).
   - **Cancellation or failure:** Redirects to `/portal/login?tx={tx_id}&social=cancelled` or `&social=failed` so the user can retry or use email/password.

### Same-site cookie requirement for hosted social sign-in

Because `__Host-portal_social` is host-only (`Path=/`, `HttpOnly`, `SameSite=Lax`, `Secure` when `COOKIE_SECURE=true`), the browser must receive that cookie on the `POST .../oauth/:provider/start` response from `ISSUER_URL` and send it back when Google/GitHub redirects to `{ISSUER_URL}/v1/client/auth/oauth/:provider/callback`. Keep `PORTAL_ORIGIN` and `ISSUER_URL` aligned (`localhost` for both in dev, HTTPS and `COOKIE_SECURE=true` in production) and include `PORTAL_ORIGIN` in `CORS_ORIGINS`.

## Account linking and collision rules

Signet protects against silent account takeover via unverified or conflicting emails (`apps/auth-api/src/services/oidc_provider/social.rs`):

- **Existing OAuth link (`oauth_accounts` match):** Signs in as the linked global `user_id` if the account is active, enforcing MFA if enabled.
- **No OAuth link, brand-new email:** Checks `env.enrollment_policy != 'invite_only'` and `!env.require_mfa`, requires `identity.email_verified == true`, creates the global `users` + `user_emails` + `oauth_accounts` rows atomically (`create_social_user`), and continues through the environment's enrollment policy.
- **No OAuth link, email already exists in `users` or `user_emails`:** Rejects sign-in with `403 Forbidden` (*"Use your existing sign-in method or contact the application owner"*). Signet **never** auto-links a new social login onto an existing password account solely by email.

## Direct Client API social flow

Custom frontends that do not use `/oauth2/authorize` can start and complete OAuth directly under `/v1/client`:

1. Call `GET /v1/client/auth/oauth/:provider/start?redirect_uri=...` with header `x-publishable-key: pk_...`.
   - Returns `{ authorization_url, state }`.
2. Send the browser to `authorization_url`. When the provider redirects back to your frontend `redirect_uri` with `code` and `state`, submit them via:
   - `POST /v1/client/auth/oauth/:provider/callback` with `x-publishable-key` and JSON `{ "code": "...", "state": "..." }`.
   - Returns `ClientAuthResponse` (`access_token`, `refresh_token`, `expires_in`, `user`).

Connected users can inspect and manage their linked providers via `GET /v1/client/users/me/oauth-accounts` and `DELETE /v1/client/users/me/oauth-accounts/:provider` (implemented in `apps/auth-api/src/handlers/organizations.rs`).

## Classic social OIDC endpoints

For single-tenant Classic accounts (`apps/auth-api/src/handlers/oidc.rs`):
- `GET /auth/oidc/:provider` returns `{ "authorization_url": "..." }`.
- `POST /auth/oidc/:provider/callback` accepts `{ "code": "...", "state": "..." }`, sets `session_token` + `refresh_token` cookies, and returns `{ user, tokens, message }`.

See `apps/auth-api/src/services/social_oauth.rs`, `apps/auth-api/src/services/oidc_provider/social.rs` and `apps/auth-api/src/handlers/oidc_provider/social.rs`.
