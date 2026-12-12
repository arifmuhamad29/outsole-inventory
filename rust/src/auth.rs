use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::engine::general_purpose::{URL_SAFE, URL_SAFE_NO_PAD};
use base64::Engine as _;
use chrono::Utc;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::Sha256;

use crate::state::AppState;

type HmacSha256 = Hmac<Sha256>;

const MAX_CLOCK_SKEW_SECONDS: i64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InternalActor {
    pub id: String,
    pub username: String,
    pub name: String,
    pub role: String,
    #[serde(default)]
    pub permissions: Vec<String>,
}

impl InternalActor {
    pub fn is_super_admin(&self) -> bool {
        self.role == "SUPER_ADMIN"
    }

    pub fn has_permission(&self, perm: &str) -> bool {
        self.is_super_admin() || self.permissions.iter().any(|p| p == perm)
    }

    pub fn has_any_permission(&self, perms: &[&str]) -> bool {
        self.is_super_admin() || perms.iter().any(|p| self.has_permission(p))
    }
}

/// Sign `<timestamp>.<actor_b64>` with HMAC-SHA256 hex digest.
pub fn sign_internal_payload(secret: &str, timestamp: i64, actor_b64: &str) -> String {
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts keys of any size");
    mac.update(format!("{timestamp}.{actor_b64}").as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

/// Verify internal Next.js -> Rust HMAC-SHA256 headers with anti-replay timestamp check.
pub fn verify_internal_headers(
    secret: &str,
    actor_b64: &str,
    ts_str: &str,
    sig_hex: &str,
    now_ts: i64,
) -> Result<InternalActor, String> {
    if secret.trim().is_empty() {
        return Err("RUST_INTERNAL_SECRET is not configured".to_string());
    }

    let timestamp: i64 = ts_str
        .trim()
        .parse()
        .map_err(|_| "Invalid x-internal-timestamp header".to_string())?;

    if (now_ts - timestamp).abs() > MAX_CLOCK_SKEW_SECONDS {
        return Err("Internal auth signature expired".to_string());
    }

    let provided_sig =
        hex::decode(sig_hex.trim()).map_err(|_| "Invalid hex signature".to_string())?;

    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|_| "Invalid secret key".to_string())?;
    mac.update(format!("{}.{actor_b64}", ts_str.trim()).as_bytes());
    mac.verify_slice(&provided_sig)
        .map_err(|_| "Invalid internal auth signature".to_string())?;

    let decoded = URL_SAFE_NO_PAD
        .decode(actor_b64.trim())
        .or_else(|_| URL_SAFE.decode(actor_b64.trim()))
        .map_err(|_| "Invalid base64url x-internal-actor header".to_string())?;

    serde_json::from_slice::<InternalActor>(&decoded)
        .map_err(|_| "Invalid JSON payload in x-internal-actor".to_string())
}

pub struct AuthRejection(String);

impl IntoResponse for AuthRejection {
    fn into_response(self) -> Response {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "success": false,
                "message": self.0
            })),
        )
            .into_response()
    }
}

impl FromRequestParts<AppState> for InternalActor {
    type Rejection = AuthRejection;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header_str = |name: &str| -> Result<&str, AuthRejection> {
            parts
                .headers
                .get(name)
                .ok_or_else(|| AuthRejection(format!("Missing {name} header")))?
                .to_str()
                .map_err(|_| AuthRejection(format!("Non-UTF8 {name} header")))
        };

        let actor_b64 = header_str("x-internal-actor")?;
        let ts_str = header_str("x-internal-timestamp")?;
        let sig_hex = header_str("x-internal-signature")?;

        verify_internal_headers(
            &state.internal_secret,
            actor_b64,
            ts_str,
            sig_hex,
            Utc::now().timestamp(),
        )
        .map_err(AuthRejection)
    }
}

#[cfg(test)]
mod tests {
    use super::{sign_internal_payload, verify_internal_headers, InternalActor};
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use base64::Engine as _;

    fn sample_actor() -> InternalActor {
        InternalActor {
            id: "user-1".to_string(),
            username: "puri".to_string(),
            name: "Puri".to_string(),
            role: "OPERATOR".to_string(),
            permissions: vec!["VIEW_REPORTS".to_string(), "VIEW_LAB_TEST".to_string()],
        }
    }

    #[test]
    fn verifies_valid_hmac_signature() {
        let secret = "test-secret-key-123";
        let actor = sample_actor();
        let actor_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&actor).unwrap());
        let ts = 1_796_700_000_i64;
        let sig = sign_internal_payload(secret, ts, &actor_b64);

        let verified = verify_internal_headers(secret, &actor_b64, &ts.to_string(), &sig, ts + 5)
            .expect("signature should verify");
        assert_eq!(verified, actor);
        assert!(verified.has_permission("VIEW_REPORTS"));
        assert!(!verified.has_permission("MANAGE_USERS"));
        assert!(verified.has_any_permission(&["MANAGE_USERS", "VIEW_LAB_TEST"]));
    }

    #[test]
    fn rejects_invalid_or_tampered_signature() {
        let secret = "test-secret-key-123";
        let actor = sample_actor();
        let actor_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&actor).unwrap());
        let ts = 1_796_700_000_i64;
        let sig = sign_internal_payload(secret, ts, &actor_b64);

        assert!(verify_internal_headers(secret, &actor_b64, &ts.to_string(), "deadbeef", ts).is_err());

        let tampered_actor = InternalActor {
            role: "SUPER_ADMIN".to_string(),
            ..actor
        };
        let tampered_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&tampered_actor).unwrap());
        assert!(
            verify_internal_headers(secret, &tampered_b64, &ts.to_string(), &sig, ts).is_err()
        );
    }

    #[test]
    fn rejects_expired_timestamp() {
        let secret = "test-secret-key-123";
        let actor_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&sample_actor()).unwrap());
        let ts = 1_796_700_000_i64;
        let sig = sign_internal_payload(secret, ts, &actor_b64);

        let res = verify_internal_headers(secret, &actor_b64, &ts.to_string(), &sig, ts + 61);
        assert!(res.is_err());
    }

    #[test]
    fn super_admin_bypasses_permission_checks() {
        let admin = InternalActor {
            role: "SUPER_ADMIN".to_string(),
            permissions: vec![],
            ..sample_actor()
        };
        assert!(admin.is_super_admin());
        assert!(admin.has_permission("ANY_PERMISSION"));
    }
}

