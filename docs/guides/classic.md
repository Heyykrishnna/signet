# Classic accounts

Signet retains single-tenant account routes under `/auth/*`, `/users/*` and `/sessions/*` (each also aliased under `/api/auth/*`, `/api/users/*` and `/api/sessions/*`) for the built-in Next.js pages (`/login`, `/register`, `/dashboard`, `/settings`, `/auth/callback`). For new multi-tenant integrations, prefer [Hosted login & SSO](/docs/hosted) or [Client authentication](/docs/client).

## Cookies, CSRF and Next.js proxy

Unlike `/v1/client/*` (which expects `x-publishable-key` + `Bearer` tokens), Classic routes support both **HttpOnly cookies** and **`Authorization: Bearer`** tokens (`apps/auth-api/src/services/cookies.rs`):

| Cookie | Flags | Purpose |
| --- | --- | --- |
| `session_token` | `HttpOnly`, `SameSite=Lax`, `Path=/`, optional `Secure` & `Domain` | Short-lived access JWT (`JWT_ACCESS_EXPIRY_SECS`) |
| `refresh_token` | `HttpOnly`, `SameSite=Lax`, `Path=/`, optional `Secure` & `Domain` | Refresh token (`JWT_REFRESH_EXPIRY_SECS`, default 7 days) |
| `csrf_token` | Readable (`http_only: false`), `SameSite=Lax`, `Path=/` | Double-submit CSRF cookie echoed as `x-csrf-token` on mutations |

### CSRF enforcement (`csrf_protection_middleware`)

For any `POST`, `PUT`, `PATCH` or `DELETE` request on non-public routes:
- If the request sends `Authorization: Bearer ...` **without** `session_token`, `access_token` or `dev_session_token` cookies, CSRF header verification is bypassed.
- Otherwise, `x-csrf-token` must match the `csrf_token` cookie in constant time, or the server rejects the request with `403 CSRF_TOKEN_INVALID`.
- Public auth endpoints (`/register`, `/login`, `/sign-up`, `/sign-in`, `/forgot-password`, `/reset-password`, `/verify-code`, `/refresh`, `/csrf`, `/v1/backend/*`, `/v1/client/auth/*`, `/oauth2/*`, `*/oidc/*`) do not require a pre-existing `csrf_token`. Call `GET /auth/csrf` to mint a fresh cookie before browser mutations if needed.

### Built-in web routes and `apps/web/src/proxy.ts`

`apps/web/src/proxy.ts` validates `session_token` against `GET /api/auth/me` on incoming requests, transparently refreshes expired tokens via `POST /api/auth/refresh` (re-setting `session_token` and `refresh_token` cookies), forwards `/api/*`, `/v1/*`, `/oauth2/*`, `/.well-known/*` and `/health` to `API_INTERNAL_URL`, and guards `/dashboard` and `/settings` with redirects to `/login`.

## Registration, login and password recovery

| Method & path | Rate limit | Behavior |
| --- | --- | --- |
| `GET /auth/csrf` | Auth (2/s, burst 5) | Issues a fresh `csrf_token` cookie |
| `POST /auth/register` | Auth | `{ email, password, display_name }` → sends 6-digit verification OTP (`status: "pending_verification"`) |
| `POST /auth/register/verify` | Sensitive (1/s, burst 3) | `{ email, code }` → activates user, returns `{ user, tokens }` and sets auth cookies |
| `POST /auth/register/resend-otp` | Sensitive | `{ email }` → resends registration OTP |
| `GET` / `POST /auth/verify-email` | Auth | Confirms email verification token |
| `POST /auth/verify-code` | Sensitive | Confirms 6-digit verification code |
| `POST /auth/login` | Auth | `{ email, password, second_factor_code? }` → sets cookies and returns `{ user, tokens, message }` |
| `POST /auth/refresh` | Auth | Rotates refresh token and updates `session_token` + `refresh_token` cookies |
| `POST /auth/logout` | Auth | Revokes current session/token and clears auth cookies |
| `POST /auth/forgot-password` | Sensitive | Sends password recovery email |
| `POST /auth/reset-password` | Sensitive | Resets password from recovery token |
| `GET /auth/me` | Auth + `ProfileRead` | Returns authenticated `UserProfile` |
| `GET /auth/oidc/:provider` | Auth | Returns `{ authorization_url }` for Google or GitHub |
| `POST /auth/oidc/:provider/callback` | Auth | `{ code, state }` → completes classic OIDC login and sets auth cookies |

## Users, RBAC and sessions

Classic routes enforce role permissions from `apps/auth-api/src/models/permission.rs` via `require_permission`:

| Method & path | Required permission | Behavior |
| --- | --- | --- |
| `GET /users/me` | `ProfileRead` | Current user profile |
| `PUT /users/profile` | `ProfileWrite` | Update display name and avatar |
| `GET /users` | `UsersRead` | List users (admin/privileged role) |
| `DELETE /users/:id` | `UsersDelete` | Delete a user account |
| `GET /sessions` | `SessionsRead` | List active sessions for the current user |
| `DELETE /sessions/:id` | `SessionsDelete` | Revoke a specific session |

## Account security (`/users/security/*`)

Users signed in through the Classic flow manage two-factor authentication, passkeys, devices and security alerts at `/settings` (`apps/web/src/app/settings/page.tsx`) backed by `/users/security/*` (`apps/auth-api/src/routes/account_security.rs`):

| Endpoint | Rate limit | Purpose |
| --- | --- | --- |
| `GET /users/security/summary` | Standard | Overall MFA, passkey, recovery and alert summary |
| `GET` / `PUT /users/security/settings` | Standard | Read or update login/security notification preferences |
| `POST /users/security/step-up` | Sensitive | Verify password or second factor for sensitive actions |
| `POST /users/security/totp/enroll` & `/confirm` | Standard | Generate TOTP secret + QR URI and confirm with 6-digit code |
| `DELETE /users/security/totp` | Sensitive | Disable TOTP authenticator (requires step-up) |
| `POST /users/security/backup-codes/generate` | Sensitive | Generate new single-use backup codes |
| `GET /users/security/backup-codes/status` & `POST /verify` | Standard | Check remaining backup codes or verify one |
| `GET /users/security/passkeys/options`, `GET`/`POST /passkeys`, `DELETE /passkeys/:id` | Standard | Register, list and remove WebAuthn passkeys |
| `GET /users/security/devices`, `POST`/`DELETE /devices/:id/trust`, `DELETE /devices/:id` | Standard | Inspect, trust/untrust or remove known browsers |
| `GET /users/security/alerts` & `POST /alerts/:id/resolve` | Standard | Inspect and resolve account security alerts |
| `GET /users/security/threat-intel`, `/login-history`, `/recovery` | Standard | View anomaly signals, recent logins and recovery options |
| `POST /users/security/sessions/revoke-others` | Sensitive | Terminate all sessions except the current one |
