use super::{
    commit_tx, constant_time_str_eq, finish_login, generate_random_urlsafe, global_identity,
    hash_token, lock_login, redis_ephemeral, tenant_repo, user_repo, AppError, EnvironmentId,
    OidcTxRow, PgTx, PortalInteractionOutcome, Uuid,
};
use crate::repositories::db::begin_tx;
use crate::services::{
    account_security,
    social_oauth::{self, VerifiedSocialIdentity},
};
use crate::AppState;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct Attempt {
    provider: String,
    binding: String,
    client: String,
    subject: Option<String>,
    user_id: Option<Uuid>,
}

fn invalid() -> AppError {
    AppError::InvalidToken("Invalid or expired social sign-in".into())
}

fn callback_url(state: &AppState, provider: &str) -> String {
    format!(
        "{}/v1/client/auth/oauth/{provider}/callback",
        state.config.issuer_url.trim_end_matches('/')
    )
}

async fn require_enabled(
    tx: &mut PgTx<'_>,
    env: EnvironmentId,
    provider: &str,
) -> Result<(), AppError> {
    let enabled = sqlx::query_scalar::<_, bool>(
        "SELECT enabled FROM application_oauth_providers WHERE environment_id = $1 AND provider = $2 FOR SHARE"
    )
    .bind(env)
    .bind(provider)
    .fetch_optional(&mut **tx)
    .await?;
    if !matches!(provider, "github" | "google") || enabled != Some(true) {
        return Err(AppError::Forbidden("Sign-in provider unavailable".into()));
    }
    Ok(())
}

async fn save(tx: &mut PgTx<'_>, id: Uuid, attempt: &Attempt) -> Result<(), AppError> {
    sqlx::query("UPDATE authentication_transactions SET request_metadata = jsonb_set(request_metadata, '{social}', $2), updated_at = NOW() WHERE id = $1")
        .bind(id).bind(sqlx::types::Json(attempt)).execute(&mut **tx).await?;
    Ok(())
}

fn read(row: &OidcTxRow, binding: &str) -> Result<Attempt, AppError> {
    let attempt: Attempt =
        serde_json::from_value(row.request_metadata["social"].clone()).map_err(|_| invalid())?;
    if !constant_time_str_eq(&attempt.binding, binding) {
        return Err(invalid());
    }
    Ok(attempt)
}

pub async fn start(
    state: &AppState,
    id: Uuid,
    provider: &str,
    csrf: &str,
) -> Result<(String, String), AppError> {
    let mut tx = begin_tx(&state.db).await?;
    let (row, _) = lock_login(&mut tx, id, Some(csrf)).await?;
    require_enabled(&mut tx, row.environment_id, provider).await?;
    let creds = social_oauth::resolve_provider_credentials(
        &mut *tx,
        &state.config,
        row.environment_id,
        provider,
    )
    .await?;
    if creds.client_id.trim().is_empty() || creds.client_secret.trim().is_empty() {
        return Err(AppError::OidcError(
            "Provider credentials unavailable".into(),
        ));
    }
    let (verifier, challenge) = social_oauth::generate_pkce_s256_pair();
    let token = generate_random_urlsafe(32);
    let url = social_oauth::authorization_url(
        provider,
        &creds.client_id,
        &callback_url(state, provider),
        &token,
        &hash_token(&token),
        &challenge,
    )?;
    save(
        &mut tx,
        id,
        &Attempt {
            provider: provider.into(),
            binding: hash_token(&format!("start:{token}:{verifier}")),
            client: hash_token(&creds.client_id),
            subject: None,
            user_id: None,
        },
    )
    .await?;
    commit_tx(tx).await?;
    Ok((url, verifier))
}

pub struct BrowserLogin<'a> {
    pub id: Uuid,
    pub verifier: &'a str,
    pub user_agent: Option<&'a str>,
    pub ip: Option<&'a str>,
}

pub enum Callback {
    Cancelled,
    Factor,
    SignedIn(PortalInteractionOutcome, String),
}

pub async fn callback(
    state: &AppState,
    login: BrowserLogin<'_>,
    provider: &str,
    token: &str,
    code: Option<&str>,
    exchange: impl AsyncFnOnce(
        &str,
        &social_oauth::ResolvedOAuthProviderCredentials,
        &str,
        &str,
        &str,
        &str,
    ) -> Result<VerifiedSocialIdentity, AppError>,
) -> Result<Callback, AppError> {
    if token.len() != 43 || login.verifier.len() != 43 {
        return Err(invalid());
    }
    let mut tx = begin_tx(&state.db).await?;
    let (row, _) = lock_login(&mut tx, login.id, None).await?;
    let mut attempt = read(
        &row,
        &hash_token(&format!("start:{token}:{}", login.verifier)),
    )?;
    if attempt.provider != provider {
        return Err(invalid());
    }
    require_enabled(&mut tx, row.environment_id, provider).await?;
    let claim = generate_random_urlsafe(32);
    attempt.binding = claim.clone();
    save(&mut tx, login.id, &attempt).await?;
    commit_tx(tx).await?;
    let Some(code) = code.filter(|c| !c.is_empty()) else {
        return Ok(Callback::Cancelled);
    };
    let creds = social_oauth::resolve_provider_credentials(
        &state.db,
        &state.config,
        row.environment_id,
        provider,
    )
    .await?;
    if hash_token(&creds.client_id) != attempt.client {
        return Err(invalid());
    }
    let identity = exchange(
        provider,
        &creds,
        code,
        &callback_url(state, provider),
        login.verifier,
        &hash_token(token),
    )
    .await?;
    complete(state, login, &claim, identity).await
}

async fn complete(
    state: &AppState,
    login: BrowserLogin<'_>,
    claim: &str,
    identity: VerifiedSocialIdentity,
) -> Result<Callback, AppError> {
    let mut tx = begin_tx(&state.db).await?;
    let (row, meta) = lock_login(&mut tx, login.id, None).await?;
    let mut attempt = read(&row, claim)?;
    if identity.provider != attempt.provider
        || identity.provider_user_id.trim().is_empty()
        || !identity.email_verified
        || identity.email.trim().is_empty()
    {
        return Err(invalid());
    }
    require_enabled(&mut tx, row.environment_id, &identity.provider).await?;
    let env = tenant_repo::find_environment_by_id(&mut *tx, row.environment_id)
        .await?
        .ok_or_else(invalid)?;
    let user = if let Some(link) = global_identity::find_oauth_account(
        &mut *tx,
        &identity.provider,
        &identity.provider_user_id,
    )
    .await?
    {
        let user = user_repo::find_user_by_id(&state.db, link.user_id.into_inner())
            .await?
            .ok_or_else(invalid)?;
        if !user.is_active() {
            return Err(invalid());
        }
        if account_security::is_user_mfa_enabled(&state.db, user.id).await? {
            attempt.binding = hash_token(&format!("factor:{}", login.verifier));
            attempt.subject = Some(identity.provider_user_id);
            attempt.user_id = Some(user.id);
            save(&mut tx, login.id, &attempt).await?;
            commit_tx(tx).await?;
            return Ok(Callback::Factor);
        }
        user
    } else {
        let email = redis_ephemeral::normalize_email(&identity.email);
        if env.enrollment_policy == "invite_only"
            || env.require_mfa
            || global_identity::find_verified_email(&mut *tx, &email)
                .await?
                .is_some()
            || user_repo::find_user_by_email(&state.db, &email)
                .await?
                .is_some()
        {
            return Err(AppError::Forbidden(
                "Use your existing sign-in method or contact the application owner".into(),
            ));
        }
        social_oauth::create_social_user(&mut tx, &identity, email).await?
    };
    let (outcome, session) = finish_login(
        &state.db,
        &state.config,
        tx,
        row,
        meta,
        env,
        user,
        "oauth",
        None,
        login.user_agent,
        login.ip,
    )
    .await?;
    Ok(Callback::SignedIn(outcome, session))
}

pub async fn factor(
    state: &AppState,
    login: BrowserLogin<'_>,
    csrf: &str,
    code: &str,
) -> Result<(PortalInteractionOutcome, String), AppError> {
    let mut tx = begin_tx(&state.db).await?;
    let (row, meta) = lock_login(&mut tx, login.id, Some(csrf)).await?;
    let attempt = read(&row, &hash_token(&format!("factor:{}", login.verifier)))?;
    require_enabled(&mut tx, row.environment_id, &attempt.provider).await?;
    let subject = attempt.subject.as_deref().ok_or_else(invalid)?;
    let link = global_identity::find_oauth_account(&mut *tx, &attempt.provider, subject)
        .await?
        .ok_or_else(invalid)?;
    if Some(link.user_id.into_inner()) != attempt.user_id
        || !account_security::is_user_mfa_enabled(&state.db, link.user_id.into_inner()).await?
    {
        return Err(invalid());
    }
    let user = user_repo::find_user_by_id(&state.db, link.user_id.into_inner())
        .await?
        .ok_or_else(invalid)?;
    let env = tenant_repo::find_environment_by_id(&mut *tx, row.environment_id)
        .await?
        .ok_or_else(invalid)?;
    finish_login(
        &state.db,
        &state.config,
        tx,
        row,
        meta,
        env,
        user,
        "oauth",
        Some(code),
        login.user_agent,
        login.ip,
    )
    .await
}
