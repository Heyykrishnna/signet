# Client authentication

Use `/v1/client/*` when your frontend or mobile application renders its own sign-up, sign-in, password reset, session management or organization screens instead of redirecting through `/oauth2/authorize`. Every endpoint resolves the target `application_environment` from `x-publishable-key`.

## Publishable keys and dynamic CORS

Send `x-publishable-key: pk_test_...` (development) or `pk_live_...` (production) on every `/v1/client/*` call. `PublishableKeyTenant` (`apps/auth-api/src/middleware/tenant.rs`) resolves the key via in-memory L1 cache (15s TTL), Redis L2 cache (120s TTL) and PostgreSQL, verifying that the key prefix matches the environment kind.

### Dynamic CORS rules (`dynamic_cors_middleware`)

Browser requests with an `Origin` header are checked by `apps/auth-api/src/middleware/dynamic_cors.rs`:

1. Global `CORS_ORIGINS` configured on the API server are always permitted.
2. When `x-publishable-key` is present, the middleware checks the Redis-cached `allowed_origins` list (300s TTL) for that key's `environment_id`.
3. On `OPTIONS` preflight requests (which browsers send without custom auth headers or before sending them), if `x-publishable-key` is absent, the middleware allows the preflight only if the origin is registered in at least one active `application_domains` row (`is_origin_allowed_in_any_active_environment`), returning `204 No Content` with `Access-Control-Max-Age: 600` or `403 Forbidden`.
4. Allowed responses include `Access-Control-Allow-Credentials: true` and `Access-Control-Allow-Headers: authorization, accept, content-type, origin, x-csrf-token, x-request-id, x-publishable-key`.

## Public environment config

Fetch non-secret tenant configuration at startup before rendering login or sign-up UIs:

```bash
curl --fail-with-body "$AUTH_ORIGIN/v1/client/config" \
  -H "x-publishable-key: $PUBLISHABLE_KEY"
```

Returns `application_id`, `environment_id`, `kind`, `enrollment_policy`, `require_email_verification` and `branding`.

## Sign-up, sign-in and password lifecycle

Client authentication routes (`apps/auth-api/src/routes/control.rs` → `client_v1_routes`) are separated into strict `sensitive_rate_limit_layer` (1 req/sec, burst 3) and `auth_rate_limit_layer` (2 req/sec, burst 5) groups.

| Operation | Method & path | Auth required | Request body & behavior |
| --- | --- | --- | --- |
| Start sign-up | `POST /v1/client/auth/sign-up` | `x-publishable-key` | `{ email, password, display_name }` → sends 6-digit OTP (`202 Accepted`) |
| Verify sign-up | `POST /v1/client/auth/sign-up/verify` | `x-publishable-key` | `{ email, code }` → creates/links global user + membership (`201 Created` with `ClientAuthResponse`) |
| Resend OTP | `POST /v1/client/auth/sign-up/resend-otp` | `x-publishable-key` | `{ email }` → issues fresh OTP |
| Password sign-in | `POST /v1/client/auth/sign-in` | `x-publishable-key` | `{ email, password, second_factor_code? }` → returns `ClientAuthResponse` or `401 SECOND_FACTOR_REQUIRED` |
| Refresh tokens | `POST /v1/client/auth/refresh` | `x-publishable-key` | `{ refresh_token }` → rotates refresh token inside family; returns new `access_token`, `refresh_token`, `expires_in` |
| Sign out | `POST /v1/client/auth/sign-out` | `x-publishable-key` + `Bearer` | Blacklists `jti` in Redis for remaining access TTL and revokes the current `app_session` (`204 No Content`) |
| Forgot password | `POST /v1/client/auth/password/forgot` | `x-publishable-key` | `{ email }` → sends reset token without revealing whether the account exists |
| Reset password | `POST /v1/client/auth/password/reset` | `x-publishable-key` | `{ token, new_password }` → updates password and revokes active sessions |
| Change password | `POST /v1/client/auth/password/change` | `x-publishable-key` + `Bearer` | `{ current_password, new_password }` → verifies current password before rotating |
| Social OAuth start | `GET /v1/client/auth/oauth/:provider/start` | `x-publishable-key` | Optional `?redirect_uri=...`; returns `{ authorization_url, state }` |
| Social OAuth callback | `POST /v1/client/auth/oauth/:provider/callback` | `x-publishable-key` | `{ code, state }` → exchanges provider code and returns `ClientAuthResponse` |

### Example: password sign-in with MFA handling

```ts
const headers = {
  'Content-Type': 'application/json',
  'x-publishable-key': publishableKey
}

const res = await fetch(`${authOrigin}/v1/client/auth/sign-in`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ email, password, second_factor_code: mfaCode || undefined })
})

if (!res.ok) {
  const err = await res.json()
  if (err?.error?.code === 'SECOND_FACTOR_REQUIRED') {
    // Prompt user for 6-digit TOTP or backup code and resubmit
  }
  throw new Error(err?.error?.message ?? 'Sign-in failed')
}

const auth = await res.json()
```

### Multi-tenant email collision on sign-up

Because `users` and `user_emails` are global across applications, attempting to register an email that already belongs to an existing global identity returns a collision error instead of overwriting the password. Prompt the user to sign in with their existing global password (or linked social provider) so Signet can enroll them in the new environment via `application_users`.

## Profile, emails and linked OAuth accounts

Authenticated endpoints require both `x-publishable-key` and `Authorization: Bearer <access_token>` (`AuthenticatedClientUser`), and verify the user's `app_user_id`, active `app_session`, and Redis `jti` revocation status.

| Endpoint | Permission check | Behavior |
| --- | --- | --- |
| `GET /v1/client/users/me` | `profile.read` | Returns `ClientUserView` (`sub`, `app_user_id`, `email`, `email_verified`, `display_name`, `avatar_url`, `roles`, `permissions`, `version`, etc.) |
| `PATCH /v1/client/users/me` | `profile.write` | `{ display_name, avatar_url? }` updates the global profile |
| `DELETE /v1/client/users/me` | Authenticated user | Permanently deletes the global user account and cascades sessions |
| `GET /v1/client/users/me/export` | Authenticated user | Exports user profile, emails, memberships and OAuth links |
| `GET /v1/client/users/me/emails` | Authenticated user | Lists all verified and pending `user_emails` |
| `POST /v1/client/users/me/emails` | Authenticated user | Adds a secondary email to the global identity |
| `POST /v1/client/users/me/emails/verify` | Authenticated user | `{ email }` requests a code (`202 Accepted`); `{ email, code }` confirms ownership (`200 OK`) |
| `POST /v1/client/users/me/oauth-accounts` (`GET`) | Authenticated user | `GET /v1/client/users/me/oauth-accounts` lists linked `google` / `github` providers |
| `DELETE /v1/client/users/me/oauth-accounts/:provider` | Authenticated user | Unlinks an OAuth provider (confirm another sign-in method exists first) |
| `POST /v1/client/users/me/emails/:email_id/primary` | Authenticated user | Promotes a verified email to primary |
| `DELETE /v1/client/users/me/emails/:email_id` | Authenticated user | Removes a non-primary email address |

## Sessions, organizations and invitations

Users can inspect active sessions in the current environment, switch their active organization context and manage organization memberships or invitations:

| Endpoint | Permission / rule | Behavior |
| --- | --- | --- |
| `GET /v1/client/sessions` | `sessions.read` | Lists active `app_sessions` in the current environment, marking `is_current` |
| `DELETE /v1/client/sessions/:id` | `sessions.delete` | Revokes a single session owned by the caller |
| `DELETE /v1/client/sessions` | `sessions.delete` | Revokes all sessions for the caller in the current environment |
| `POST /v1/client/sessions/active-organization` | Member of target org | `{ organization_id }` (`null` clears context); mints a replacement `access_token` carrying `org_id`, `org_slug`, `org_role` and `org_permissions` |
| `GET /v1/client/organizations` | Authenticated user | Lists organizations the user belongs to in this environment |
| `POST /v1/client/organizations` | Authenticated user | Creates an organization and assigns the caller as `org:owner` |
| `POST /v1/client/organizations/invitations/accept` | Verified matching email | `{ token }` accepts a pending invitation and creates membership |
| `GET` / `PATCH` / `DELETE /v1/client/organizations/:org_id` | Member / Admin / Owner | Reads, updates or deletes the organization |
| `GET /v1/client/organizations/:org_id/members` | Organization member | Lists members in the organization |
| `PATCH` / `DELETE /v1/client/organizations/:org_id/members/:member_id` | Admin / Owner (or self-removal) | Updates `role_slug` or removes a member |
| `GET` / `POST /v1/client/organizations/:org_id/invitations` | Admin / Owner | Lists or creates invitations (`email`, `role_slug`, `expires_in_days`) |
| `DELETE /v1/client/organizations/:org_id/invitations/:invitation_id` | Admin / Owner | Revokes an outstanding invitation |

See `apps/auth-api/src/handlers/client_auth.rs`, `apps/auth-api/src/services/client_auth.rs`, `apps/auth-api/src/handlers/organizations.rs` and `packages/core/src/client.ts`.
