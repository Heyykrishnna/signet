use std::sync::OnceLock;
use std::time::Duration;

use lettre::message::{header::ContentType, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use serde_json::json;
use tracing::{error, info, warn};

use crate::config::AppConfig;
use crate::errors::AppError;

#[derive(Debug, Clone)]
pub struct EmailBrand {
    pub app_name: String,
    pub primary_color: String,
    pub support_email: Option<String>,
}

impl EmailBrand {
    pub fn from_environment_branding(branding: &serde_json::Value, fallback_name: &str) -> Self {
        let app_name = branding
            .get("app_name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(fallback_name)
            .to_string();
        let primary_color = branding
            .get("primary_color")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|color| valid_hex_color(color))
            .unwrap_or("#e6f18c")
            .to_string();
        let support_email = branding
            .get("support_email")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        Self {
            app_name,
            primary_color,
            support_email,
        }
    }
}

pub async fn send_branded_otp_email(
    config: &AppConfig,
    brand: &EmailBrand,
    to_email: &str,
    to_name: &str,
    otp: &str,
    expires_in_secs: u64,
) -> Result<(), AppError> {
    if !email_delivery_configured(config) {
        warn!("Email transport not configured; skipping verification email dispatch");
        return Ok(());
    }

    let from_header = if config.smtp_from.contains('<') {
        config.smtp_from.clone()
    } else {
        format!("{} <{}>", brand.app_name, config.smtp_from)
    };
    let to_header = if to_name.trim().is_empty() {
        to_email.to_string()
    } else {
        format!("{} <{}>", to_name.trim(), to_email)
    };
    let (text_body, html_body) = render_verification_email(brand, otp, expires_in_secs);

    dispatch_email(
        config,
        &brand.app_name,
        from_header,
        to_header,
        to_email,
        "Your email verification code".to_string(),
        text_body,
        html_body,
    )
    .await
}

fn valid_hex_color(color: &str) -> bool {
    color.strip_prefix('#').is_some_and(|hex| {
        matches!(hex.len(), 3 | 6) && hex.bytes().all(|digit| digit.is_ascii_hexdigit())
    })
}

fn render_verification_email(
    brand: &EmailBrand,
    code: &str,
    expires_in_secs: u64,
) -> (String, String) {
    let (amount, unit) = if expires_in_secs.is_multiple_of(60) {
        (expires_in_secs / 60, "minute")
    } else {
        (expires_in_secs, "second")
    };
    let plural = if amount == 1 { "" } else { "s" };
    let expiry = format!("This code expires in {amount} {unit}{plural}.");

    let support = brand
        .support_email
        .as_deref()
        .filter(|email| email.parse::<lettre::Address>().is_ok());
    let support_text = support
        .map(|email| format!("Need help? Contact {email}.\n\n"))
        .unwrap_or_default();
    let support_html = support.and_then(|email| email.rsplit_once('@').map(|(local, domain)| {
        let address = escape_html(email);
        let target = format!("{}@{}", urlencoding::encode(local), urlencoding::encode(domain));
        format!(r#"<p style="margin: 12px 0 0; color: #a3a89a;">Need help? Contact <a href="mailto:{target}" style="color: #e6f18c;">{address}</a>.</p>"#)
    })).unwrap_or_default();
    let text = format!(
        "{}\n\nVerify your email address\n\nEnter this code in the verification screen to continue: {code}\n\n{expiry}\n\nIf you didn’t request this code, you can ignore this email.\n\n{support_text}The {} team",
        brand.app_name, brand.app_name
    );

    let name = escape_html(&brand.app_name);
    let code = escape_html(code);
    let accent = if valid_hex_color(&brand.primary_color) {
        &brand.primary_color
    } else {
        "#e6f18c"
    };
    let html = format!(
        r##"<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>Verify your email address</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&amp;family=Manrope:wght@700&amp;display=swap">
</head>
<body style="margin: 0; padding: 0; background: #0c0d0b; color: #f5f6f0; font-family: 'Inter', Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#0c0d0b">
    <tr><td align="center" style="padding: 36px 16px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#161814" style="max-width: 560px; border: 1px solid #373d31; border-top: 3px solid {accent}; border-radius: 16px;">
        <tr><td style="padding: 36px 24px;">
          <p style="margin: 0; color: #e6f18c; text-align: center; font-family: 'Manrope', Arial, sans-serif; font-size: 34px; font-weight: 700; letter-spacing: -1px; overflow-wrap: anywhere;">{name}</p>
          <h1 style="margin: 20px 0 0; color: #f5f6f0; text-align: center; font-family: 'Manrope', Arial, sans-serif; font-size: 24px; line-height: 1.25;">Verify your email address</h1>
          <p style="margin: 28px 0 20px; color: #a3a89a; font-size: 16px; line-height: 1.5;">Enter this code in the verification screen to continue.</p>
          <p style="margin: 0 0 10px; color: #f5f6f0; font-size: 14px; font-weight: bold;">Your verification code</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eef6bd" style="border-radius: 10px;">
            <tr><td align="center" dir="ltr" style="padding: 16px 8px; color: #11130d; font-family: 'Courier New', monospace; font-size: 32px; font-weight: bold; line-height: 1.2; letter-spacing: 0.14em;">{code}</td></tr>
          </table>
          <p style="margin: 10px 0 0; color: #a3a89a; font-size: 14px; text-align: center;">{expiry}</p>
          <div style="margin-top: 28px; border-top: 1px solid #373d31; padding-top: 18px; font-size: 14px; line-height: 1.5;">
            <p style="margin: 0; color: #a3a89a;">If you didn’t request this code, you can ignore this email.</p>
            {support_html}
          </div>
          <p style="margin: 28px 0 0; color: #e6f18c; text-align: center; font-weight: bold; overflow-wrap: anywhere;">The {name} team</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"##
    );
    (text, html)
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub async fn send_organization_invitation_email(
    config: &AppConfig,
    brand: &EmailBrand,
    to_email: &str,
    org_name: &str,
    role_slug: &str,
    invitation_token: &str,
) -> Result<(), AppError> {
    if !email_delivery_configured(config) {
        warn!(
            to = to_email,
            org = org_name,
            "Email transport not configured; skipping organization invitation email dispatch"
        );
        return Ok(());
    }

    let from_header = if config.smtp_from.contains('<') {
        config.smtp_from.clone()
    } else {
        format!("{} <{}>", brand.app_name, config.smtp_from)
    };
    let subject = format!("You have been invited to join {}", org_name);
    let accept_url = format!(
        "{}/portal/login?invitation_token={}",
        config.issuer_url.trim_end_matches('/'),
        invitation_token
    );
    let safe_org = escape_html(org_name);
    let safe_role = escape_html(role_slug);
    let safe_brand = escape_html(&brand.app_name);
    let safe_token = escape_html(invitation_token);
    let safe_url = escape_html(&accept_url);

    let text_body = format!(
        "You have been invited to join {} on {} with the role {}.\n\nAccept your invitation: {}\n\nInvitation token: {}\n\nThis invitation is single-use and expires automatically.",
        org_name, brand.app_name, role_slug, accept_url, invitation_token
    );
    let html_body = format!(
        "<!DOCTYPE html><html><body style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0b0c0e;color:#f3f4f6;padding:32px;\"><div style=\"max-width:520px;margin:0 auto;background:#15171b;border:1px solid #23262e;border-radius:8px;padding:32px;\"><p style=\"color:#9ca3af;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 12px;\">{safe_brand}</p><h2 style=\"color:#ffffff;margin:0 0 12px;font-size:20px;\">Join {safe_org}</h2><p style=\"color:#d1d5db;font-size:14px;line-height:1.5;margin:0 0 20px;\">You have been invited to join <strong>{safe_org}</strong> with role <code>{safe_role}</code>.</p><a href=\"{safe_url}\" style=\"display:inline-block;background:#ffffff;color:#0b0c0e;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:6px;font-size:14px;\">Accept Invitation</a><p style=\"color:#9ca3af;font-size:12px;margin:24px 0 6px;\">Or use your one-time invitation token:</p><div style=\"font-family:monospace;font-size:12px;background:#0b0c0e;border:1px solid #23262e;padding:10px 12px;border-radius:6px;word-break:break-all;color:#f3f4f6;\">{safe_token}</div></div></body></html>"
    );

    dispatch_email(
        config,
        &brand.app_name,
        from_header,
        to_email.to_string(),
        to_email,
        subject,
        text_body,
        html_body,
    )
    .await
}

pub async fn send_branded_password_reset_email(
    config: &AppConfig,
    brand: &EmailBrand,
    to_email: &str,
    to_name: &str,
    reset_token: &str,
) -> Result<(), AppError> {
    if !email_delivery_configured(config) {
        warn!(
            to = to_email,
            brand = %brand.app_name,
            "Email transport not configured; skipping branded password reset email dispatch"
        );
        return Ok(());
    }

    let from_header = if config.smtp_from.contains('<') {
        config.smtp_from.clone()
    } else {
        format!("{} <{}>", brand.app_name, config.smtp_from)
    };
    let to_header = if to_name.trim().is_empty() {
        to_email.to_string()
    } else {
        format!("{} <{}>", to_name.trim(), to_email)
    };
    let base_origin = config
        .cors_origins
        .first()
        .cloned()
        .unwrap_or_else(|| "http://localhost:3000".to_string());
    let reset_url = format!("{}/reset-password?token={}", base_origin, reset_token);
    let subject = format!("{} - Password Reset Request", brand.app_name);
    let text_body = format!(
        "Hello {},\n\nUse the link below to reset your {} password:\n\n{}\n\nThis link expires in 15 minutes.",
        if to_name.trim().is_empty() {
            "there"
        } else {
            to_name.trim()
        },
        brand.app_name,
        reset_url
    );
    let html_body = format!(
        "<!DOCTYPE html><html><body style=\"font-family:sans-serif;background:#0a0a14;color:#f1f5f9;padding:32px;\"><div style=\"max-width:520px;margin:0 auto;background:#121226;border-radius:12px;padding:32px;text-align:center;\"><h2 style=\"color:{};margin-top:0;\">{}</h2><p>Reset your password using the button below:</p><a href=\"{}\" style=\"display:inline-block;background:{};color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;\">Reset Password</a><p style=\"color:#94a3b8;font-size:13px;margin-top:20px;\">This link expires in 15 minutes.</p></div></body></html>",
        brand.primary_color, brand.app_name, reset_url, brand.primary_color
    );

    dispatch_email(
        config,
        &brand.app_name,
        from_header,
        to_header,
        to_email,
        subject,
        text_body,
        html_body,
    )
    .await
}

pub async fn send_registration_otp(
    config: &AppConfig,
    to_email: &str,
    to_name: &str,
    otp: &str,
) -> Result<(), AppError> {
    let brand = EmailBrand {
        app_name: "Signet".to_string(),
        primary_color: "#e6f18c".to_string(),
        support_email: None,
    };
    send_branded_otp_email(
        config,
        &brand,
        to_email,
        to_name,
        otp,
        config.verification_code_expiry_secs,
    )
    .await
}

pub async fn send_password_reset_email(
    config: &AppConfig,
    to_email: &str,
    to_name: &str,
    reset_token: &str,
) -> Result<(), AppError> {
    if !email_delivery_configured(config) {
        warn!(
            to = to_email,
            "Email transport not configured; skipping password reset email dispatch"
        );
        return Ok(());
    }

    let from_header = if config.smtp_from.contains('<') {
        config.smtp_from.clone()
    } else {
        format!("{} <{}>", config.smtp_from_name, config.smtp_from)
    };

    let to_header = if to_name.trim().is_empty() {
        to_email.to_string()
    } else {
        format!("{} <{}>", to_name.trim(), to_email)
    };

    let base_origin = config
        .cors_origins
        .first()
        .cloned()
        .unwrap_or_else(|| "http://localhost:3000".to_string());
    let reset_url = format!("{}/reset-password?token={}", base_origin, reset_token);

    let subject = "Password Reset Request".to_string();

    let text_body = format!(
        "Hello {},\n\nWe received a request to reset your password. Use the link below to set a new password:\n\n{}\n\nThis link will expire in 15 minutes.\n\nIf you did not request a password reset, you can safely ignore this email.",
        if to_name.trim().is_empty() { "there" } else { to_name.trim() },
        reset_url
    );

    let html_body = format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your Password</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0a0a14; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0a0a14; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 520px; background-color: #121226; border: 1px solid rgba(139, 92, 246, 0.25); border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);">
          <tr>
            <td style="padding: 32px 32px 24px 32px; text-align: center; background: linear-gradient(180deg, rgba(139, 92, 246, 0.12) 0%, transparent 100%);">
              <div style="display: inline-block; font-size: 24px; font-weight: 700; color: #a78bfa; letter-spacing: -0.5px;">
                SecureAuth
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 32px 32px 32px; text-align: center;">
              <h1 style="margin: 0 0 12px 0; font-size: 22px; font-weight: 700; color: #ffffff; letter-spacing: -0.5px;">
                Reset Your Password
              </h1>
              <p style="margin: 0 0 28px 0; font-size: 15px; line-height: 1.5; color: #94a3b8;">
                Click the button below to reset your password. This link is valid for 15 minutes.
              </p>
              <div style="margin: 0 auto 28px auto;">
                <a href="{}" style="display: inline-block; background-color: #8b5cf6; color: #ffffff; font-weight: 600; text-decoration: none; padding: 14px 28px; border-radius: 8px;">
                  Reset Password
                </a>
              </div>
              <p style="margin: 0; font-size: 13px; color: #64748b;">
                If you did not request this password reset, please ignore this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"#,
        reset_url
    );

    dispatch_email(
        config,
        &config.smtp_from_name,
        from_header,
        to_header,
        to_email,
        subject,
        text_body,
        html_body,
    )
    .await
}

pub fn smtp_configured(config: &AppConfig) -> bool {
    config
        .smtp_host
        .as_deref()
        .is_some_and(|host| !host.trim().is_empty())
}

pub fn email_delivery_configured(config: &AppConfig) -> bool {
    config
        .resend_api_key
        .as_deref()
        .is_some_and(|key| !key.trim().is_empty())
        || config
            .brevo_api_key
            .as_deref()
            .is_some_and(|key| !key.trim().is_empty())
        || smtp_configured(config)
}

pub async fn send_developer_verification_email(
    config: &AppConfig,
    recipient: &str,
    display_name: &str,
    otp: &str,
    expires_in_secs: u64,
) -> Result<(), AppError> {
    if !email_delivery_configured(config) {
        let is_prod = std::env::var("APP_ENV")
            .is_ok_and(|value| value.trim().eq_ignore_ascii_case("production"));
        if is_prod {
            return Err(AppError::Validation(
                "Verification email delivery is unavailable".to_string(),
            ));
        }
        warn!("Email transport not configured; skipping developer verification email dispatch");
        return Ok(());
    }

    let brand = EmailBrand {
        app_name: config.smtp_from_name.clone(),
        primary_color: "#e6f18c".to_string(),
        support_email: None,
    };
    send_branded_otp_email(
        config,
        &brand,
        recipient,
        display_name,
        otp,
        expires_in_secs,
    )
    .await
}

pub async fn send_developer_recovery_email(
    config: &AppConfig,
    recipient: &str,
    link: &str,
    expiry_seconds: u64,
) -> Result<(), AppError> {
    let minutes = expiry_seconds / 60;
    let subject = "Reset your Signet developer password";
    let text = format!("Use this link within {minutes} minutes to reset your developer password. If you did not request a reset, you can ignore this message.\n\n{link}");
    let html = format!("<p>Use the link within {minutes} minutes to reset your developer password.</p><p><a href=\"{}\">Reset developer password</a></p><p>If you did not request a reset, you can ignore this message.</p>", escape_html(link));
    send_developer_email(config, recipient, subject, text, html).await
}

pub async fn send_developer_signin_email(
    config: &AppConfig,
    recipient: &str,
    suspicious: bool,
) -> Result<(), AppError> {
    let subject = if suspicious {
        "Unusual Signet developer sign-in"
    } else {
        "Signet developer sign-in"
    };
    let text = if suspicious {
        "An unusual sign-in was detected on your Signet developer account. Open the Developer Console directly and review Account Security. If you do not recognize the activity, end the session and update your password."
    } else {
        "A sign-in occurred on your Signet developer account. Open the Developer Console directly to review your active sessions in Account Security."
    };
    send_developer_email(
        config,
        recipient,
        subject,
        text.to_string(),
        format!("<p>{text}</p>"),
    )
    .await
}

async fn send_developer_email(
    config: &AppConfig,
    recipient: &str,
    subject: &str,
    text: String,
    html: String,
) -> Result<(), AppError> {
    if !email_delivery_configured(config) {
        return Err(AppError::EmailDelivery(
            "Developer email transport is unavailable".to_string(),
        ));
    }
    let sender = if config.smtp_from.contains('<') {
        config.smtp_from.clone()
    } else {
        format!("{} <{}>", config.smtp_from_name, config.smtp_from)
    };
    dispatch_email(
        config,
        &config.smtp_from_name,
        sender,
        recipient.to_string(),
        recipient,
        subject.to_string(),
        text,
        html,
    )
    .await
}

fn http_email_client() -> Result<&'static reqwest::Client, AppError> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    match CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .map_err(|err| err.to_string())
    }) {
        Ok(client) => Ok(client),
        Err(err) => Err(AppError::Internal(format!(
            "Failed to initialize HTTPS email client: {err}"
        ))),
    }
}

fn parse_name_and_email(header: &str, fallback_name: &str) -> (String, String) {
    let trimmed = header.trim();
    if let (Some(open), Some(close)) = (trimmed.rfind('<'), trimmed.rfind('>')) {
        if open < close {
            let name = trimmed[..open].trim().trim_matches('"').trim();
            let email = trimmed[open + 1..close].trim().to_string();
            return (
                if name.is_empty() {
                    fallback_name.to_string()
                } else {
                    name.to_string()
                },
                email,
            );
        }
    }
    (fallback_name.to_string(), trimmed.to_string())
}

#[allow(clippy::too_many_arguments)]
async fn dispatch_email(
    config: &AppConfig,
    fallback_sender_name: &str,
    from_header: String,
    to_header: String,
    to_email: &str,
    subject: String,
    text_body: String,
    html_body: String,
) -> Result<(), AppError> {
    if let Some(api_key) = config
        .resend_api_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        return send_via_resend(
            api_key,
            &from_header,
            to_email,
            &subject,
            &text_body,
            &html_body,
        )
        .await;
    }

    if let Some(api_key) = config
        .brevo_api_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        let (sender_name, sender_email) = parse_name_and_email(&from_header, fallback_sender_name);
        return send_via_brevo(
            api_key,
            &sender_name,
            &sender_email,
            to_email,
            &subject,
            &text_body,
            &html_body,
        )
        .await;
    }

    let Some(host) = config
        .smtp_host
        .as_deref()
        .map(str::trim)
        .filter(|host| !host.is_empty())
    else {
        return Err(AppError::EmailDelivery(
            "Verification email delivery is unavailable".to_string(),
        ));
    };

    send_smtp_message(
        config,
        host,
        from_header,
        to_header,
        to_email,
        subject,
        text_body,
        html_body,
    )
    .await
}

async fn send_via_resend(
    api_key: &str,
    from_header: &str,
    to_email: &str,
    subject: &str,
    text_body: &str,
    html_body: &str,
) -> Result<(), AppError> {
    let client = http_email_client()?;
    let response = client
        .post("https://api.resend.com/emails")
        .bearer_auth(api_key)
        .json(&json!({
            "from": from_header,
            "to": [to_email],
            "subject": subject,
            "text": text_body,
            "html": html_body,
        }))
        .send()
        .await
        .map_err(|err| {
            metrics::counter!("auth_email_delivery_total", "result" => "failure").increment(1);
            error!(error = %err, "Failed to reach Resend email API");
            AppError::EmailDelivery("Unable to reach email delivery provider".to_string())
        })?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        metrics::counter!("auth_email_delivery_total", "result" => "failure").increment(1);
        error!(status = %status, response = %body.chars().take(300).collect::<String>(), "Resend rejected email request");
        return Err(AppError::EmailDelivery(
            "Email provider rejected the verification email".to_string(),
        ));
    }

    metrics::counter!("auth_email_delivery_total", "result" => "success").increment(1);
    info!("Email dispatched via Resend HTTPS API");
    Ok(())
}

async fn send_via_brevo(
    api_key: &str,
    sender_name: &str,
    sender_email: &str,
    to_email: &str,
    subject: &str,
    text_body: &str,
    html_body: &str,
) -> Result<(), AppError> {
    let client = http_email_client()?;
    let response = client
        .post("https://api.brevo.com/v3/smtp/email")
        .header("api-key", api_key)
        .json(&json!({
            "sender": {
                "name": sender_name,
                "email": sender_email,
            },
            "to": [{ "email": to_email }],
            "subject": subject,
            "textContent": text_body,
            "htmlContent": html_body,
        }))
        .send()
        .await
        .map_err(|err| {
            metrics::counter!("auth_email_delivery_total", "result" => "failure").increment(1);
            error!(error = %err, "Failed to reach Brevo email API");
            AppError::EmailDelivery("Unable to reach email delivery provider".to_string())
        })?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        metrics::counter!("auth_email_delivery_total", "result" => "failure").increment(1);
        error!(status = %status, response = %body.chars().take(300).collect::<String>(), "Brevo rejected email request");
        return Err(AppError::EmailDelivery(
            "Email provider rejected the verification email".to_string(),
        ));
    }

    metrics::counter!("auth_email_delivery_total", "result" => "success").increment(1);
    info!("Email dispatched via Brevo HTTPS API");
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn send_smtp_message(
    config: &AppConfig,
    host: &str,
    from_header: String,
    to_header: String,
    to_email: &str,
    subject: String,
    text_body: String,
    html_body: String,
) -> Result<(), AppError> {
    static SMTP_PERMITS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(16);
    let _permit = SMTP_PERMITS.try_acquire().map_err(|_| {
        AppError::TooManyRequests("Email delivery capacity reached; retry shortly".to_string())
    })?;
    let clean_user = config.smtp_user.as_deref().map(|u| u.trim().to_string());

    let clean_pass = config
        .smtp_pass
        .as_deref()
        .map(|p| p.replace(' ', "").trim().to_string());

    let mut message_builder = Message::builder()
        .from(
            from_header
                .parse()
                .map_err(|e| AppError::Validation(format!("Invalid SMTP From header: {e}")))?,
        )
        .to(to_header
            .parse()
            .map_err(|e| AppError::Validation(format!("Invalid recipient email address: {e}")))?)
        .subject(subject);

    if let Some(user_addr) = &clean_user {
        if let (Ok(env_from), Ok(env_to)) = (user_addr.parse(), to_email.parse()) {
            if let Ok(envelope) = lettre::address::Envelope::new(Some(env_from), vec![env_to]) {
                message_builder = message_builder.envelope(envelope);
            }
        }
    }

    let email = message_builder
        .multipart(
            MultiPart::alternative()
                .singlepart(SinglePart::plain(text_body))
                .singlepart(
                    SinglePart::builder()
                        .header(ContentType::TEXT_HTML)
                        .body(html_body),
                ),
        )
        .map_err(|e| AppError::Internal(format!("Failed to construct email: {e}")))?;

    let mut transport_builder = if config.smtp_port == 465 {
        AsyncSmtpTransport::<Tokio1Executor>::relay(host)
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(host)
    }
    .map_err(|e| {
        error!(error = %e, host = %host, port = config.smtp_port, "Failed to create SMTP transport");
        AppError::EmailDelivery("Email transport configuration is invalid".to_string())
    })?
    .port(config.smtp_port)
    .timeout(Some(Duration::from_secs(8)));

    if let (Some(user), Some(pass)) = (clean_user, clean_pass) {
        transport_builder = transport_builder.credentials(Credentials::new(user, pass));
    }

    let transport = transport_builder.build();

    let result = tokio::time::timeout(Duration::from_secs(10), transport.send(email)).await;
    match result {
        Ok(Ok(_)) => {
            metrics::counter!("auth_email_delivery_total", "result" => "success").increment(1);
            info!("Email dispatched successfully via SMTP");
            Ok(())
        }
        Ok(Err(err)) => {
            metrics::counter!("auth_email_delivery_total", "result" => "failure").increment(1);
            error!(error = %err, host = %host, port = config.smtp_port, "Failed to send email via SMTP");
            Err(AppError::EmailDelivery(
                "Unable to send verification email via SMTP".to_string(),
            ))
        }
        Err(_) => {
            metrics::counter!("auth_email_delivery_total", "result" => "timeout").increment(1);
            error!(host = %host, port = config.smtp_port, "SMTP email delivery timed out");
            Err(AppError::EmailDelivery(
                "Verification email delivery timed out. Outbound SMTP ports may be blocked; configure BREVO_API_KEY or RESEND_API_KEY.".to_string(),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{parse_name_and_email, render_verification_email, EmailBrand};

    #[test]
    fn parses_sender_headers_with_fallback_name() {
        assert_eq!(
            parse_name_and_email("Signet Team <noreply@signet.dev>", "Signet"),
            ("Signet Team".to_string(), "noreply@signet.dev".to_string())
        );
        assert_eq!(
            parse_name_and_email("noreply@signet.dev", "Signet"),
            ("Signet".to_string(), "noreply@signet.dev".to_string())
        );
    }

    #[test]
    fn verification_email_uses_the_configured_expiry_and_escapes_branding() {
        let brand = EmailBrand::from_environment_branding(
            &serde_json::json!({
                "app_name": "Team <Example>",
                "primary_color": "#no",
                "support_email": "help@example.test",
            }),
            "Signet",
        );
        let (text, html) = render_verification_email(&brand, "650050", 900);
        for body in [&text, &html] {
            assert!(body.contains("650050"));
            assert!(body.contains("This code expires in 15 minutes."));
        }
        assert!(html.contains("Team &lt;Example&gt;"));
        assert!(!html.contains("Team <Example>"));
        assert!(html.contains("mailto:help@example.test"));
        assert!(html.contains("border-top: 3px solid #e6f18c"));
        assert!(html.contains("font-family: 'Manrope'"));
        assert!(html.contains("font-family: 'Inter'"));
    }

    #[test]
    fn email_delivery_configured_detects_https_or_smtp_transports() {
        let mut base = std::collections::HashMap::from([
            (
                "DATABASE_URL".to_string(),
                "postgres://u:p@localhost/db".to_string(),
            ),
            (
                "JWT_SECRET".to_string(),
                "0123456789abcdef0123456789abcdef".to_string(),
            ),
            (
                "SIGNING_KEY_KEK".to_string(),
                "abcdef0123456789abcdef0123456789".to_string(),
            ),
        ]);
        let unconfigured = crate::config::AppConfig::from_map(&base).unwrap();
        assert!(!super::email_delivery_configured(&unconfigured));

        base.insert("RESEND_API_KEY".to_string(), "re_test_key".to_string());
        let with_resend = crate::config::AppConfig::from_map(&base).unwrap();
        assert!(super::email_delivery_configured(&with_resend));

        base.remove("RESEND_API_KEY");
        base.insert("BREVO_API_KEY".to_string(), "xkeysib-test".to_string());
        let with_brevo = crate::config::AppConfig::from_map(&base).unwrap();
        assert!(super::email_delivery_configured(&with_brevo));

        base.remove("BREVO_API_KEY");
        base.insert("SMTP_HOST".to_string(), "smtp.gmail.com".to_string());
        let with_smtp = crate::config::AppConfig::from_map(&base).unwrap();
        assert!(super::email_delivery_configured(&with_smtp));
    }
}
