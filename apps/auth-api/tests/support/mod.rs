use auth_api::config::AppConfig;
use auth_api::repositories::{redis_ephemeral, redis_keys};
use auth_api::services::tokens::hash_token;
use deadpool_redis::{Config as RedisConfig, Runtime as RedisRuntime};

#[allow(dead_code)]
pub async fn set_pending_developer_otp_for_test(redis_url: &str, email: &str, otp: &str) {
    let pool = RedisConfig::from_url(redis_url)
        .create_pool(Some(RedisRuntime::Tokio1))
        .expect("create test redis pool");
    let mut pending = redis_ephemeral::get_pending_developer_registration(&pool, email)
        .await
        .expect("read pending developer registration")
        .expect("pending developer registration must exist in redis");
    pending.code_hash = hash_token(otp);
    pending.attempts = 0;
    redis_ephemeral::store_pending_developer_registration(&pool, &pending, 900)
        .await
        .expect("overwrite pending developer otp");
    let mut conn = pool.get().await.expect("get redis conn");
    let cooldown_key = redis_keys::global_dev_pending_resend_cooldown_key(
        &redis_ephemeral::normalize_email(email),
    );
    let _: Result<(), _> = redis::cmd("DEL")
        .arg(&cooldown_key)
        .query_async(&mut conn)
        .await;
}

pub fn test_config(cookie_secure: bool) -> AppConfig {
    AppConfig {
        host: "127.0.0.1".to_string(),
        port: 8080,
        database_url: "postgres://localhost:5432/unused".to_string(),
        db_max_connections: 5,
        redis_url: "redis://127.0.0.1:6379".to_string(),
        jwt_secret: uuid::Uuid::new_v4().to_string(),
        issuer_url: "https://auth.dradix.test".to_string(),
        signing_key_kek: uuid::Uuid::new_v4().to_string(),
        signing_key_kek_version: "v1".to_string(),
        jwt_access_expiry_secs: 900,
        jwt_refresh_expiry_secs: 604_800,
        login_max_attempts: 5,
        login_lockout_duration_secs: 900,
        verification_code_expiry_secs: 900,
        password_reset_expiry_secs: 900,
        google_client_id: None,
        google_client_secret: None,
        google_redirect_uri: None,
        github_client_id: None,
        github_client_secret: None,
        github_redirect_uri: None,
        cors_origins: vec!["https://app.dradix.test".to_string()],
        cookie_secure,
        cookie_domain: None,
        otel_exporter_otlp_endpoint: "http://127.0.0.1:4317".to_string(),
        otel_service_name: "auth-api-asvs-test".to_string(),
        otel_service_version: "0.1.0".to_string(),
        smtp_host: None,
        smtp_port: 587,
        smtp_user: None,
        smtp_pass: None,
        smtp_from: "Dradix <noreply@dradix.test>".to_string(),
        smtp_from_name: "Dradix".to_string(),
        resend_api_key: None,
        brevo_api_key: None,
    }
}
