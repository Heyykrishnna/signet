# Backend integration

Connect a trusted service to one application environment, keep a local user directory in sync, and receive signed webhooks. Use the Backend API for service operations, the Client API for a signed-in user's actions, and the Control API for workspace administration.

## Connect your server

1. Select the application and its development or production environment. Create a secret credential with only the scopes your service needs. Development keys start with `sk_test_` and production keys with `sk_live_`.
2. Save the plaintext once in server-side secret storage. In these examples, inject it as `SIGNET_SECRET_KEY`. Set `AUTH_ORIGIN` to the API origin without a trailing slash. These are variables for your application.
3. Call the following probe with a key that has `users:read`. Compare `application_id`, `environment_id` and `environment_kind` against your configuration before writing any data. The response includes `status` set to `ok` and the key's `scopes`.

```bash
export AUTH_ORIGIN=http://localhost:8080
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $SIGNET_SECRET_KEY" \
  "$AUTH_ORIGIN/v1/backend/ping"
```

Keep the key out of browser bundles, URLs and logs. A backend key authorizes your service across the environment. Authenticate the caller and check their access to the target record in your own service before making a privileged call.

### Choose scopes

The default set includes `users:read`, `users:write`, `sessions:read`, `sessions:revoke` and `sync:read`. A sync-only key can test `GET /users?limit=1` even though the ping probe requires a different scope. Scope checks accept an exact match or `*`.

**Organization scope mismatch.** Credential creation accepts `orgs:read` and `orgs:manage`. The organization handlers check `organizations:read` or `sync:read` for reads and `organizations:write` for writes. The two `orgs:` names alone fail those checks. Use `sync:read` for synchronization and the Control API for administrative writes. A wildcard passes every check and grants much broader access.

Source paths below are relative to `apps/auth-api/src/` unless otherwise indicated. See `routes/mod.rs`, `routes/control.rs`, `middleware/tenant.rs`, `services/credentials.rs` and `handlers/control_plane.rs`.

## Users and sessions

All paths in this table start at `/v1/backend`. A `sub` identifies the underlying user. The `app_user_id` identifies that user's membership in this environment. Use the latter for mutations and key local membership records by environment and membership ID.

| Method and path                                | Scope                       | Result                                                                                               |
| ---------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /users`                                   | `users:read` or `sync:read` | Page of memberships and joined profile data                                                          |
| `GET /users/by-sub/:sub`                       | `users:read`                | Resolve a verified subject to its membership                                                         |
| `GET /users/:app_user_id`                      | `users:read`                | One current user record                                                                              |
| `PATCH /users/:app_user_id/metadata`           | `users:write`               | Updated user and a `membership.updated` event                                                        |
| `POST /users/:app_user_id/suspend`             | `users:write`               | Suspended membership and revocation of its sessions and refresh tokens. Optional JSON field `reason` |
| `POST /users/:app_user_id/restore`             | `users:write`               | Active membership. The user must sign in again after revocation                                      |
| `GET /sessions/:session_id`                    | `sessions:read`             | Current session status                                                                               |
| `POST /sessions/:session_id/revoke`            | `sessions:revoke`           | Revoke the session and associated refresh access. Returns session status                             |
| `POST /users/:app_user_id/sessions/revoke-all` | `sessions:revoke`           | Count in `revoked_sessions`                                                                          |
| `GET /events`                                  | `sync:read`                 | Ordered page of persisted events                                                                     |

A user record contains `sub`, `app_user_id`, `email`, `email_verified`, `display_name`, nullable `avatar_url`, `status`, `roles`, `public_metadata`, `private_metadata`, nullable `external_id`, `version` and `updated_at`. Explicitly select the fields your browser may see. Keep private metadata on the server.

### Link a local record

Set `APP_USER_ID` to the membership UUID from a lookup. This example links an existing local record and replaces its public metadata. Review the existing object first if other writers use it.

```bash
curl --fail-with-body --silent --show-error \
  -X PATCH "$AUTH_ORIGIN/v1/backend/users/$APP_USER_ID/metadata" \
  -H "Authorization: Bearer $SIGNET_SECRET_KEY" \
  -H 'Content-Type: application/json' \
  --data '{"external_id":"customer-42","public_metadata":{"locale":"en"}}'
```

Omitted fields retain their value. Each supplied metadata object replaces the entire corresponding value. JSON `null` leaves metadata unchanged and `{}` clears it. An explicit `null` or blank `external_id` clears the link. There is no version precondition on this handler. Serialize competing updates in your application and read back the record after an ambiguous timeout.

### Check a sensitive session

The session response includes `session_id`, `environment_id`, `app_user_id`, `sub`, nullable `active_organization_id`, `status`, `last_used_at`, `created_at`, `expires_at` and nullable `revoked_at`. After validating the caller's token, compare those identifiers to the expected caller and tenant. Require `active` for actions that need a current session. Revocation takes precedence over expiry in the returned status. Offline token signature checks alone cannot report a later revocation.

See `handlers/backend_sync.rs` and `services/backend_sync.rs`.

## Synchronize a local database

### Import users

Request `GET /users?limit=100`. The default page size is 50 and the server clamps it to 1–100. Supply an optional RFC 3339 `updated_since` for an inclusive lower bound. Keep the filter fixed while paging. Records sort by membership update time and then membership UUID. Pass the opaque `next_cursor` back as `cursor` until `has_more` is false.

The following server-side JavaScript uses the built-in Fetch API. Pass an asynchronous database upsert function as `saveUser`. Let failures propagate so a failed run cannot advance your checkpoint.

```js
async function backendPage(resource, params) {
  const { AUTH_ORIGIN, SIGNET_SECRET_KEY } = process.env;
  if (!AUTH_ORIGIN || !SIGNET_SECRET_KEY)
    throw new Error("Missing backend configuration");
  const url = new URL("/v1/backend/" + resource, AUTH_ORIGIN);
  url.search = params.toString();
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + SIGNET_SECRET_KEY },
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Backend status " + response.status);
  const page = await response.json();
  if (!Array.isArray(page.data) || typeof page.has_more !== "boolean") {
    throw new Error("Invalid backend page");
  }
  return page;
}

async function importUsers(saveUser, since) {
  const params = new URLSearchParams({ limit: "100" });
  if (since) params.set("updated_since", since);
  for (;;) {
    const page = await backendPage("users", params);
    for (const user of page.data) await saveUser(user);
    if (!page.has_more) return;
    if (!page.next_cursor || page.next_cursor === params.get("cursor")) {
      throw new Error("Invalid user cursor");
    }
    params.set("cursor", page.next_cursor);
  }
}
```

Use overlapping time windows and idempotent upserts. The filter tracks `application_users.updated_at`. Changes to joined profile fields may occur independently. Periodically reconcile against a full scan, including removals, and complete every page before treating missing rows as candidates for removal.

### Catch up after interruption

`GET /events` accepts `after_event_id`, comma-separated `types` and `limit` with the same 50 default and 1–100 bounds. Omit the anchor for the first available page. The anchor is exclusive and must exist in this environment. Ordering is ascending by `created_at` and then `id`. Each row has `id`, `event_type`, `aggregate_type`, `aggregate_id`, `aggregate_version`, `payload` and `created_at`. The payload is the webhook envelope and the row ID equals its `event_id`.

```js
async function catchUp(after, commitEventAndCheckpoint) {
  const params = new URLSearchParams({ limit: "100" });
  if (after) params.set("after_event_id", after);
  for (;;) {
    const page = await backendPage("events", params);
    for (const row of page.data) {
      if (!row.id || row.payload?.event_id !== row.id)
        throw new Error("Invalid event");
      await commitEventAndCheckpoint(row.payload, row.id);
      after = row.id;
    }
    if (!page.has_more) return after;
    if (
      !page.next_event_id ||
      page.next_event_id !== after ||
      !page.data.length
    ) {
      throw new Error("Invalid event cursor");
    }
    params.set("after_event_id", after);
  }
}
```

Implement the callback as one transaction. Deduplicate by environment and event ID, apply the change once and persist the polling checkpoint even for an event already received by webhook. Keep separate checkpoints per filter. The last page can contain rows while `next_event_id` is null, so retain the last committed row ID. Never move the polling checkpoint forward just because a webhook arrived out of order.

Start collecting events before the initial import, then reconcile concurrent changes. If an anchor has disappeared, rebuild from current records and resume from available history. For a stale or missing aggregate version, fetch current state before overwriting a newer local value.

See `services/backend_sync.rs` and `repositories/outbox.rs`.

## Organizations and role-based access

Workspace roles govern developers. Environment roles govern users of your application. An organization groups memberships within one environment. Keep the organization UUID, environment membership UUID (`application_user_id` in member requests) and organization member UUID (`id` in a member response) separate.

### Manage organizations

Use the following relative paths under `/v1/backend` with the scope caveat above, or under `/v1/control/applications/:app_id/environments/:env_kind` with a developer session. In the Control API, reads require at least Viewer and writes require at least Developer. Use `development` or `production` for `:env_kind`.

| Path                                                | Operations                                                                                                                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/organizations`                                    | GET a page using `q`, `updated_since`, `cursor` and `limit` (default 50, range 1–200). POST with `name`, `slug` and optional `logo_url`, `metadata`, `creator_app_user_id` |
| `/organizations/:org_id`                            | GET details, PATCH selected fields or DELETE. PATCH accepts `name`, `slug`, `metadata`, `logo_url` (null clears it) and `status` (`active` or `suspended`)                 |
| `/organizations/:org_id/members`                    | GET members or POST `application_user_id` and optional `role_slug`, default `org:member`                                                                                   |
| `/organizations/:org_id/members/:member_id`         | PATCH with `role_slug` to change a member's role or DELETE to remove them                                                                                                  |
| `/organizations/:org_id/invitations`                | GET invitations or POST `email`, optional `role_slug` (default `org:member`) and `expires_in_days` (default 7, clamped to 1–30)                                            |
| `/organizations/:org_id/invitations/:invitation_id` | DELETE to revoke                                                                                                                                                           |
| `/roles` and `/permissions`                         | GET the environment's role definitions and permission catalog                                                                                                              |

Choose a name of 2–150 bytes and a slug of 2–80 characters with lowercase letters, digits and internal hyphens. Set `creator_app_user_id` to an active membership to assign the initial `org:owner`. Add another owner before removing or demoting the last active owner.

### Configure permissions

1. As a workspace developer, POST `{"slug":"invoices.read","description":"Read invoices"}` to the Control API environment's `/permissions`. Use 3–100 characters starting with a letter. Lowercase letters, digits, colons, dots, underscores and hyphens are accepted.
2. POST the role below to `/roles` in the same environment. Choose `organization` for a role assigned within an organization or `application` for an application role. A role name uses 2–120 bytes.
3. Assign the role with `PATCH /organizations/:org_id/members/:member_id` and `{"role_slug":"org:billing"}`. Refresh the user's active organization context before checking new permissions.

```json
{
  "slug": "org:billing",
  "name": "Billing reader",
  "scope": "organization",
  "permissions": ["invoices.read"]
}
```

Use `PATCH /roles/:role_id` with optional `name`, `description` and the full replacement list of `permissions`. Use `DELETE /roles/:role_id` for a custom role or `DELETE /permissions/:permission_id` to remove a permission. System roles are protected from deletion.

### Invite and switch as a signed-in user

Client paths start at `/v1/client`. Send `x-publishable-key` and the user's Bearer access token. `GET /organizations` lists the caller's memberships. `POST /organizations` makes the caller the owner. Members can read their organization and its members. Admins and owners can update the organization, manage invitations and roles, and remove other members. Members can remove themselves subject to the owner rule. Deleting the organization requires an owner. Direct member creation belongs to the server or Control API.

1. Create an invitation with the email and role. The response contains `invitation` and a sensitive `invitation_token`. Email is best effort. The current handlers contain repeated send calls, so duplicate mail is possible.
2. Have the recipient sign in with a matching verified email and POST `{"token":"…"}` to `/organizations/invitations/accept` while the invitation is pending and unexpired.
3. POST the organization UUID in `organization_id` to `/sessions/active-organization`. Send `{"organization_id":null}` to clear it. Replace the previously used access token with the returned `access_token`. The response includes `token_type`, `expires_in`, `active_organization_id`, `org_slug`, `org_role` and `org_permissions`.

Check access against the resource's actual organization. The Rust `evaluate_scoped_permission` helper accepts a matching application permission first. It considers organization permissions when an active organization exists and the target matches or is omitted. Supply the target explicitly when authorizing a tenant-owned record. Custom permission names need enforcement in your own application. Built-in administration routes check the owner and admin role slugs.

See `handlers/organizations.rs` and `services/organizations.rs`.

## Subscribe to webhooks

Under the same Control API environment base, use `/webhooks`. Register the final HTTPS receiver URL. Development permits HTTP on loopback. The worker checks literal IPs and DNS results against blocked address ranges and refuses redirects. In containers, localhost refers to the worker's own network namespace.

```json
{
  "url": "https://example.com/hooks/signet",
  "description": "Membership directory",
  "subscribed_events": [
    "membership.created",
    "membership.updated",
    "user.suspended"
  ]
}
```

Replace the example URL with your receiver. An omitted or empty subscription list and the wildcard `*` match all normally dispatched events. Use exact event names to restrict delivery.

| Path relative to the environment                             | Minimum role | Action                                                                                                      |
| ------------------------------------------------------------ | ------------ | ----------------------------------------------------------------------------------------------------------- |
| `GET /webhooks`                                              | Viewer       | List endpoints and inspect status, failure count, pause reason, last success and failure                    |
| `POST /webhooks`                                             | Developer    | Send the JSON above. Store the returned `signing_secret` securely and save `endpoint.id`                    |
| `PATCH /webhooks/:endpoint_id`                               | Developer    | Change `url`, `description`, `subscribed_events` or `status` (`active`, `paused`, `disabled`)               |
| `DELETE /webhooks/:endpoint_id`                              | Admin        | Remove the endpoint                                                                                         |
| `POST /webhooks/:endpoint_id/rotate-secret`                  | Admin        | Send `{"grace_hours":24}`. Defaults to 24 hours, clamped to 1–168                                           |
| `POST /webhooks/:endpoint_id/test`                           | Developer    | Queue a synthetic `webhook.test` for this endpoint                                                          |
| `GET /webhooks/:endpoint_id/deliveries`                      | Viewer       | Inspect attempts. `limit` defaults to 50, clamped to 1–200                                                  |
| `POST /webhooks/:endpoint_id/deliveries/:delivery_id/replay` | Developer    | Queue one delivery again                                                                                    |
| `POST /webhooks/:endpoint_id/replay`                         | Developer    | Send inclusive RFC 3339 `from` and `to` with optional `event_types` array. Returns `enqueued` with HTTP 202 |

Range replay selects up to 500 environment events by creation time. Specify `event_types` explicitly to constrain a replay to the desired topics. Split busy windows when the cap is reached and deduplicate overlaps.

### Read the envelope

The JSON body contains `spec_version` (`1.0`), `event_id`, `event_type`, optional `environment_id`, `occurred_at`, `aggregate_type`, `aggregate_id`, `aggregate_version` and event-specific `data`. A test event carries `endpoint_id` and `message` in `data`. Treat each event as a change notification. Fetch the authoritative record if you need fields outside its payload.

| Family       | Names defined in the Rust model                                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User         | `user.created`, `user.updated`, `user.deleted`, `user.suspended`, `user.email_verified`                                                                           |
| Membership   | `membership.created`, `membership.updated`, `membership.revoked`                                                                                                  |
| Session      | `session.created`, `session.revoked`                                                                                                                              |
| Role         | `role.assigned`, `role.revoked`                                                                                                                                   |
| Organization | `organization.created`, `organization.updated`, `organization.deleted`, `organization.member_added`, `organization.member_updated`, `organization.member_removed` |
| Diagnostics  | `webhook.test`                                                                                                                                                    |

The model defines `membership.revoked` but the current service code has no producer for that variant. Reconcile membership state independently.

See `models/domain_event.rs`, `handlers/control_webhooks.rs`, `services/webhooks.rs` and `repositories/webhooks.rs`.

## Verify and process deliveries

The worker POSTs JSON with `X-Auth-Event-Id`, `X-Auth-Timestamp` (Unix seconds) and `X-Auth-Signature`. Each `v1=` value is a lowercase hexadecimal HMAC-SHA256 using the full signing secret over the decimal timestamp, a period and the exact request bytes. Parsing and re-encoding JSON changes those bytes. Allow the verifier to process the comma-separated signatures during rotation.

The workspace package `@secure-auth/core/webhooks` accepts a Fetch `Headers` object and a string or array of secrets. Build the local core package before importing. This receiver expects the configured environment UUID and an asynchronous `saveOnce` callback. Limit body size at your HTTP boundary.

```js
import { verifyWebhookSignature } from "@secure-auth/core/webhooks";

export async function receive(request, secret, environmentId, saveOnce) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!secret || !environmentId)
    throw new Error("Missing webhook configuration");
  const payload = new Uint8Array(await request.arrayBuffer());
  let verified;
  try {
    verified = await verifyWebhookSignature({
      payload,
      headers: request.headers,
      secret,
    });
  } catch {
    return new Response(null, { status: 401 });
  }
  let event;
  try {
    event = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    !verified.eventId ||
    event?.event_id !== verified.eventId ||
    event.environment_id !== environmentId ||
    event.spec_version !== "1.0" ||
    typeof event.event_type !== "string"
  ) {
    return new Response(null, { status: 400 });
  }
  await saveOnce(event);
  return new Response(null, { status: 204 });
}
```

Give the inbox a unique constraint on environment and event ID. Have `saveOnce` commit the event durably or succeed if it already exists. Map temporary storage failures to HTTP 503 in the server framework. Process queued work asynchronously. Validate the specific `data` shape before applying effects. The SDK's default tolerance is 300 seconds. Keep clocks synchronized and retain deduplication records beyond that tolerance because replays receive fresh signatures.

For dispatch by event name, `createWebhookRouter` exposes `handle({ payload, headers })`. Configure `secret`, `handlers`, optional `isEventProcessed` and `markEventProcessed`. Both a matching handler and `onEvent` run when present. The router reports `processed`, `duplicate` or `ignored`. Separate check and mark callbacks alone cannot prevent concurrent duplicates. Keep the database constraint. The SDK's `shouldApplyVersion` accepts equal versions, so continue deduplicating by event ID.

On rotation, store the new `signing_secret` and note `previous_secret_expires_at`. The worker signs with both secrets during the overlap. Deploy the new verifier configuration, test a delivery, then retire the old value by expiry.

See `packages/core/src/webhooks.ts` at the repository root and `services/webhooks.rs`.

## Operate the delivery worker

Run the worker alongside the API with the same PostgreSQL database and encryption configuration, including `SIGNING_KEY_KEK`. Start from the repository root with the API's environment loaded and migrations applied.

```bash
cd apps/auth-api
cargo run --locked --bin webhook-worker
```

| Variable                      | Default | Behavior                                                                   |
| ----------------------------- | ------- | -------------------------------------------------------------------------- |
| `WEBHOOK_WORKER_POLL_MS`      | 1000    | Time between ticks in milliseconds. Set a positive value                   |
| `WEBHOOK_WORKER_BATCH_SIZE`   | 50      | Claim size clamped to 1–500                                                |
| `WEBHOOK_WORKER_METRICS_PORT` | 9091    | Serves `/health` and `/metrics` on all interfaces. Restrict network access |
| `DATA_RETENTION_DAYS`         | 90      | Retention cleanup requires 30–3650 days and runs on a 60-second interval   |

Each tick claims outbox events, enqueues attempts for matching active endpoints and marks events published. It then processes due jobs. A queued test confirms enqueueing only. Check the receiver's durable inbox and the delivery status to verify end-to-end operation. `/health` returns `ok` for the running metrics server. Also check logs for claimed, enqueued, processed, succeeded, failed and dead-letter counts. SIGTERM or Ctrl+C initiates shutdown after current work.

### Diagnose delivery failures

The worker allows 3 seconds to connect and 10 seconds total per request. Any 2xx response succeeds and resets the endpoint failure counter. Response excerpts are capped at 4,096 bytes. Keep receiver error bodies free of secrets.

| Failure                                                 | Retry delays in seconds before jitter      |
| ------------------------------------------------------- | ------------------------------------------ |
| Network error, timeout, 408, 429 or 5xx                 | 10, 30, 120, 600, 1800, 7200, 21600, 43200 |
| Other 4xx, blocked redirects or URL validation failures | 30, 120, 600                               |

Delays include random jitter of up to roughly 10%. A failed attempt with remaining retries schedules another attempt. Exhaustion produces `dead_letter`. Ten consecutive failures auto-pause an active endpoint. Jobs claimed for inactive endpoints are dead-lettered. New outbox events dispatched during a pause can pass without a delivery for that endpoint.

1. If no attempt appears, check the worker process, environment, exact subscription names and endpoint status.
2. For signature failures, check raw body handling, clock skew, the endpoint's current secret and rotation expiry. For redirects, configure the final URL directly.
3. Fix the receiver, PATCH `{"status":"active"}`, queue a test and confirm a 2xx response. Replay missing events by range or delivery ID. Use the event feed to reconcile gaps.

See `bin/webhook_worker.rs`, `services/webhooks.rs`, `repositories/webhooks.rs` and `services/retention.rs`.
