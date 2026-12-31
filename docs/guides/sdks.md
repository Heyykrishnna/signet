# SDKs and framework integrations

Start with the browser client for a single-page app, or use a server callback if your pages need a signed-in user on the first request. Both flows use the same environment. The difference is where you keep the sign-in transaction and who exchanges the authorization code.

## Build and connect

Use Node.js `^22.17.0` or `>=24.0.0` and npm from the repository root. These are private ESM workspaces. The imports below resolve after building the local packages. For an external application, make the workspaces available through your own workspace or private package distribution, including the core dependency. Install the matching framework peers in your consuming app. The workspace checks do not install optional peers such as Svelte.

```bash
npm ci
npm run build:sdks
npm run check:examples
npm run test:sdks
```

| Package | Choose it for |
| --- | --- |
| `@secure-auth/core/client` | Browser sign-in, profile, sessions and organization management |
| `@secure-auth/core/server` | JWT verification and privileged backend API calls |
| `@secure-auth/core/webhooks` | Signed event processing and user synchronization |
| `@secure-auth/react` | React 18 or 19 providers, hooks and components |
| `@secure-auth/next` | Next.js 14–16 React bindings with separate `/server` and `/middleware` imports |
| `@secure-auth/svelte` | Svelte 5 context, components and SvelteKit 2 helpers under `/server` |
| `@secure-auth/shared-types` | Shared TypeScript definitions used in the repository |

### Map one environment to your app

1. Create or select an application and environment. Register the full callback URL, including scheme, port and path. For a browser flow, allow the frontend origin separately. For example, a callback of `http://localhost:3000/auth/callback` has origin `http://localhost:3000`.
2. Use the API issuer URL for `issuerUrl`. The SDK appends paths such as `/oauth2/authorize` and `/v1/client/auth/refresh`. Keep the issuer consistent with the one in the tokens.
3. Set `publishableKey` to that environment’s active public key. `clientId` defaults to this key. The authorization server also accepts the environment ID as the client ID. Keep that choice consistent from authorization through exchange.
4. Set server `audience` to the environment ID. Both access and ID tokens use this ID in `aud`, even if the client ID is a publishable key. Replace example defaults like `ferrum` and `elysiar` with the actual ID.
5. Supply `secretKey` only to server processes making privileged API calls. Configure the webhook signing secret separately. Keep both out of browser bundles, page data and logs.

The sample apps use `AUTH_ISSUER_URL`, `AUTH_AUDIENCE`, `AUTH_CLIENT_ID`, `AUTH_REDIRECT_URI`, `AUTH_PUBLISHABLE_KEY` and `AUTH_SECRET_KEY`. The core factories receive explicit options. They do not read environment variables automatically.

Check `package.json`, `packages/core/package.json`, `apps/auth-api/src/services/oidc_provider.rs` and `apps/auth-api/src/services/tokens.rs` for the build and token contracts.

## Browser sign-in

Pass the same public configuration to the login page and callback page. In a browser entry module, create one client and keep it alive across client-side navigation. Serve the app at the configured callback path too.

```ts
import { createAuthClient } from '@secure-auth/core/client'

export async function connect(issuerUrl: string, publishableKey: string) {
  const redirectUri = new URL('/auth/callback', location.origin).href
  const client = createAuthClient({ issuerUrl, publishableKey, redirectUri })
  if (location.pathname === '/auth/callback') {
    const callback = location.href
    history.replaceState(null, '', '/')
    await client.handleRedirectCallback(callback)
    await client.getUser()
  }
  return client
}
```

Call `connect` once at startup. On success, use `client.getSession().user` to render the profile. On a sign-in button click, call `await client.signInWithRedirect()`. Handle rejections in your form and offer a fresh login on callback failure. The example replaces the URL without reloading so the session remains in memory.

### What happens during a redirect

- `buildAuthorizeUrl({ redirectUri, scope, prompt, maxAge })` creates a random state, nonce and PKCE verifier plus an S256 challenge. It returns `url`, `state`, `nonce` and `codeVerifier`. Keep the verifier private. `signInWithRedirect` also navigates the browser.
- The default scope is `openid profile email offline_access`. Use `prompt: 'login'` to request interactive login, `'consent'` to request consent or `'none'` for a silent attempt. Handle `login_required` or `consent_required` by offering an interactive attempt. `maxAge` is in seconds.
- The issuer handles login and consent. Google and GitHub availability depends on application configuration. The core client has no separate Google or GitHub login method. `listOAuthAccounts` returns existing links, so it cannot tell you which sign-in buttons to display.
- The default browser store holds one pending transaction under `secure_auth_pkce_tx` in session storage. Starting another flow overwrites it. A custom `storage` must provide synchronous `getItem`, `setItem` and `removeItem`. Memory-only fallback cannot survive a full redirect.
- `handleRedirectCallback` accepts the complete URL or `URLSearchParams`. It consumes the saved transaction, checks state, posts the code and verifier to `/oauth2/token` and compares the nonce if an ID token is present. Its JWT decoding is unverified. Use the server verifier for authorization.
- The callback populates tokens and session ID. `getUser()` loads the user separately. A reload loses the in-memory session. Use the server flow below when you need persistent cookies.

### Direct credentials and recovery

Use these methods with a custom form when direct authentication is enabled. Keep OTP codes as strings to preserve leading zeroes.

| User action | Client calls |
| --- | --- |
| Register | `signUp({ email, password, displayName })`, then `verifyOtp({ email, code })` to establish the session. Use `resendOtp(email)` for a replacement. |
| Sign in | `signInWithPassword({ email, password })`. When a second factor is required, collect it and submit `secondFactorCode` with the credentials. |
| Recover a password | `requestPasswordReset(email)`, then `completePasswordReset({ token, newPassword })` using the reset token. Return to sign-in after success. |
| Edit a profile | `getUser()` and `updateProfile({ displayName, avatarUrl })`. Pass the existing avatar URL to preserve it. Omission sends null. |
| Manage email addresses | `listEmails()`, `addEmail(email)`, `verifyEmailAddress({ email, code })`, `setPrimaryEmail(emailId)`, `removeEmail(emailId)`. Use the address ID from the list. |
| Manage linked accounts | `listOAuthAccounts()` and `unlinkOAuthAccount(provider)`. Confirm another way to sign in before unlinking. |
| Export or close an account | `exportAccountData()` returns sensitive data. Require explicit confirmation before `deleteAccount()`, which clears the local session on success. |

### Maintain the session

`getSession()` returns the current snapshot. `subscribe(listener)` calls the listener immediately and returns an unsubscribe function. Call it on teardown. `setSession(partial)` merges fields locally without verifying them. Never share a mutable client across server requests.

`refreshSession()` uses the current refresh token or an explicit replacement argument. Concurrent calls share one in-flight refresh on the same instance. Save rotated credentials together if managing persistence. Handle `MISSING_REFRESH_TOKEN` by asking the user to sign in. Refresh is explicit. Login and refresh set `expiresAt` in Unix seconds, while `switchActiveOrganization` currently writes milliseconds. Use the response’s `expires_in` in seconds for a timer.

Use `listSessions()` and `revokeSession(sessionId)` to manage devices. `signOut()` attempts remote sign-out or revocation and clears local credentials. A cleared client alone cannot confirm remote revocation. `signOut({ global: true, idTokenHint, postLogoutRedirectUri, state })` initiates issuer logout. Register the return URL and validate returned state. With server-owned cookies, clear the app’s cookies on the server as well.

### Organizations and invitations

| Task | Browser client |
| --- | --- |
| Browse and edit | `listOrganizations()`, `getOrganization(orgId)`, `createOrganization({ name, slug, logoUrl, metadata })`, `updateOrganization(orgId, patch)`, `deleteOrganization(orgId)` |
| Manage members | `listOrganizationMembers(orgId)`, `updateOrganizationMemberRole(orgId, memberId, roleSlug)`, `removeOrganizationMember(orgId, memberId)` |
| Invite | `createOrganizationInvitation(orgId, { email, roleSlug, expiresInDays })`. Keep the returned `invitation_token` private. Send it only to the intended recipient. |
| Review or cancel | `listOrganizationInvitations(orgId)` and `revokeOrganizationInvitation(orgId, invitationId)` |
| Join and switch | `acceptOrganizationInvitation(token)`, then `switchActiveOrganization(orgId)`. Pass `null` to leave the active context. |

Switching replaces the access token and updates organization fields. Send the new token on subsequent API calls and reload organization-specific data. Use a membership ID for role changes and a separate invitation ID for revocation.

See `packages/core/src/client.ts` and `packages/core/src/types.ts` for method signatures and response fields.

## Verify requests on the server

Reuse the verifier per trusted issuer and audience so its signing key cache survives across requests. Take the expected organization from the resource being accessed. This example requires the active organization to match and accepts either a matching application or organization permission.

```ts
import { createAuthServer, hasPermission } from '@secure-auth/core/server'

export function createGuard(issuerUrl: string, audience: string) {
  const server = createAuthServer({ issuerUrl, audience })
  return async (request: Request, orgId: string, permission: string) => {
    const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token) return new Response(null, { status: 401 })
    const claims = await server.verifyAccessToken(token).catch(() => null)
    if (!claims) return new Response(null, { status: 401 })
    if (claims.org_id !== orgId || !hasPermission(claims, { orgId, permission })) {
      return new Response(null, { status: 403 })
    }
    return Response.json({ userId: claims.app_user_id })
  }
}
```

This minimal guard denies access on any verification failure. In production distinguish key service outages from invalid credentials in monitoring. For strictly organization-only grants, compare `org_id` and inspect `org_permissions` directly. `hasPermission` allows application grants even if an organization differs. A check needs a permission or role, and supplying both requires both.

`verifyAccessToken` expects an ES256 access token with type `at+jwt`. `verifyIdToken(token, { expectedNonce })` verifies an ID token. Pass the nonce saved at login. The verifier checks issuer, audience and timing with `clockToleranceSecs` defaulting to 5. `getJwks()` reads `/.well-known/jwks.json` unless `jwksUri` overrides it. ETags support revalidation. Defaults are `jwksTtlMs = 300000` and `minJwksRefreshIntervalMs = 5000`. Forced refresh via `getJwks(true)` is rate limited. Local validation alone does not query revocation status.

### Privileged operations

Create a separate `createAuthServer({ issuerUrl, audience, secretKey })` for trusted jobs. Authenticate and authorize the caller before exposing an operation through your own API.

| Operation | Server methods |
| --- | --- |
| Find or synchronize users | `getUserBySub(sub)` uses the identity subject. `getUserByAppUserId(appUserId)` uses the application user ID. `listUsers({ updatedSince, cursor, limit })` returns a page. `iterateUsersUpdatedSince(date, { pageSize })` follows pages. |
| Change user data | `updateUserMetadata(appUserId, { externalId, publicMetadata, privateMetadata })`, `suspendUser(appUserId, reason)`, `restoreUser(appUserId)` |
| Check or end sessions | `getSession(sessionId)`, `revokeSession(sessionId)`, `revokeAllUserSessions(appUserId)` |
| Read events | `listEvents({ afterEventId, types, limit })`. Persist progress only after processing succeeds. |
| Browse organizations | `listOrganizations({ updatedSince, cursor, q, limit })`, `iterateOrganizationsUpdatedSince(date, { pageSize })` |
| Administer organizations | Same get, create, update and delete methods as the browser. Server creation also accepts `creatorAppUserId`. Server updates can set `status`. |
| Assign membership | Use the same member list, role update and removal methods. `addOrganizationMember(orgId, { applicationUserId, roleSlug })` adds a member directly. |
| Inspect available grants | `listPermissions()` and `listRoles()` |

See `packages/core/src/server.ts` for the complete verifier and backend client.

## Server callbacks and cookies

A server callback cannot read browser session storage. Start the redirect in an application server route and use a cookie for the transaction. The following factory produces a login handler for a Next.js app with HTTPS. Supply the registered callback URI and use the same client ID at both ends.

```ts
import { createAuthClient } from '@secure-auth/core/client'
import { createCallbackRouteHandler } from '@secure-auth/next/server'

export function routes(issuerUrl: string, publishableKey: string, redirectUri: string) {
  const config = { issuerUrl, clientId: publishableKey, redirectUri }
  return {
    async login() {
      const client = createAuthClient({ ...config, publishableKey })
      const { url, state, codeVerifier } = await client.buildAuthorizeUrl()
      const value = encodeURIComponent(JSON.stringify({ state, codeVerifier }))
      return new Response(null, {
        status: 302,
        headers: {
          location: url,
          'cache-control': 'no-store',
          'set-cookie': 'sa_oidc_pkce=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=300'
        }
      })
    },
    callback: createCallbackRouteHandler({ ...config, cookieSecure: true })
  }
}
```

Export the returned `login` as `GET` on your login route and `callback` as `GET` on the registered callback route. A login button should navigate to your login route. For SvelteKit, write `JSON.stringify({ state, codeVerifier })` through `event.cookies.set` with the same cookie attributes and use `createOidcCallbackHandler(config)` for the callback. Let SvelteKit encode the cookie.

Both callbacks check state and exchange the code. They set HttpOnly `sa_access_token` for the access token lifetime and `sa_refresh_token` for seven days when issued. The cookie lifetime does not extend issuer validity. Override `accessTokenCookieName`, `refreshTokenCookieName` or `pkceCookieName` consistently in readers and writers. Set `cookieSecure` explicitly for the app’s HTTPS deployment. The default follows the issuer scheme.

The default destination is `/`. Use a fixed `defaultRedirectTo` or save only a validated local `redirectTo` in the transaction. Never copy an unchecked `next` parameter into a redirect. These handlers establish token cookies without validating an ID token nonce. If consuming ID claims, retain the nonce server-side and perform a custom exchange with `verifyIdToken` before using those claims.

## React and Next.js

Import `AuthProvider` from `@secure-auth/react` or the client entry `@secure-auth/next`. Mount it above consumers with `config` and optional public `initialState`. React is loaded automatically when available. If the runtime cannot be resolved, `configureReactRuntime` sets the default instance and `createReactAuth` creates an isolated set of bindings.

| Component or hook | Use |
| --- | --- |
| `SignIn`, `SignUp` | Sign-in defaults to hosted redirect. Choose `mode="direct"` for email and password. Registration includes OTP confirmation. Use `onError` and `onSuccess` for form handling. |
| `SignedIn`, `SignedOut`, `Protect`, `canAccess` | Select visible content by authentication, permission or role. Repeat access checks on the server. |
| `UserButton`, `OrganizationSwitcher`, `OrganizationProfile` | Display account controls, select the active organization and show its details. |
| `useAuth()`, `useUser()`, `useSession()` | Access the provider client, loading state, user and session ID. Call `useAuth().client.handleRedirectCallback` once on a browser-owned callback, then load the user. |
| `usePermissions()`, `useOrganization()`, `useOrganizationList()` | Inspect grants, active membership and available organizations. |

For server-owned cookies, load public state through your app server. Hydrating a provider with public state does not grant its browser client access to HttpOnly credentials. Route privileged mutations through authenticated server handlers.

### Next.js route protection

```ts
import { authMiddleware } from '@secure-auth/next/middleware'
import { createNextAuthServer } from '@secure-auth/next/server'

export function nextAuth(issuerUrl: string, audience: string) {
  return {
    middleware: authMiddleware({
      issuerUrl, audience,
      protectedRoutes: ['/dashboard', '/settings'],
      publicRoutes: ['/login', '/auth/callback'],
      loginPath: '/login'
    }),
    server: createNextAuthServer({ issuerUrl, audience })
  }
}
```

Wire the middleware to the request entry point. Public matches override protected matches. Paths cover descendants, and a trailing `*` performs prefix matching. Bearer credentials take priority over the access cookie. An `afterAuth` callback can return a response before default handling. Anonymous protected requests redirect to login with `next`.

Call `server.auth(request)` or pass a cookie reader or getter. Check `isAuthenticated`, `claims`, `userId`, `appUserId`, `sessionId`, `orgId`, `orgRole`, `roles`, `permissions` and `version`. Use `has`, `hasRole`, `hasPermission` or `protect(state, requirements)`. Translate thrown `UNAUTHORIZED` and `FORBIDDEN` errors into 401 and 403 responses. `server.currentUser(source)` needs a configured secret key for the backend lookup. Standalone `auth(config, source)` and `currentUser(config, source)` are also exported. Plan separate refresh handling for expired access cookies.

See `packages/react/src/index.ts`, `packages/react/src/types.ts`, `packages/next/src/middleware.ts`, `packages/next/src/server.ts` and `examples/elysiar-nextjs/src/middleware.ts`.

## Svelte and SvelteKit

Import individual components from paths such as `@secure-auth/svelte/components/AuthProvider.svelte`. Pass `config` and optional `initialState` to the provider. Its children can use `SignIn`, `SignUp`, `SignedIn`, `SignedOut`, `UserButton`, `OrganizationSwitcher`, `OrganizationProfile` and `ProtectedRoute`. The last accepts `role`, `permission` and a fallback snippet.

In a child component, import `getContext` from `svelte` and `AUTH_CONTEXT_KEY` and the `SvelteAuthContext` type from `@secure-auth/svelte`. Call `getContext<SvelteAuthContext>(AUTH_CONTEXT_KEY)` during initialization. For a custom integration without the provider, create the context directly and subscribe to it.

```ts
import { createSvelteAuthContext, type PublicAuthState } from '@secure-auth/svelte'

export function observeAuth(issuerUrl: string, publishableKey: string, render: (state: PublicAuthState) => void) {
  const context = createSvelteAuthContext({ issuerUrl, publishableKey })
  const unsubscribe = context.subscribe(render)
  return { context, unsubscribe }
}
```

Read `getState()` for a snapshot or return `context.subscribe(listener)` from a Svelte effect for reactive updates and cleanup. Pass the context explicitly to `useAuth`, `useUser`, `useSession`, `usePermissions`, `useOrganization` and `useOrganizationList`. Use `canAccessRoute(state, requirements)` for visibility. `refreshOrganizations()` reloads memberships and `setActiveOrganization(id)` changes context.

1. In `hooks.server.ts`, configure `createAuthHandle` from `@secure-auth/svelte/server` with `issuerUrl`, `audience`, `publishableKey`, `protectedRoutes` and `loginPath`. Include `SvelteKitAuthLocals` as the type of `App.Locals.auth`.
2. The hook verifies Bearer or cookie credentials and fills `event.locals.auth`. By default, it attempts refresh when the access token is missing or expired. Set `refreshOnExpiry: false` to disable this. A successful refresh rotates both cookies.
3. Use `requireAuth(locals)`, `requirePermission(locals, permission)` or `requireOrgPermission(locals, check)` in server loads and endpoints. Handle authorization errors explicitly. Compare the resource’s organization ID separately for strict isolation.
4. Pass `serializeClientAuthState(locals)` to the layout as public provider state. Keep tokens on the server.

See `packages/svelte/src/index.ts`, `packages/svelte/src/server.ts`, `packages/svelte/src/components/AuthProvider.svelte` and `examples/ferrum-sveltekit/src/hooks.server.ts`.

## Webhooks and reconciliation

Read the original request body exactly once. Parsing and reserializing JSON before verification can change the signed bytes. The handler below accepts a storage function that must commit the event ID and its effects atomically.

```ts
import { createWebhookRouter, type WebhookEventEnvelope } from '@secure-auth/core/webhooks'

export function receiver(secret: string, applyOnce: (event: WebhookEventEnvelope) => Promise<void>) {
  const router = createWebhookRouter({ secret, handlers: { onEvent: applyOnce } })
  return async (request: Request) => {
    const payload = await request.text()
    const result = await router.handle({ payload, headers: request.headers })
    return Response.json(result)
  }
}
```

Map `WebhookSignatureError` to a rejected delivery and let transient storage errors return a retryable failure. `verifyWebhookSignature` accepts raw text or bytes, headers and a secret or rotation array. The default timestamp tolerance is 300 seconds. `signWebhookPayload(secret, timestampSecs, rawBody)` creates signatures for tests. Preserve `x-auth-timestamp`, `x-auth-signature` and `x-auth-event-id` through proxies.

`createWebhookRouter` verifies before parsing. `isEventProcessed(eventId)` can short-circuit a duplicate. A matching event handler runs before `onEvent` and both execute if registered. `markEventProcessed(eventId, eventType)` also runs for ignored event types. Possible results are `processed`, `duplicate` and `ignored`. Keep a durable unique constraint on the envelope’s `event_id` to handle concurrent deliveries.

Next.js exposes `createWebhookRouteHandler` and SvelteKit exposes `createWebhookEndpointHandler`. For a local user projection, seed from verified claims via `syncUserFromClaims`, then apply events using `shouldApplyVersion(local, incoming)`. Equal versions are accepted, so make writes idempotent. Periodically reconcile with `iterateUsersUpdatedSince` to recover missed updates.

See `packages/core/src/webhooks.ts`, `examples/elysiar-nextjs/scripts/reconcile-users.ts` and `examples/ferrum-sveltekit/scripts/reconcile-users.ts`. Both example directories contain integration code for an existing app. The root example check type-checks them without launching a site.

## Diagnose connection problems

| Symptom | What to check |
| --- | --- |
| `OIDC_STATE_MISSING` or `OIDC_STATE_MISMATCH` | Use the same browser tab and origin, run the callback once and start a fresh login after failure. |
| `invalid_callback_state` or `corrupted_pkce_cookie` | Confirm the server login route wrote the transaction cookie, that it reaches the callback and that the JSON is encoded once. |
| `TokenVerificationError` | Compare issuer, environment ID, token type and signing key. Check that the server can fetch the issuer’s JWKS. |
| `TokenExpiredError` | Refresh once when possible, otherwise require sign-in. Check the host clock. |
| `AuthApiError` | Record the status, code and request ID. Keep raw details and credentials out of logs. |
| `RateLimitError` | Respect `retryAfterSecs` when supplied. Disable repeated submission during the wait. |
| `NetworkError` | Check reachability, browser origin policy and timeout. A failed write can have reached the server. Check its outcome before retrying. |

`fetchWithPolicy` defaults to 10 seconds per attempt. Eligible idempotent requests, normally GETs, retry twice on transport failures or HTTP 502, 503 and 504 with 150 ms and 300 ms delays. The client accepts `fetch`, `timeoutMs` and `maxRetries` overrides. `parseJsonResponse` maps API failures into SDK errors. See `packages/core/src/http.ts` and `packages/core/src/errors.ts`.
