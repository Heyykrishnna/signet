# Signet documentation

Signet is a multi-tenant authentication and identity platform built with a Rust (`Axum` + `SQLx` + `PostgreSQL 16` + `Redis 7`) backend in `apps/auth-api` and a Next.js 16 dashboard and hosted authentication portal in `apps/web`, paired with TypeScript SDK workspaces under `packages/`.

## Architecture at a glance

Every request enters one of three distinct planes exposed by `apps/auth-api/src/routes/mod.rs`. Keeping these boundaries separate ensures that browser-safe credentials never gain privileged backend rights and developer accounts stay isolated from application end-users.

| Plane                   | Route prefixes                                              | Credential or cookie                                                             | Primary consumers                                                                                            |
| ----------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Developer Control Plane | `/v1/control/*`                                             | `dev_session_token` cookie + `x-csrf-token`                                      | Developers in `/control` managing workspaces, apps, keys, domains, roles, webhooks, analytics and audit logs |
| Hosted OIDC & SSO Plane | `/.well-known/*`, `/oauth2/*`, `/portal/*`                  | PKCE `code_verifier`, `__Host-idp_sso_session` / `idp_sso_session` cookie        | Relying-party apps (Next.js, SvelteKit, React, SPAs) using Authorization Code + PKCE (`S256`)                |
| Client API Plane        | `/v1/client/*`                                              | `x-publishable-key` (`pk_test_*` / `pk_live_*`) + optional `Bearer` access token | Custom browser or mobile login UIs, user profiles, sessions and organizations                                |
| Backend Sync Plane      | `/v1/backend/*`                                             | `Authorization: Bearer <secret_key>` (`sk_test_*` / `sk_live_*`)                 | Trusted application servers verifying sessions, syncing directories and managing organizations               |
| Classic Account Plane   | `/auth/*`, `/users/*`, `/sessions/*` (and `/api/*` aliases) | `session_token` / `refresh_token` cookies + `x-csrf-token`, or Bearer JWT        | Built-in single-tenant web pages (`/login`, `/register`, `/dashboard`, `/settings`)                          |

## Tenancy and identity model

Signet separates **global identities** from **application memberships** so one person can sign in across multiple applications in a workspace without creating duplicate credential stores, while each application keeps its own roles, permissions, sessions, organizations and metadata.

1. **Developers & Workspaces** (`developers`, `developer_workspaces`, `developer_workspace_members`): Developers sign up at `/control/login?mode=signup`, verify their email via 6-digit OTP, and administer workspaces with `owner`, `admin`, `developer` or `viewer` roles.
2. **Applications & Environments** (`applications`, `application_environments`): Every application gets two completely isolated environments—`development` (`pk_test_*` / `sk_test_*`) and `production` (`pk_live_*` / `sk_live_*`). Domains, OAuth providers, roles, organizations, users and sessions are scoped to a single `environment_id`.
3. **Global Users** (`users`, `user_emails`, `oauth_accounts`, `sso_sessions`): Holds the canonical user (`sub` UUID), verified primary and secondary emails, password hash, TOTP/passkey/backup-code MFA state, linked OAuth accounts and central SSO sessions.
4. **Application Memberships** (`application_users`, `app_sessions`, `refresh_tokens`): Links a global `user_id` to an `environment_id` under a distinct `app_user_id` UUID, with environment-specific `status` (`active` or `suspended`), `roles`, `public_metadata`, `private_metadata`, `external_id` and `version`.
5. **Organizations & RBAC** (`organizations`, `organization_members`, `organization_invitations`, `roles`, `permissions`): Scoped inside one `environment_id` with PostgreSQL Row-Level Security (`migrations/011_tenant_row_level_security.sql`) and explicit `environment_id` predicates across repositories.

## Credentials and token contracts

| Artifact           | Format / Type                 | Where it is used                                                                                      | Lifetime & security notes                                                                                            |
| ------------------ | ----------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Publishable key    | `pk_test_...` / `pk_live_...` | Client `x-publishable-key` header and OIDC `client_id`                                                | Public identifier; safe for browser bundles and middleware                                                           |
| Secret key         | `sk_test_...` / `sk_live_...` | Server `Authorization: Bearer` calls to `/v1/backend/*`                                               | Stored as SHA-256 hash; never expose in browser code or logs                                                         |
| Access token       | `ES256` JWT (`typ: "at+jwt"`) | Bearer calls to `/v1/client/*`, `/oauth2/userinfo` and your own APIs                                  | `aud` equals `environment_id`; default `access_token_ttl_secs` comes from environment settings                       |
| ID token           | `ES256` JWT (`typ: "JWT"`)    | Returned by `POST /oauth2/token` (`authorization_code`) and verified against `/.well-known/jwks.json` | Includes `sub`, `aud` (`environment_id`), `nonce`, `auth_time`, `amr`, `acr`, `email_verified`, `app_user_id`, `ver` |
| Refresh token      | `rt_<hex>` opaque token       | `POST /oauth2/token` (`grant_type=refresh_token`) and `POST /v1/client/auth/refresh`                  | Single-use rotation with token family replay detection                                                               |
| Authorization code | 256-bit URL-safe token        | `GET /oauth2/authorize` redirect to `POST /oauth2/token`                                              | Expires in 60 seconds; replay revokes the issued `app_session` and refresh family                                    |
| Webhook signature  | `X-Auth-Signature: v1=<hmac>` | Outbound `POST` requests from `webhook-worker`                                                        | HMAC-SHA256 over `<timestamp>.<raw_body>`                                                                            |

## Choose your integration path

- **Standard web apps (Next.js, SvelteKit, React, SPAs):** Follow [Quickstart](/docs/setup), register your domains in [Control dashboard](/docs/control), then use [Hosted login & SSO](/docs/hosted) with [SDKs & frameworks](/docs/sdks).
- **Custom login screens or native/mobile clients:** Use [Client authentication](/docs/client) (`/v1/client/*`) with `x-publishable-key` and dynamic CORS allowlists.
- **Social sign-in with Google or GitHub:** Enable per-environment providers in [Google & GitHub](/docs/social).
- **Server-side verification, directory sync & webhooks:** Use `/v1/backend/*` and `webhook-worker` as documented in [Backend & webhooks](/docs/backend).
- **Self-hosted single-tenant routes:** Use [Classic accounts](/docs/classic) if your deployment still relies on `/auth/*`, `/users/*` and `/sessions/*`.
- **Full endpoint signatures & deployment ops:** Jump to [HTTP API](/docs/api), [Configuration & ops](/docs/operations) or [Troubleshooting](/docs/troubleshooting).
