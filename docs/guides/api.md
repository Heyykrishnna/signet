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

## Discovery and status

### GET /health

- Source `handlers/health.rs → health_check`

### GET /ready

- Source `handlers/health.rs → readiness_check`

### GET /.well-known/jwks.json

- Source `handlers/client_auth.rs → jwks_endpoint`

### GET /.well-known/openid-configuration

- Source `handlers/oidc_provider.rs → openid_configuration`

## Hosted login and OIDC

### GET /oauth2/authorize

- Query — `client_id: String`, `redirect_uri: String`, `response_type: String`, `scope: String`, `state?: String`, `nonce?: String`, `code_challenge?: String`, `code_challenge_method?: String`, `prompt?: String`, `max_age?: i64`
- Source `handlers/oidc_provider.rs → oauth2_authorize`

### POST /oauth2/portal/transactions/:tx_id/oauth/:provider/start

- Json — `csrf_token: String`
- Source `handlers/oidc_provider/social.rs → start`

### POST /oauth2/portal/transactions/:tx_id/oauth/factor

- Json — `csrf_token: String`, `second_factor_code: String`
- Source `handlers/oidc_provider/social.rs → factor`

### POST /oauth2/token

- Form or JSON — `grant_type: String`, `client_id?: String`, `code?: String`, `redirect_uri?: String`, `code_verifier?: String`, `refresh_token?: String`
- Source `handlers/oidc_provider.rs → oauth2_token`

### POST /oauth2/revoke

- Form or JSON — `token: String`, `client_id?: String`
- Source `handlers/oidc_provider.rs → oauth2_revoke`

### GET /oauth2/logout

- Query — `id_token_hint?: String`, `post_logout_redirect_uri?: String`, `state?: String`, `global?: bool`
- Source `handlers/oidc_provider.rs → oauth2_logout_get`

### POST /oauth2/logout

- Form or JSON — `id_token_hint?: String`, `post_logout_redirect_uri?: String`, `state?: String`, `global?: bool`
- Source `handlers/oidc_provider.rs → oauth2_logout_post`

### POST /oauth2/portal/transactions/:tx_id/login

- Json — `csrf_token: String`, `email: String`, `password: String`, `second_factor_code?: String`
- Source `handlers/oidc_provider.rs → portal_login`

### POST /oauth2/portal/transactions/:tx_id/sign-up

- Json — `csrf_token: String`, `email: String`, `password: String`, `display_name: String`
- Source `handlers/oidc_provider.rs → portal_sign_up`

### POST /oauth2/portal/transactions/:tx_id/sign-up/verify

- Json — `csrf_token: String`, `email: String`, `code: String`
- Source `handlers/oidc_provider.rs → portal_verify_sign_up`

### POST /oauth2/portal/transactions/:tx_id/consent

- Json — `csrf_token: String`, `approved: bool`
- JSON response `PortalInteractionOutcome`
- Source `handlers/oidc_provider.rs → portal_consent`

### GET /oauth2/userinfo

- JSON response `serde_json::Value`
- Source `handlers/oidc_provider.rs → oauth2_userinfo`

### GET /oauth2/portal/transactions/:tx_id

- JSON response `PortalTransactionContext`
- Source `handlers/oidc_provider.rs → portal_get_transaction`

### GET /oauth2/portal/account

- JSON response `PortalAccountView`
- Source `handlers/oidc_provider.rs → portal_get_account`

### POST /oauth2/portal/sessions/:sso_id/revoke

- Source `handlers/oidc_provider.rs → portal_revoke_sso_session`

## Client API

### POST /v1/client/auth/sign-up/verify

- Guard `PublishableKeyTenant`
- Json — `email: String`, `code: String`
- Source `handlers/client_auth.rs → client_verify_sign_up`

### POST /v1/client/auth/sign-up/resend-otp

- Guard `PublishableKeyTenant`
- Json — `email: String`
- JSON response `serde_json::Value`
- Source `handlers/client_auth.rs → client_resend_sign_up_otp`

### POST /v1/client/auth/verify-email

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- Json — `email: String`, `code?: String`
- Source `handlers/client_auth.rs → client_verify_email`

### POST /v1/client/auth/password/forgot

- Guard `PublishableKeyTenant`
- Json — `email: String`
- JSON response `serde_json::Value`
- Source `handlers/client_auth.rs → client_forgot_password`

### POST /v1/client/auth/password/reset

- Guard `PublishableKeyTenant`
- Json — `token: String`, `new_password: String`
- JSON response `serde_json::Value`
- Source `handlers/client_auth.rs → client_reset_password`

### POST /v1/client/auth/sign-up

- Guard `PublishableKeyTenant`
- Json — `email: String`, `password: String`, `display_name: String`
- Source `handlers/client_auth.rs → client_sign_up`

### POST /v1/client/auth/sign-in

- Guard `PublishableKeyTenant`
- Json — `email: String`, `password: String`, `second_factor_code?: String`
- JSON response `ClientAuthResponse`
- Source `handlers/client_auth.rs → client_sign_in`

### POST /v1/client/auth/refresh

- Guard `PublishableKeyTenant`
- Json — `refresh_token: String`
- JSON response `ClientTokenRefreshResponse`
- Source `handlers/client_auth.rs → client_refresh`

### POST /v1/client/auth/sign-out

- Guard `AuthenticatedClientUser`
- Source `handlers/client_auth.rs → client_sign_out`

### POST /v1/client/auth/password/change

- Guard `AuthenticatedClientUser`
- Json — `current_password: String`, `new_password: String`
- JSON response `serde_json::Value`
- Source `handlers/client_auth.rs → client_change_password`

### GET /v1/client/auth/oauth/:provider/start

- Guard `PublishableKeyTenant`
- Query — `redirect_uri?: String`
- JSON response `SocialOAuthStartResponse`
- Source `handlers/client_auth.rs → client_oauth_start`

### POST /v1/client/auth/oauth/:provider/callback

- Guard `PublishableKeyTenant`
- Json — `code: String`, `state: String`
- JSON response `ClientAuthResponse`
- Source `handlers/client_auth.rs → client_oauth_callback`

### GET /v1/client/auth/oauth/:provider/callback

- Query — `state: String`, `code?: String`, `error?: String`
- Source `handlers/oidc_provider/social.rs → callback`

### GET /v1/client/config

- Guard `PublishableKeyTenant`
- JSON response `serde_json::Value`
- Source `handlers/control_plane.rs → client_environment_config`

### GET /v1/client/users/me

- Guard `AuthenticatedClientUser`
- Checks `profile.read`
- JSON response `ClientUserView`
- Source `handlers/client_auth.rs → client_get_me`

### PATCH /v1/client/users/me

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- Json — `display_name: String`, `avatar_url?: String`
- JSON response `ClientUserView`
- Source `handlers/client_auth.rs → client_update_me`

### DELETE /v1/client/users/me

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- JSON response `serde_json::Value`
- Source `handlers/organizations.rs → client_delete_account`

### GET /v1/client/users/me/emails

- Guard `AuthenticatedClientUser`
- Checks `profile.read`
- JSON response `Vec<UserEmailView>`
- Source `handlers/organizations.rs → client_list_emails`

### POST /v1/client/users/me/emails

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- Json — `email: String`
- Source `handlers/organizations.rs → client_add_email`

### POST /v1/client/users/me/emails/verify

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- Json — `email: String`, `code: String`
- JSON response `UserEmailView`
- Source `handlers/organizations.rs → client_verify_email_address`

### POST /v1/client/users/me/emails/:email_id/primary

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- JSON response `UserEmailView`
- Source `handlers/organizations.rs → client_set_primary_email`

### DELETE /v1/client/users/me/emails/:email_id

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- Source `handlers/organizations.rs → client_remove_email`

### GET /v1/client/users/me/oauth-accounts

- Guard `AuthenticatedClientUser`
- Checks `profile.read`
- JSON response `Vec<LinkedOAuthAccountView>`
- Source `handlers/organizations.rs → client_list_oauth_accounts`

### DELETE /v1/client/users/me/oauth-accounts/:provider

- Guard `AuthenticatedClientUser`
- Checks `profile.write`
- Source `handlers/organizations.rs → client_unlink_oauth_account`

### GET /v1/client/users/me/export

- Guard `AuthenticatedClientUser`
- Checks `profile.read`
- JSON response `IdentityDataExportResponse`
- Source `handlers/organizations.rs → client_export_user_data`

### GET /v1/client/sessions

- Guard `AuthenticatedClientUser`
- Checks `sessions.read`
- JSON response `Vec<ClientSessionView>`
- Source `handlers/client_auth.rs → client_list_sessions`

### DELETE /v1/client/sessions

- Guard `AuthenticatedClientUser`
- Checks `sessions.delete`
- Source `handlers/client_auth.rs → client_revoke_all_sessions`

### POST /v1/client/sessions/active-organization

- Guard `AuthenticatedClientUser`
- Json — `organization_id?: OrganizationId`
- JSON response `ActiveOrganizationSwitchResponse`
- Source `handlers/organizations.rs → client_switch_active_organization`

### DELETE /v1/client/sessions/:id

- Guard `AuthenticatedClientUser`
- Checks `sessions.delete`
- Source `handlers/client_auth.rs → client_revoke_session`

### GET /v1/client/organizations

- Guard `AuthenticatedClientUser`
- JSON response `Vec<UserOrganizationMembershipView>`
- Source `handlers/organizations.rs → client_list_organizations`

### POST /v1/client/organizations

- Guard `AuthenticatedClientUser`
- Json — `name: String`, `slug: String`, `logo_url?: String`, `metadata?: serde_json::Value`, `creator_app_user_id?: AppUserId`
- Source `handlers/organizations.rs → client_create_organization`

### POST /v1/client/organizations/invitations/accept

- Guard `AuthenticatedClientUser`
- Json — `token: String`
- JSON response `OrganizationMemberView`
- Source `handlers/organizations.rs → client_accept_org_invitation`

### GET /v1/client/organizations/:org_id

- Guard `AuthenticatedClientUser`
- JSON response `OrganizationView`
- Source `handlers/organizations.rs → client_get_organization`

### PATCH /v1/client/organizations/:org_id

- Guard `AuthenticatedClientUser`
- Json — `name?: String`, `slug?: String`, `logo_url?: Option<String>`, `status?: String`, `metadata?: serde_json::Value`
- JSON response `OrganizationView`
- Source `handlers/organizations.rs → client_update_organization`

### DELETE /v1/client/organizations/:org_id

- Guard `AuthenticatedClientUser`
- Source `handlers/organizations.rs → client_delete_organization`

### GET /v1/client/organizations/:org_id/members

- Guard `AuthenticatedClientUser`
- JSON response `Vec<OrganizationMemberView>`
- Source `handlers/organizations.rs → client_list_org_members`

### PATCH /v1/client/organizations/:org_id/members/:member_id

- Guard `AuthenticatedClientUser`
- Json — `role_slug: String`
- JSON response `OrganizationMemberView`
- Source `handlers/organizations.rs → client_update_org_member_role`

### DELETE /v1/client/organizations/:org_id/members/:member_id

- Guard `AuthenticatedClientUser`
- Source `handlers/organizations.rs → client_remove_org_member`

### GET /v1/client/organizations/:org_id/invitations

- Guard `AuthenticatedClientUser`
- JSON response `Vec<OrganizationInvitationView>`
- Source `handlers/organizations.rs → client_list_org_invitations`

### POST /v1/client/organizations/:org_id/invitations

- Guard `AuthenticatedClientUser`
- Json — `email: String`, `role_slug?: String`, `expires_in_days?: i64`
- Source `handlers/organizations.rs → client_create_org_invitation`

### DELETE /v1/client/organizations/:org_id/invitations/:invitation_id

- Guard `AuthenticatedClientUser`
- Source `handlers/organizations.rs → client_revoke_org_invitation`

## Backend API

### GET /v1/backend/ping

- Guard `SecretKeyAuth`
- Checks `users:read`
- JSON response `serde_json::Value`
- Source `handlers/control_plane.rs → backend_ping`

### GET /v1/backend/users

- Guard `SecretKeyAuth`
- Checks `sync:read`, `users:read`
- Query — `updated_since?: DateTime<Utc>`, `cursor?: String`, `limit?: i64`
- JSON response `PaginatedBackendUsersResponse`
- Source `handlers/backend_sync.rs → list_users`

### GET /v1/backend/users/by-sub/:sub

- Guard `SecretKeyAuth`
- Checks `users:read`
- JSON response `BackendUserSyncItem`
- Source `handlers/backend_sync.rs → get_user_by_sub`

### GET /v1/backend/users/:app_user_id

- Guard `SecretKeyAuth`
- Checks `users:read`
- JSON response `BackendUserSyncItem`
- Source `handlers/backend_sync.rs → get_user_by_app_user_id`

### PATCH /v1/backend/users/:app_user_id/metadata

- Guard `SecretKeyAuth`
- Checks `users:write`
- Json — `external_id?: Option<String>`, `public_metadata?: serde_json::Value`, `private_metadata?: serde_json::Value`
- JSON response `BackendUserSyncItem`
- Source `handlers/backend_sync.rs → update_user_metadata`

### POST /v1/backend/users/:app_user_id/suspend

- Guard `SecretKeyAuth`
- Checks `users:write`
- Json — `reason?: String`
- JSON response `BackendUserSyncItem`
- Source `handlers/backend_sync.rs → suspend_user`

### POST /v1/backend/users/:app_user_id/restore

- Guard `SecretKeyAuth`
- Checks `users:write`
- JSON response `BackendUserSyncItem`
- Source `handlers/backend_sync.rs → restore_user`

### POST /v1/backend/users/:app_user_id/sessions/revoke-all

- Guard `SecretKeyAuth`
- Checks `sessions:revoke`
- JSON response `serde_json::Value`
- Source `handlers/backend_sync.rs → revoke_all_user_sessions`

### GET /v1/backend/sessions/:session_id

- Guard `SecretKeyAuth`
- Checks `sessions:read`
- JSON response `BackendSessionStatusView`
- Source `handlers/backend_sync.rs → get_session_status`

### POST /v1/backend/sessions/:session_id/revoke

- Guard `SecretKeyAuth`
- Checks `sessions:revoke`
- JSON response `BackendSessionStatusView`
- Source `handlers/backend_sync.rs → revoke_session`

### GET /v1/backend/events

- Guard `SecretKeyAuth`
- Checks `sync:read`
- Query — `after_event_id?: Uuid`, `types?: String`, `limit?: i64`
- JSON response `PaginatedBackendEventsResponse`
- Source `handlers/backend_sync.rs → list_events`

### GET /v1/backend/organizations

- Guard `SecretKeyAuth`
- Checks `sync:read`, `organizations:read`
- Query — `updated_since?: DateTime<Utc>`, `cursor?: String`, `q?: String`, `limit?: i64`
- JSON response `PaginatedOrganizationsResponse`
- Source `handlers/organizations.rs → backend_list_organizations`

### POST /v1/backend/organizations

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Json — `name: String`, `slug: String`, `logo_url?: String`, `metadata?: serde_json::Value`, `creator_app_user_id?: AppUserId`
- Source `handlers/organizations.rs → backend_create_organization`

### GET /v1/backend/organizations/:org_id

- Guard `SecretKeyAuth`
- Checks `sync:read`, `organizations:read`
- JSON response `OrganizationView`
- Source `handlers/organizations.rs → backend_get_organization`

### PATCH /v1/backend/organizations/:org_id

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Json — `name?: String`, `slug?: String`, `logo_url?: Option<String>`, `status?: String`, `metadata?: serde_json::Value`
- JSON response `OrganizationView`
- Source `handlers/organizations.rs → backend_update_organization`

### DELETE /v1/backend/organizations/:org_id

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Source `handlers/organizations.rs → backend_delete_organization`

### GET /v1/backend/organizations/:org_id/members

- Guard `SecretKeyAuth`
- Checks `sync:read`, `organizations:read`
- JSON response `Vec<OrganizationMemberView>`
- Source `handlers/organizations.rs → backend_list_org_members`

### POST /v1/backend/organizations/:org_id/members

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Json — `application_user_id: AppUserId`, `role_slug?: String`
- Source `handlers/organizations.rs → backend_add_org_member`

### PATCH /v1/backend/organizations/:org_id/members/:member_id

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Json — `role_slug: String`
- JSON response `OrganizationMemberView`
- Source `handlers/organizations.rs → backend_update_org_member_role`

### DELETE /v1/backend/organizations/:org_id/members/:member_id

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Source `handlers/organizations.rs → backend_remove_org_member`

### GET /v1/backend/organizations/:org_id/invitations

- Guard `SecretKeyAuth`
- Checks `sync:read`, `organizations:read`
- JSON response `Vec<OrganizationInvitationView>`
- Source `handlers/organizations.rs → backend_list_org_invitations`

### POST /v1/backend/organizations/:org_id/invitations

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Json — `email: String`, `role_slug?: String`, `expires_in_days?: i64`
- Source `handlers/organizations.rs → backend_create_org_invitation`

### DELETE /v1/backend/organizations/:org_id/invitations/:invitation_id

- Guard `SecretKeyAuth`
- Checks `organizations:write`
- Source `handlers/organizations.rs → backend_revoke_org_invitation`

### GET /v1/backend/permissions

- Guard `SecretKeyAuth`
- Checks `sync:read`, `organizations:read`
- JSON response `Vec<EnvironmentPermissionView>`
- Source `handlers/organizations.rs → backend_list_permissions`

### GET /v1/backend/roles

- Guard `SecretKeyAuth`
- Checks `sync:read`, `organizations:read`
- JSON response `Vec<EnvironmentRoleView>`
- Source `handlers/organizations.rs → backend_list_roles`

## Developer authentication

### POST /v1/control/auth/sign-up/verify

- Json — `email: String`, `code: String`
- Source `handlers/control_plane.rs → developer_verify_sign_up`

### POST /v1/control/auth/sign-up/resend-otp

- Json — `email: String`
- JSON response `serde_json::Value`
- Source `handlers/control_plane.rs → developer_resend_sign_up_otp`

### POST /v1/control/auth/sign-up

- Json — `email: String`, `password: String`, `display_name: String`, `workspace_name?: String`
- Source `handlers/control_plane.rs → developer_sign_up`

### POST /v1/control/auth/sign-in

- Json — `email: String`, `password: String`, `second_factor_code?: String`
- Source `handlers/control_plane.rs → developer_sign_in`

### POST /v1/control/auth/sign-out

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → developer_sign_out`

### GET /v1/control/auth/me

- Guard `AuthenticatedDeveloper`
- JSON response `DeveloperProfileResponse`
- Source `handlers/control_plane.rs → developer_me`

### POST /v1/control/auth/forgot-password

- Json — `email: String`
- Source `handlers/developer_security.rs → request_recovery`

### POST /v1/control/auth/reset-password

- Json — `token: String`, `new_password: String`
- Source `handlers/developer_security.rs → reset_password`

### POST /v1/control/auth/change-password

- Guard `AuthenticatedDeveloper`
- Json — `current_password: String`, `new_password: String`
- JSON response `serde_json::Value`
- Source `handlers/control_ops.rs → change_developer_password`

## Developer security

### POST /v1/control/auth/security/step-up

- Guard `AuthenticatedDeveloper`
- Json — `password: String`, `second_factor_code?: String`
- JSON response `Proof`
- Source `handlers/developer_security.rs → verify_password`

### POST /v1/control/auth/security/step-up/passkey/start

- Guard `AuthenticatedDeveloper`
- JSON response `RequestChallengeResponse`
- Source `handlers/developer_security.rs → begin_passkey_verification`

### POST /v1/control/auth/security/step-up/passkey/finish

- Guard `AuthenticatedDeveloper`
- Json — `PublicKeyCredential`
- JSON response `Proof`
- Source `handlers/developer_security.rs → finish_passkey_verification`

### POST /v1/control/auth/security/totp/start

- Guard `AuthenticatedDeveloper`
- JSON response `factors::Enrollment`
- Source `handlers/developer_security.rs → begin_totp`

### POST /v1/control/auth/security/totp/finish

- Guard `AuthenticatedDeveloper`
- Json — `code: String`
- JSON response `BackupCodes`
- Source `handlers/developer_security.rs → confirm_totp`

### DELETE /v1/control/auth/security/totp

- Guard `AuthenticatedDeveloper`
- Source `handlers/developer_security.rs → remove_totp`

### POST /v1/control/auth/security/backup-codes

- Guard `AuthenticatedDeveloper`
- JSON response `BackupCodes`
- Source `handlers/developer_security.rs → rotate_backup_codes`

### POST /v1/control/auth/security/passkeys/start

- Guard `AuthenticatedDeveloper`
- JSON response `CreationChallengeResponse`
- Source `handlers/developer_security.rs → begin_passkey`

### POST /v1/control/auth/security/passkeys/finish

- Guard `AuthenticatedDeveloper`
- Json — `label: String`, `credential: RegisterPublicKeyCredential`
- Source `handlers/developer_security.rs → finish_passkey`

### DELETE /v1/control/auth/security/passkeys/:id

- Guard `AuthenticatedDeveloper`
- Source `handlers/developer_security.rs → remove_passkey`

### POST /v1/control/auth/security/devices

- Guard `AuthenticatedDeveloper`
- Json — `label: String`
- Source `handlers/developer_security.rs → trust_browser`

### DELETE /v1/control/auth/security/devices/:id

- Guard `AuthenticatedDeveloper`
- Source `handlers/developer_security.rs → forget_browser`

### PATCH /v1/control/auth/security/notifications

- Guard `AuthenticatedDeveloper`
- Json — `notify_new_sign_in: bool`, `notify_suspicious_sign_in: bool`
- Source `handlers/developer_security.rs → set_notifications`

### DELETE /v1/control/auth/security/sessions/:id

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → developer_revoke_session`

### GET /v1/control/auth/security

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → developer_security_overview`

## Workspace and app management

### POST /v1/control/applications/:app_id/environments/:env_kind/credentials

- Guard `AuthenticatedDeveloper`
- Json — `credential_type: CredentialType`, `name: String`, `scopes?: Vec<String>`
- Source `handlers/control_plane.rs → create_credential`

### POST /v1/control/applications/:app_id/environments/:env_kind/credentials/:cred_id/rotate

- Guard `AuthenticatedDeveloper`
- Json — `grace_window_secs?: i64`
- JSON response `CreatedCredentialOutput`
- Source `handlers/control_plane.rs → rotate_credential`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/credentials/:cred_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → revoke_credential`

### GET /v1/control/workspaces

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<WorkspaceWithRole>`
- Source `handlers/control_plane.rs → list_workspaces`

### POST /v1/control/workspaces

- Guard `AuthenticatedDeveloper`
- Json — `name: String`, `slug: String`
- Source `handlers/control_plane.rs → create_workspace`

### PATCH /v1/control/workspaces/:workspace_id

- Guard `AuthenticatedDeveloper`
- Json — `name?: String`, `logo?: WorkspaceLogoRequest`
- JSON response `WorkspaceWithRole`
- Source `handlers/control_plane.rs → update_workspace`

### GET /v1/control/workspaces/:workspace_id/logo

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → get_workspace_logo`

### GET /v1/control/applications

- Guard `AuthenticatedDeveloper`
- Query — `workspace_id?: WorkspaceId`
- JSON response `Vec<ApplicationWithEnvironments>`
- Source `handlers/control_plane.rs → list_applications`

### POST /v1/control/applications

- Guard `AuthenticatedDeveloper`
- Json — `workspace_id: WorkspaceId`, `name: String`, `slug: String`, `initial_dev_redirect_uri?: String`
- Source `handlers/control_plane.rs → create_application`

### GET /v1/control/applications/:app_id

- Guard `AuthenticatedDeveloper`
- JSON response `ApplicationWithEnvironments`
- Source `handlers/control_plane.rs → get_application`

### PATCH /v1/control/applications/:app_id

- Guard `AuthenticatedDeveloper`
- Json — `name?: String`, `status?: String`, `metadata?: serde_json::Value`
- JSON response `Application`
- Source `handlers/control_plane.rs → update_application`

### DELETE /v1/control/applications/:app_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → delete_application`

### GET /v1/control/applications/:app_id/environments/:env_kind

- Guard `AuthenticatedDeveloper`
- JSON response `ApplicationEnvironment`
- Source `handlers/control_plane.rs → get_environment`

### PATCH /v1/control/applications/:app_id/environments/:env_kind

- Guard `AuthenticatedDeveloper`
- Json — `enrollment_policy?: EnrollmentPolicy`, `session_ttl_secs?: i32`, `access_token_ttl_secs?: i32`, `require_email_verification?: bool`, `require_mfa?: bool`, `branding?: serde_json::Value`, `settings?: serde_json::Value`
- JSON response `ApplicationEnvironment`
- Source `handlers/control_plane.rs → update_environment`

### GET /v1/control/applications/:app_id/environments/:env_kind/credentials

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<CredentialSummary>`
- Source `handlers/control_plane.rs → list_credentials`

### GET /v1/control/applications/:app_id/environments/:env_kind/domains

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<ApplicationDomain>`
- Source `handlers/control_plane.rs → list_domains`

### POST /v1/control/applications/:app_id/environments/:env_kind/domains

- Guard `AuthenticatedDeveloper`
- Json — `domain: String`, `allowed_origins: Vec<String>`, `redirect_uris: Vec<String>`, `post_logout_redirect_uris: Vec<String>`
- Source `handlers/control_plane.rs → create_domain`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/domains/:domain_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_plane.rs → delete_domain`

### GET /v1/control/applications/:app_id/environments/:env_kind/webhooks

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<WebhookEndpointView>`
- Source `handlers/control_webhooks.rs → list_webhooks`

### POST /v1/control/applications/:app_id/environments/:env_kind/webhooks

- Guard `AuthenticatedDeveloper`
- Json — `url: String`, `description?: String`, `subscribed_events: Vec<String>`
- Source `handlers/control_webhooks.rs → create_webhook`

### PATCH /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id

- Guard `AuthenticatedDeveloper`
- Json — `url?: String`, `description?: String`, `subscribed_events?: Vec<String>`, `status?: String`
- JSON response `WebhookEndpointView`
- Source `handlers/control_webhooks.rs → update_webhook`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_webhooks.rs → delete_webhook`

### POST /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id/rotate-secret

- Guard `AuthenticatedDeveloper`
- Json — `grace_hours?: i64`
- JSON response `RotatedWebhookSecretResponse`
- Source `handlers/control_webhooks.rs → rotate_webhook_secret`

### POST /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id/test

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_webhooks.rs → test_webhook`

### GET /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id/deliveries

- Guard `AuthenticatedDeveloper`
- Query — `limit?: i64`
- JSON response `Vec<WebhookDeliveryRecord>`
- Source `handlers/control_webhooks.rs → list_deliveries`

### POST /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id/deliveries/:delivery_id/replay

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_webhooks.rs → replay_delivery`

### POST /v1/control/applications/:app_id/environments/:env_kind/webhooks/:endpoint_id/replay

- Guard `AuthenticatedDeveloper`
- Json — `from: DateTime<Utc>`, `to: DateTime<Utc>`, `event_types?: Vec<String>`
- Source `handlers/control_webhooks.rs → replay_range`

### GET /v1/control/applications/:app_id/environments/:env_kind/overview

- Guard `AuthenticatedDeveloper`
- JSON response `EnvironmentOverviewResponse`
- Source `handlers/control_ops.rs → get_overview`

### GET /v1/control/applications/:app_id/environments/:env_kind/analytics

- Guard `AuthenticatedDeveloper`
- Query — `window?: String`
- JSON response `EnvironmentAnalyticsResponse`
- Source `handlers/analytics.rs → get_analytics`

### POST /v1/control/applications/:app_id/environments/:env_kind/analytics/refresh

- Guard `AuthenticatedDeveloper`
- Query — `window?: String`
- JSON response `serde_json::Value`
- Source `handlers/analytics.rs → refresh_analytics`

### GET /v1/control/applications/:app_id/environments/:env_kind/oauth-providers

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<OAuthProviderConfigView>`
- Source `handlers/control_ops.rs → list_oauth_providers`

### PUT /v1/control/applications/:app_id/environments/:env_kind/oauth-providers/:provider

- Guard `AuthenticatedDeveloper`
- Json — `enabled: bool`, `use_platform_credentials: bool`, `client_id?: String`, `client_secret?: String`, `scopes?: Vec<String>`
- JSON response `OAuthProviderConfigView`
- Source `handlers/control_ops.rs → upsert_oauth_provider`

### GET /v1/control/applications/:app_id/environments/:env_kind/users

- Guard `AuthenticatedDeveloper`
- Query — `q?: String`, `status?: String`, `email_verified?: bool`, `role?: String`, `limit?: i64`, `offset?: i64`
- JSON response `PaginatedEnvironmentUsersResponse`
- Source `handlers/control_ops.rs → list_users`

### GET /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id

- Guard `AuthenticatedDeveloper`
- JSON response `EnvironmentUserDetailResponse`
- Source `handlers/control_ops.rs → get_user_detail`

### PATCH /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id/metadata

- Guard `AuthenticatedDeveloper`
- Json — `external_id?: Option<String>`, `public_metadata?: serde_json::Value`, `private_metadata?: serde_json::Value`
- JSON response `BackendUserSyncItem`
- Source `handlers/control_ops.rs → update_user_metadata`

### POST /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id/roles

- Guard `AuthenticatedDeveloper`
- Json — `role: String`, `action: String`
- JSON response `serde_json::Value`
- Source `handlers/control_ops.rs → update_user_role`

### POST /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id/suspend

- Guard `AuthenticatedDeveloper`
- Json — `reason?: String`
- JSON response `BackendUserSyncItem`
- Source `handlers/control_ops.rs → suspend_user`

### POST /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id/restore

- Guard `AuthenticatedDeveloper`
- JSON response `BackendUserSyncItem`
- Source `handlers/control_ops.rs → restore_user`

### POST /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id/password-reset

- Guard `AuthenticatedDeveloper`
- JSON response `serde_json::Value`
- Source `handlers/control_ops.rs → trigger_password_reset`

### POST /v1/control/applications/:app_id/environments/:env_kind/users/:app_user_id/sessions/revoke-all

- Guard `AuthenticatedDeveloper`
- JSON response `serde_json::Value`
- Source `handlers/control_ops.rs → revoke_all_user_sessions`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/sessions/:session_id

- Guard `AuthenticatedDeveloper`
- JSON response `BackendSessionStatusView`
- Source `handlers/control_ops.rs → revoke_session`

### GET /v1/control/applications/:app_id/environments/:env_kind/audit-logs

- Guard `AuthenticatedDeveloper`
- Query — `event?: String`, `actor_type?: String`, `resource_type?: String`, `q?: String`, `from?: DateTime<Utc>`, `to?: DateTime<Utc>`, `limit?: i64`, `offset?: i64`
- JSON response `PaginatedAuditLogsResponse`
- Source `handlers/control_ops.rs → list_audit_logs`

### GET /v1/control/applications/:app_id/environments/:env_kind/organizations

- Guard `AuthenticatedDeveloper`
- Query — `updated_since?: DateTime<Utc>`, `cursor?: String`, `q?: String`, `limit?: i64`
- JSON response `PaginatedOrganizationsResponse`
- Source `handlers/organizations.rs → control_list_organizations`

### POST /v1/control/applications/:app_id/environments/:env_kind/organizations

- Guard `AuthenticatedDeveloper`
- Json — `name: String`, `slug: String`, `logo_url?: String`, `metadata?: serde_json::Value`, `creator_app_user_id?: AppUserId`
- Source `handlers/organizations.rs → control_create_organization`

### GET /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id

- Guard `AuthenticatedDeveloper`
- JSON response `OrganizationView`
- Source `handlers/organizations.rs → control_get_organization`

### PATCH /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id

- Guard `AuthenticatedDeveloper`
- Json — `name?: String`, `slug?: String`, `logo_url?: Option<String>`, `status?: String`, `metadata?: serde_json::Value`
- JSON response `OrganizationView`
- Source `handlers/organizations.rs → control_update_organization`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/organizations.rs → control_delete_organization`

### GET /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/members

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<OrganizationMemberView>`
- Source `handlers/organizations.rs → control_list_org_members`

### POST /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/members

- Guard `AuthenticatedDeveloper`
- Json — `application_user_id: AppUserId`, `role_slug?: String`
- Source `handlers/organizations.rs → control_add_org_member`

### PATCH /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/members/:member_id

- Guard `AuthenticatedDeveloper`
- Json — `role_slug: String`
- JSON response `OrganizationMemberView`
- Source `handlers/organizations.rs → control_update_org_member_role`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/members/:member_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/organizations.rs → control_remove_org_member`

### GET /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/invitations

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<OrganizationInvitationView>`
- Source `handlers/organizations.rs → control_list_org_invitations`

### POST /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/invitations

- Guard `AuthenticatedDeveloper`
- Json — `email: String`, `role_slug?: String`, `expires_in_days?: i64`
- Source `handlers/organizations.rs → control_create_org_invitation`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/organizations/:org_id/invitations/:invitation_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/organizations.rs → control_revoke_org_invitation`

### GET /v1/control/applications/:app_id/environments/:env_kind/permissions

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<EnvironmentPermissionView>`
- Source `handlers/organizations.rs → control_list_permissions`

### POST /v1/control/applications/:app_id/environments/:env_kind/permissions

- Guard `AuthenticatedDeveloper`
- Json — `slug: String`, `description?: String`
- Source `handlers/organizations.rs → control_create_permission`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/permissions/:permission_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/organizations.rs → control_delete_permission`

### GET /v1/control/applications/:app_id/environments/:env_kind/roles

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<EnvironmentRoleView>`
- Source `handlers/organizations.rs → control_list_roles`

### POST /v1/control/applications/:app_id/environments/:env_kind/roles

- Guard `AuthenticatedDeveloper`
- Json — `slug: String`, `name: String`, `scope: String`, `description?: String`, `permissions: Vec<String>`
- Source `handlers/organizations.rs → control_create_role`

### PATCH /v1/control/applications/:app_id/environments/:env_kind/roles/:role_id

- Guard `AuthenticatedDeveloper`
- Json — `name?: String`, `description?: String`, `permissions?: Vec<String>`
- JSON response `EnvironmentRoleView`
- Source `handlers/organizations.rs → control_update_role`

### DELETE /v1/control/applications/:app_id/environments/:env_kind/roles/:role_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/organizations.rs → control_delete_role`

### GET /v1/control/workspaces/:workspace_id/members

- Guard `AuthenticatedDeveloper`
- JSON response `Vec<WorkspaceMemberView>`
- Source `handlers/control_ops.rs → list_workspace_members`

### POST /v1/control/workspaces/:workspace_id/members

- Guard `AuthenticatedDeveloper`
- Json — `email: String`, `role: String`
- Source `handlers/control_ops.rs → add_workspace_member`

### PATCH /v1/control/workspaces/:workspace_id/members/:member_id

- Guard `AuthenticatedDeveloper`
- Json — `role: String`
- JSON response `WorkspaceMemberView`
- Source `handlers/control_ops.rs → update_workspace_member_role`

### DELETE /v1/control/workspaces/:workspace_id/members/:member_id

- Guard `AuthenticatedDeveloper`
- Source `handlers/control_ops.rs → remove_workspace_member`

## Classic authentication

### POST /auth/forgot-password

- Json — `email: String`
- JSON response `ForgotPasswordResponse`
- Source `handlers/password_reset.rs → forgot_password`

### POST /auth/reset-password

- Json — `token: String`, `new_password: String`
- JSON response `ResetPasswordResponse`
- Source `handlers/password_reset.rs → reset_password`

### POST /auth/verify-code

- Json — `code: String`
- JSON response `VerifyEmailResponse`
- Source `handlers/verify_email.rs → verify_code`

### POST /auth/register/verify

- Json — `email: String`, `code: String`
- Source `handlers/register.rs → verify_register_otp`

### POST /auth/register/resend-otp

- Json — `email: String`
- JSON response `MessageResponse`
- Source `handlers/register.rs → resend_register_otp`

### GET /auth/csrf

- Source `handlers/csrf.rs → csrf_token`

### POST /auth/register

- Json — `email: String`, `password: String`, `display_name: String`
- Source `handlers/register.rs → register`

### POST /auth/login

- Json — `email: String`, `password: String`, `second_factor_code?: String`
- Source `handlers/login.rs → login`

### POST /auth/refresh

- Json — `refresh_token?: String`
- Source `handlers/refresh.rs → refresh`

### POST /auth/logout

- Source `handlers/logout.rs → logout`

### GET /auth/verify-email

- Query — `token: String`
- JSON response `VerifyEmailResponse`
- Source `handlers/verify_email.rs → verify_email`

### POST /auth/verify-email

- Json — `token: String`
- JSON response `VerifyEmailResponse`
- Source `handlers/verify_email.rs → verify_email_post`

### GET /auth/me

- Guard `AuthenticatedUser`
- JSON response `UserProfile`
- Source `handlers/users.rs → get_me`

### GET /auth/oidc/:provider

- JSON response `serde_json::Value`
- Source `handlers/oidc.rs → oidc_url`

### POST /auth/oidc/:provider/callback

- Json — `Value`
- Source `handlers/oidc.rs → oidc_callback`

## Classic users

### GET /users/me

- Guard `AuthenticatedUser`
- Permission `ProfileRead`
- JSON response `UserProfile`
- Source `handlers/users.rs → get_me`

### PUT /users/profile

- Guard `AuthenticatedUser`
- Permission `ProfileWrite`
- Json — `display_name: String`, `avatar_url?: String`
- JSON response `UserProfile`
- Source `handlers/users.rs → update_profile`

### GET /users

- Guard `AuthenticatedUser`
- Permission `UsersRead`
- Query — `limit?: i64`, `offset?: i64`
- JSON response `Vec<UserProfile>`
- Source `handlers/users.rs → list_users`

### DELETE /users/:id

- Guard `AuthenticatedUser`
- Permission `UsersDelete`
- Source `handlers/users.rs → delete_user`

## Classic security

### DELETE /users/security/totp

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → disable_totp`

### POST /users/security/backup-codes/generate

- Guard `AuthenticatedUser`
- JSON response `BackupCodesResponse`
- Source `handlers/account_security.rs → generate_backup_codes`

### POST /users/security/step-up

- Guard `AuthenticatedUser`
- Json — `password?: String`, `totp_code?: String`, `backup_code?: String`
- JSON response `StepUpTokenResponse`
- Source `handlers/account_security.rs → authenticate_step_up`

### POST /users/security/sessions/revoke-others

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → revoke_other_sessions`

### GET /users/security/summary

- Guard `AuthenticatedUser`
- JSON response `SecuritySummaryResponse`
- Source `handlers/account_security.rs → get_security_summary`

### GET /users/security/settings

- Guard `AuthenticatedUser`
- JSON response `UserSecuritySettings`
- Source `handlers/account_security.rs → get_security_settings`

### PUT /users/security/settings

- Guard `AuthenticatedUser`
- Json — `recovery_email?: String`, `recovery_phone?: String`, `security_notifications_enabled?: bool`, `notify_new_login?: bool`, `notify_suspicious_activity?: bool`, `notify_security_changes?: bool`
- JSON response `UserSecuritySettings`
- Source `handlers/account_security.rs → update_security_settings`

### POST /users/security/totp/enroll

- Guard `AuthenticatedUser`
- JSON response `TotpEnrollResponse`
- Source `handlers/account_security.rs → enroll_totp`

### POST /users/security/totp/confirm

- Guard `AuthenticatedUser`
- Json — `code: String`
- JSON response `serde_json::Value`
- Source `handlers/account_security.rs → confirm_totp`

### GET /users/security/passkeys/options

- Guard `AuthenticatedUser`
- JSON response `PasskeyRegistrationOptions`
- Source `handlers/account_security.rs → get_passkey_registration_options`

### GET /users/security/passkeys

- Guard `AuthenticatedUser`
- JSON response `Vec<PasskeyInfo>`
- Source `handlers/account_security.rs → list_passkeys`

### POST /users/security/passkeys

- Guard `AuthenticatedUser`
- Json — `credential_id: String`, `public_key_spki: String`, `name: String`, `client_data_json?: String`
- JSON response `PasskeyInfo`
- Source `handlers/account_security.rs → register_passkey`

### DELETE /users/security/passkeys/:id

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → delete_passkey`

### GET /users/security/backup-codes/status

- Guard `AuthenticatedUser`
- JSON response `serde_json::Value`
- Source `handlers/account_security.rs → get_backup_codes_status`

### POST /users/security/backup-codes/verify

- Guard `AuthenticatedUser`
- Json — `code: String`
- JSON response `serde_json::Value`
- Source `handlers/account_security.rs → verify_backup_code`

### GET /users/security/devices

- Guard `AuthenticatedUser`
- JSON response `Vec<DeviceInfo>`
- Source `handlers/account_security.rs → list_devices`

### POST /users/security/devices/:id/trust

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → trust_device`

### DELETE /users/security/devices/:id/trust

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → untrust_device`

### DELETE /users/security/devices/:id

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → remove_device`

### GET /users/security/alerts

- Guard `AuthenticatedUser`
- JSON response `Vec<SecurityAlertInfo>`
- Source `handlers/account_security.rs → list_security_alerts`

### POST /users/security/alerts/:id/resolve

- Guard `AuthenticatedUser`
- Source `handlers/account_security.rs → resolve_security_alert`

### GET /users/security/threat-intel

- Guard `AuthenticatedUser`
- JSON response `ThreatIntelligenceReport`
- Source `handlers/account_security.rs → get_threat_intelligence`

### GET /users/security/login-history

- Guard `AuthenticatedUser`
- Query — `limit?: i64`
- JSON response `Vec<LoginHistoryEntry>`
- Source `handlers/account_security.rs → get_login_history`

### GET /users/security/recovery

- Guard `AuthenticatedUser`
- Permission `ProfileRead`
- JSON response `AccountRecoveryStatus`
- Source `handlers/account_security.rs → get_recovery_status`

## Classic sessions

### GET /sessions

- Guard `AuthenticatedUser`
- Permission `SessionsRead`
- JSON response `Vec<SessionResponse>`
- Source `handlers/sessions.rs → list_sessions`

### DELETE /sessions/:id

- Guard `AuthenticatedUser`
- Permission `SessionsDelete`
- Source `handlers/sessions.rs → revoke_session`
