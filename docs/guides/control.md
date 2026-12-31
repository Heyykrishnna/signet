# Control dashboard

Use [Control](/control) to register an application, connect a frontend and server, and manage the people who can sign in. A workspace groups applications and the developers who manage them. Each application has separate development and production environments. Select the environment before changing settings, copying credentials or investigating a user.

## Create a developer account

1. Open [developer registration](/control/login?mode=signup). Enter your display name, workspace name, email and password.
2. Enter the six-digit code sent to your email. Completing verification creates your developer account and makes you the first workspace owner. Use resend if the code expires. The API limits the configured validity to 5–30 minutes.
3. Return through [developer sign-in](/control/login). If you enabled an authenticator, enter its current code or a single-use backup code.
4. For a forgotten password, start recovery from sign-in and follow the time-limited email link. Completing recovery ends existing developer sessions and clears browser trust. Your authenticator remains enrolled.

A developer account grants dashboard access through workspace membership. To test customer sign-in, use the application's own login flow. Creating an application user does not grant dashboard access.

If mail never arrives, check the API's SMTP configuration and delivery logs before requesting more codes. Keep codes and reset links out of logs and support tickets. The implementation lives in `apps/auth-api/src/services/control_auth.rs` and `apps/auth-api/src/handlers/developer_security.rs`.

## Protect your developer account

Open the account menu and select [Account security](/control?view=security). These controls follow your developer account across workspaces. Changing the selected application does not change the account being protected.

| Task | Procedure and effect |
| --- | --- |
| Confirm a sensitive change | Complete the identity check with your password and enrolled second factor when required, or use a registered passkey. Confirmation lasts five minutes in the current session. Repeat it if the action expires. |
| Set up an authenticator | Start setup, scan the displayed QR code or enter the setup key in your authenticator, then verify a six-digit code. Save the backup codes somewhere you can reach if you lose the device. |
| Replace backup codes | Generate a replacement set after confirming your identity. Earlier codes stop working. A used code cannot be reused. |
| Remove an authenticator | Verify your identity and confirm removal. Check your remaining sign-in methods before leaving the page. |
| Register a passkey | Start registration, complete the browser prompt and verify that the passkey appears in the list. Use it for sensitive actions. Initial developer sign-in still uses a password. Remove lost passkeys from the list. |
| Change your password | Complete the confirmation step, enter the replacement password and save. Other developer sessions end. |
| Review devices | Trust a personal browser for 30 days or forget it. Trust records help identify familiar browsers. Authenticator challenges still apply. Forgetting a browser also ends its associated other sessions. |
| Investigate a login | Compare login history with your active sessions. Revoke unfamiliar sessions, forget unfamiliar browsers and change your password. Use sign-out to end your current session. |
| Configure email alerts | Set the successful-login and suspicious-login notification preferences separately. Delivery requires working email configuration. |

For passkey errors, check that you opened the console over HTTPS or localhost and that the first configured `CORS_ORIGINS` entry identifies the intended console origin. A change of host can change which passkeys the browser offers.

See `apps/web/src/lib/components/control/DeveloperAuthenticators.tsx`, `DeveloperSignInProtection.tsx`, `AccountSecurityPanel.tsx` and `docs/developer-account-security.md`.

## Organize workspaces and team access

Use the workspace switcher to select or create a workspace. Give it a name and review the generated slug. Under **Applications**, search for an app and open its card. Use **Settings** to rename the workspace and upload, replace or remove its logo. Choose a square PNG, JPEG or WebP up to 5 MB. Workspace artwork and application login branding are separate settings.

Under **Team**, select **Add member**, enter an existing developer's email and choose a role. If the address cannot be found, ask the person to complete developer registration first. Change the role next to a member or use the remove action and confirm. A teammate who only needs to inspect activity can start with Viewer.

| Workspace role | Additional operations available at this level |
| --- | --- |
| Viewer | Inspect applications, configuration, directories, deliveries, analytics and audit records. |
| Developer | Create apps, manage domains and OAuth providers, operate user accounts, organizations and roles, refresh analytics, create or update webhooks, test and replay deliveries. |
| Admin | Update workspace and application settings, manage non-owner team members, issue and revoke keys, rotate secrets and delete webhook endpoints. |
| Owner | Grant and manage ownership and delete applications. A workspace must retain an owner. |

To transfer ownership, add the new developer, grant Owner, verify their access, then demote or remove the outgoing owner. Workspace roles control dashboard operations. Use **Roles & Permissions** for the rights of users inside an application.

Source files include `apps/auth-api/src/services/control_ops.rs`, `apps/auth-api/src/services/control_plane.rs` and `apps/web/src/lib/components/control/WorkspaceTeam.tsx`.

## Register an application

1. In **Applications**, choose **Create application**. Enter a name of 2–120 characters and a slug of 2–64 lowercase ASCII letters, digits or hyphens. Start and end the slug with a letter or digit.
2. If your local app already has a callback, enter its full URL, such as `http://localhost:5174/auth/callback`. The API seeds a verified development domain, allowed origin and redirect URI. Add logout destinations separately.
3. In **Save your development keys**, copy the publishable key to your frontend configuration and the secret key to server-side secret storage. The full secret is displayed once. If you close this prompt without saving it, have an admin create a replacement and revoke the unused credential.
4. Open **Overview**. Check the active environment, issuer, JWKS URI and publishable key. Choose a snippet language and copy the example that matches your integration.
5. Switch to **Production** when ready. Both environments receive a publishable key and initial roles. Only development receives an initial secret. Create a production secret if your server needs the backend API. Register production origins and callbacks and configure each provider again.

For a bookmark, use `/control?workspace=WORKSPACE_ID&app=APP_ID&section=keys` with the two UUIDs. Omitting `section` opens Overview. The link does not encode the environment. Confirm the environment selector after following a shared link.

An admin can update application details via `PATCH /v1/control/applications/:app_id`. To delete an application, an owner opens **Delete application**, types the exact application name and confirms. This targets the whole application, including both environments. To disconnect one integration, revoke its credential instead.

See `apps/web/src/app/control/page.tsx`, `apps/web/src/lib/control/navigation.ts` and `apps/auth-api/src/services/control_plane.rs`.

## Connect domains and redirects

Open **API Keys & Domains**. Register the host and add a separate entry for each permitted origin, login redirect and logout redirect. For an app listening on port 5174, the domain registration body looks like this.

```json
{
  "domain": "localhost:5174",
  "allowed_origins": ["http://localhost:5174"],
  "redirect_uris": ["http://localhost:5174/auth/callback"],
  "post_logout_redirect_uris": ["http://localhost:5174/"]
}
```

| Field | What to enter |
| --- | --- |
| Domain | Host only. Omit scheme, path, credentials and wildcards. A custom port is allowed on localhost or 127.0.0.1 in development. |
| Allowed origins | Scheme and host, plus the development port where needed. Omit the path, query and fragment. Use HTTPS outside development loopback. |
| Redirect URIs | Exact destinations the app handles after sign-in. Match scheme, hostname, port, path and trailing slash. |
| Post-logout redirect URIs | Exact destinations the app handles after sign-out. Register the home page explicitly if that is where users should land. |

Keep redirect URLs within 2,048 characters. Avoid fragments, traversal segments, backslashes, spaces and wildcards. Use the same loopback hostname throughout. Switching between `localhost` and `127.0.0.1` changes the origin.

Registering the same host in one environment updates the URI lists, so include every entry that should remain. Use the remove action to delete a domain. Development records start verified. Production records start unverified with a verification token. The Control router exposes list, register and delete operations without a DNS verification action. Confirm the deployment's verification procedure with the operator before relying on verified status.

See `apps/auth-api/src/services/domains.rs` and `apps/auth-api/src/repositories/tenants.rs`.

## Issue and rotate API keys

In **API Keys & Domains**, choose the credential type, give it a descriptive label such as `Orders read service` and select the smallest scope set that supports the integration. Labels accept 1–120 characters. Secret keys need at least one scope.

| Type | Development | Production | Use |
| --- | --- | --- | --- |
| Publishable | `pk_test_` | `pk_live_` | Send as `x-publishable-key` to `/v1/client`. |
| Secret | `sk_test_` | `sk_live_` | Send as a Bearer credential from a server to `/v1/backend`. Keep it out of browser bundles. |

| Secret scope | Intended work |
| --- | --- |
| `users:read` | List users and look up an application user or subject. |
| `users:write` | Update metadata, suspend and restore users. |
| `sessions:read` | Inspect a session. |
| `sessions:revoke` | Revoke a session or all sessions for a user. |
| `sync:read` | Read the event feed. |
| `orgs:read` | Offered for organization reads. See the scope mismatch below. |
| `orgs:manage` | Offered for organization management. See the scope mismatch below. |
| `*` | Broad access. Prefer explicit scopes for services with a specific job. |

For a connection check, set `API_URL` to the API origin without a trailing slash and load the two matching keys into the environment of a trusted terminal. Run the second command only where the secret is available securely.

```sh
curl --fail-with-body "$API_URL/v1/client/config" \
  -H "x-publishable-key: $PUBLISHABLE_KEY"

curl --fail-with-body "$API_URL/v1/backend/ping" \
  -H "Authorization: Bearer $SECRET_KEY"
```

A successful ping checks the credential. Test the actual scoped operation separately. If it fails, compare the selected key's scopes with the requested endpoint and verify that the key is active.

For planned replacement, rotate the secret, save the new value immediately, deploy it to all consumers and verify requests during the overlap. The console requests one hour. The API accepts `grace_window_secs` from 0 to 86,400 and defaults to zero. For exposure, revoke the affected credential promptly and replace it wherever deployed. To replace a publishable key, create another, update the client and retire the old one.

See `apps/web/src/lib/components/control/KeysDomainsPanel.tsx` and `apps/auth-api/src/handlers/backend_sync.rs`.

**Organization scope mismatch.** The key form and `apps/auth-api/src/services/credentials.rs` accept `orgs:read` and `orgs:manage`. The backend in `apps/auth-api/src/handlers/organizations.rs` checks `organizations:read` and `organizations:write`. The short names alone cannot authorize these operations. Organization reads also accept `sync:read`, which grants broader sync access. Use the dashboard for writes until these scope names agree. Avoid expanding a service to wildcard access to work around a denied request.

## Configure authentication and SSO

Select **Authentication & SSO**. Save environment settings separately from each social provider. Reload the selected environment to confirm the stored values.

| Setting | What to choose |
| --- | --- |
| Enrollment | New environments default to `consent_required`. For hosted authorization, choose `auto_join` to allow eligible users to join automatically, `consent_required` to request approval, or `invite_only` to restrict new enrollment. Test with a new identity because existing memberships follow a different path. |
| Session lifetime | Enter a positive number of seconds. For example, 28,800 seconds is eight hours. |
| Access token lifetime | Enter 60–86,400 seconds. This controls the token lifetime independently of the session. |
| Email verification | Set `require_email_verification` for the selected environment. Test the verification flow and email delivery before rollout. |
| MFA | Check that affected users can satisfy the second-factor requirement before enabling `require_mfa`. A user without enrollment can be blocked at password sign-in. Developer authenticators are separate. |
| Branding | Set the application display name, logo URL and support email. Preview the hosted page in this environment. |
| Password options | The console stores `password_login_enabled`, `min_password_length`, `password_require_uppercase` and `password_require_number` in environment settings. The Rust sign-in and registration services do not read these fields as policy. Do not rely on them to disable login or enforce password rules. |

When patching the environment directly, a supplied `settings` or `branding` object replaces the corresponding stored object. Preserve the other properties you still need. Omitting either whole object keeps its current value.

### Enable Google or GitHub

1. Choose the application and environment where the button should appear. Open the corresponding provider under **Authentication & SSO**.
2. Copy the console's callback URL into your provider's OAuth application. Google uses `{issuer}/v1/client/auth/oauth/google/callback` and GitHub uses `{issuer}/v1/client/auth/oauth/github/callback`. Your own application's login redirect belongs under **API Keys & Domains**.
3. Use platform-managed credentials if the operator has configured them. Otherwise turn off that option and enter the provider client ID and secret. Store secrets only on the server.
4. Review the comma-separated scopes. The social sign-in implementation requests Google `openid email profile` or GitHub `read:user user:email`. Saving additional scope names in Control does not guarantee the provider will request them.
5. Enable the provider and save its configuration. Repeat for the other provider only if needed. Open the app's hosted sign-in in a fresh browser session and check that only the enabled providers appear. Complete the round trip and inspect **Users & Sessions**.
6. If the provider reports a redirect mismatch, compare the exact callback against the externally reachable issuer, including scheme and port. If access fails after approval, check verified email availability, enrollment policy and suspension status. Review an existing identity before attempting account linking.

See `apps/web/src/lib/components/control/AuthConfigPanel.tsx`, `apps/auth-api/src/services/client_auth.rs`, `apps/auth-api/src/services/social_oauth.rs` and `apps/auth-api/src/services/oidc_provider.rs`.

## Manage users and sessions

Open **Users & Sessions**. Search by email or ID, select a status tab, narrow by role and page through the results. Switch between grid and list to compare records. Open a record to inspect its application user ID, roles, last activity, version, metadata and sessions. Use the application user ID for Control user operations.

- To grant or remove application access rights, toggle an available role and verify the updated list. Define missing roles in **Roles & Permissions**.
- To change attributes, edit the public and private metadata as valid JSON objects. Keep public metadata suitable for client display. Keep credentials and reset tokens out of both fields.
- To help a user recover access, trigger the password reset and ask them to check their inbox. Verify mail delivery if it fails.
- To terminate one login, revoke the selected session. To sign the user out across the environment, revoke all sessions. Review the refreshed list.
- To block future access, suspend the application user. Restore the record once access is appropriate again. Check active sessions separately during incident response.

For example, a public metadata editor can contain the following object. Preserve any existing fields you still need.

```json
{
  "locale": "en",
  "onboarding_complete": true
}
```

The inspector uses `apps/web/src/lib/components/control/UsersDirectoryPanel.tsx` and `apps/auth-api/src/services/control_ops.rs`.

## Define roles and permissions

Choose **Roles & Permissions** in the target environment. Create a permission for one action, such as `billing:invoices:write`, and add a description. Create a role, choose application or organization scope, enter its slug and display name, select permissions and save. For example, `org:billing_admin` could grant invoice management within a single organization.

Role and permission slugs are trimmed and lowercased. Use 3–100 characters starting with a letter. The permitted set includes ASCII letters, digits, colons, periods, underscores and hyphens. Use unique slugs within the environment. Assign application roles from the user inspector and organization roles from the membership record.

When changing a role, check its current assignments and review the permission list before saving. Remove obsolete custom roles or permissions only after checking consumers. System roles cannot be deleted. A permission slug represents a right that the consuming application's server must check when performing the corresponding operation.

See `apps/web/src/lib/components/control/RolesPermissionsPanel.tsx` and `apps/auth-api/src/services/organizations.rs`.

## Manage organizations and invitations

Use **Organizations** for groups of application users. Use the workspace **Team** page for developers who administer the app.

1. Create an organization with its display name, slug and optional logo URL. Find it by name or slug in the list or grid. Inspect its status, version and member count.
2. Open the organization to edit its details or inspect memberships. Change a member's organization role or remove them from the organization. Assign a replacement owner before removing or demoting the last owner.
3. To invite someone, provide their email, organization role and expiry. The API defaults to seven days and limits the lifetime to 1–30 days. Copy the returned invitation token and deliver it privately. The client accepts it through `POST /v1/client/organizations/invitations/accept`. Revoke an unused invitation if it went to the wrong address.
4. For direct membership creation, the Control API also exposes `POST /organizations/:org_id/members` under the environment prefix below.
5. Use organization deletion only for the entire group. For a single departure, remove that membership.

See `apps/web/src/lib/components/control/OrganizationsPanel.tsx` and `apps/auth-api/src/handlers/organizations.rs`.

## Test webhooks and recover failed deliveries

Open **Webhooks & Sync**. Create an endpoint with the receiver URL, a description and the events your receiver handles. Use HTTPS. HTTP loopback is restricted to development. Save the signing secret in the receiving service and enable the endpoint.

- Send a test event, select the endpoint and inspect the latest 50 deliveries. Compare the event ID, timestamp, attempts, response status and latency with receiver logs.
- If a request failed, fix the receiver before replaying. Check reachability, signature verification and response status. Replay an individual delivery first. For a longer outage, select the start and end times and replay the range. The console converts local times to ISO timestamps. Confirm the replayed count and inspect the subsequent delivery result.
- Deduplicate by event ID before applying changes. A replay may reach a receiver that already applied the original event.
- To change the signing secret, an admin rotates it and deploys the new secret to the receiver during the grace period. The default is 24 hours. The API limits `grace_hours` to 1–168 hours.
- To pause delivery, disable the endpoint. An admin can delete it when the integration is retired.

See `apps/web/src/lib/components/control/WebhooksPanel.tsx` and `apps/auth-api/src/services/webhooks.rs`.

## Investigate activity

Under **Analytics**, choose 24 hours, 7 days, 30 days or 90 days. Compare authentication activity with API request volume. Review password, Google, GitHub and silent OIDC SSO activity separately. Use refresh to rebuild the environment's rollups when recent activity is missing. A developer or higher can trigger this operation.

Under **Audit Logs**, set the date range, select a developer, user or system actor type and filter by resource type. Search by event, actor ID, resource or metadata. Compare timestamps and IP details with the affected record. For a missing provider, first verify the environment, then inspect provider configuration events and retry a fresh login. For a delivery failure, match the investigation window to the endpoint's delivery history.

See `apps/web/src/lib/components/control/AnalyticsPanel.tsx`, `apps/web/src/lib/components/control/AuditLogsPanel.tsx` and `apps/auth-api/src/services/analytics.rs`.

## Call Control from the console

The Rust router mounts developer operations at `/v1/control`. The browser sends the HttpOnly `dev_session_token` cookie and echoes the readable `csrf_token` cookie in `x-csrf-token` on mutations. Use the existing request client in `apps/web/src/lib/api/client.ts` and typed methods in `apps/web/src/lib/api/control.ts`. A backend secret key cannot stand in for a developer session.

To inspect your workspaces from an authenticated browser on a same-origin deployment, use the following read-only request.

```js
const response = await fetch('/v1/control/workspaces', {
  credentials: 'include',
  headers: { Accept: 'application/json' }
})
if (!response.ok) throw new Error(`Workspace request failed (${response.status})`)
const workspaces = await response.json()
```

When the API runs on another origin, use the configured API base URL and verify that the console origin is allowed. For a session error, sign in again. For a forbidden mutation, verify the CSRF header, workspace role and recent identity confirmation if required.

The following paths are relative to `/v1/control/applications/:app_id/environments/:env_kind`. Replace `:app_id` with the application UUID and `:env_kind` with `development` or `production`.

| Dashboard | Routes under the environment |
| --- | --- |
| Overview and settings | `GET /overview`, `PATCH` the environment itself |
| Provider configuration | `GET /oauth-providers`, `PUT /oauth-providers/:provider` |
| Credentials | `GET` or `POST /credentials`, `POST /credentials/:cred_id/rotate`, `DELETE /credentials/:cred_id` |
| URL registrations | `GET` or `POST /domains`, `DELETE /domains/:domain_id` |
| User support | `/users`, `/users/:app_user_id` and its `metadata`, `roles`, `suspend`, `restore`, `password-reset` and `sessions/revoke-all` actions |
| Session revocation | `DELETE /sessions/:session_id` |
| Organization access | `/organizations`, `/organizations/:org_id/members`, `/organizations/:org_id/invitations`, `/roles`, `/permissions` |
| Delivery operations | `/webhooks`, `/webhooks/:endpoint_id` and its `rotate-secret`, `test`, `deliveries`, `deliveries/:delivery_id/replay` and `replay` actions |
| Reporting | `GET /analytics`, `POST /analytics/refresh`, `GET /audit-logs` |

Workspace membership operations live at `/v1/control/workspaces/:workspace_id/members`. The developer's own security operations live under `/v1/control/auth/security`. Check `apps/auth-api/src/routes/control.rs` for the exact HTTP method of each action and `apps/auth-api/src/handlers/control_plane.rs` for request fields.
