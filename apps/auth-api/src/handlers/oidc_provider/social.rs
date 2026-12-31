use super::{
    extract_user_agent, AppError, AppState, CookieJar, HeaderMap, Json, Path,
    PortalInteractionOutcome, Query, State, Uuid,
};
use crate::middleware::rate_limit::{extract_request_ip, ResolvedClientIp};
use crate::services::oidc_provider::{
    build_sso_session_cookie,
    social::{self, BrowserLogin, Callback},
    OIDC_TX_TTL_SECS,
};
use axum::response::{IntoResponse, Redirect, Response};
use axum_extra::extract::cookie::{Cookie, SameSite};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct Start {
    csrf_token: String,
}

#[derive(Serialize)]
pub struct Started {
    authorization_url: String,
}

#[derive(Deserialize)]
pub struct ProviderResponse {
    state: String,
    code: Option<String>,
    error: Option<String>,
}

#[derive(Deserialize)]
pub struct Factor {
    csrf_token: String,
    second_factor_code: String,
}

fn cookie_name(state: &AppState) -> &'static str {
    if state.config.cookie_secure {
        "__Host-portal_social"
    } else {
        "portal_social"
    }
}

fn cookie(state: &AppState, value: String) -> Cookie<'static> {
    let ttl = if value.is_empty() {
        0
    } else {
        OIDC_TX_TTL_SECS
    };
    Cookie::build((cookie_name(state), value))
        .path("/")
        .http_only(true)
        .secure(state.config.cookie_secure)
        .same_site(SameSite::Lax)
        .max_age(time::Duration::seconds(ttl))
        .build()
}

fn browser<'a>(state: &AppState, jar: &'a CookieJar) -> Result<(Uuid, &'a str), AppError> {
    let invalid = || AppError::InvalidToken("Restart social sign-in".into());
    let (id, verifier) = jar
        .get(cookie_name(state))
        .and_then(|c| c.value().split_once('.'))
        .ok_or_else(invalid)?;
    Ok((id.parse().map_err(|_| invalid())?, verifier))
}

pub async fn start(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((id, provider)): Path<(Uuid, String)>,
    Json(body): Json<Start>,
) -> Result<impl IntoResponse, AppError> {
    let (authorization_url, verifier) =
        social::start(&state, id, &provider, &body.csrf_token).await?;
    Ok((
        jar.add(cookie(&state, format!("{id}.{verifier}"))),
        [(axum::http::header::CACHE_CONTROL, "no-store")],
        Json(Started { authorization_url }),
    ))
}

pub async fn callback(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    resolved: Option<axum::Extension<ResolvedClientIp>>,
    Path(provider): Path<String>,
    Query(query): Query<ProviderResponse>,
) -> Response {
    let portal = state.config.portal_origin();
    let Ok((id, verifier)) = browser(&state, &jar) else {
        return Redirect::to(&format!("{portal}/portal/login")).into_response();
    };
    let ua = extract_user_agent(&headers);
    let ip = extract_request_ip(&headers, resolved.map(|value| value.0));
    let login = BrowserLogin {
        id,
        verifier,
        user_agent: ua.as_deref(),
        ip: ip.as_deref(),
    };
    let code = query.code.as_deref().filter(|_| query.error.is_none());
    let result = social::callback(
        &state,
        login,
        &provider,
        &query.state,
        code,
        crate::services::social_oauth::exchange_provider_code_with_creds,
    )
    .await;
    let retry = format!("{portal}/portal/login?tx={id}");
    let (jar, destination) = match result {
        Ok(Callback::SignedIn(outcome, session)) => {
            let destination = outcome
                .redirect_url
                .unwrap_or_else(|| format!("{portal}/portal/consent?tx={id}"));
            (
                jar.add(cookie(&state, String::new()))
                    .add(build_sso_session_cookie(&state.config, session)),
                destination,
            )
        }
        Ok(Callback::Factor) => (jar, format!("{retry}&social=factor")),
        Ok(Callback::Cancelled) => (
            jar.add(cookie(&state, String::new())),
            format!("{retry}&social=cancelled"),
        ),
        Err(_) => {
            tracing::warn!("Hosted social sign-in failed");
            (jar, format!("{retry}&social=failed"))
        }
    };
    (
        jar,
        [(axum::http::header::CACHE_CONTROL, "no-store")],
        Redirect::to(&destination),
    )
        .into_response()
}

pub async fn factor(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    resolved: Option<axum::Extension<ResolvedClientIp>>,
    Path(id): Path<Uuid>,
    Json(body): Json<Factor>,
) -> Result<(CookieJar, Json<PortalInteractionOutcome>), AppError> {
    let (bound_id, verifier) = browser(&state, &jar)?;
    if bound_id != id {
        return Err(AppError::InvalidToken("Restart social sign-in".into()));
    }
    let ua = extract_user_agent(&headers);
    let ip = extract_request_ip(&headers, resolved.map(|value| value.0));
    let login = BrowserLogin {
        id,
        verifier,
        user_agent: ua.as_deref(),
        ip: ip.as_deref(),
    };
    let (outcome, session) =
        social::factor(&state, login, &body.csrf_token, &body.second_factor_code).await?;
    Ok((
        jar.add(cookie(&state, String::new()))
            .add(build_sso_session_cookie(&state.config, session)),
        Json(outcome),
    ))
}
