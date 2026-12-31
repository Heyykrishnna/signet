# HTTP API reference

Find a method and path, then follow its handler in `apps/auth-api/src`. This index lists the public router’s canonical paths. The separate metrics listener serves `GET /metrics`.

## How to read an endpoint

Replace each `:parameter` with a URL-encoded value. Classic routes under `/auth`, `/users` and `/sessions` also accept an `/api` prefix. Use the API origin for canonical paths. The web proxy forwards the classic aliases.

| Rust extractor | What to send |
| --- | --- |
| PublishableKeyTenant | The environment's `x-publishable-key` |
| AuthenticatedClientUser | Publishable key and `Authorization: Bearer <app access token>` |
| SecretKeyAuth | A scoped server credential. See [backend integration](/docs/backend). |
| AuthenticatedDeveloper | A signed-in [developer session](/docs/control) |
| AuthenticatedUser | A [classic session](/docs/classic) |

Fields use Rust type names. A question mark indicates an Option. A Vec is an array. A UUID is a string. Defaults, validation and conditional requirements still apply. Use JSON for Json, URL parameters for Query and form encoding for Form. Response type names point to the DTOs in the source. Redirects, cookies, dynamic bodies and handlers that inspect headers directly need the linked flow guides.

Guard and check entries list explicit extractors and literal handler checks only. A missing entry does not imply anonymous access. Checks may be alternatives or depend on the action. Middleware, service policy, ownership and tenant checks still apply. See [hosted login](/docs/hosted), [client API](/docs/client) and [troubleshooting](/docs/troubleshooting).
