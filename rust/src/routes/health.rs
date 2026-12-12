use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde_json::json;
use std::time::Instant;

use crate::auth::InternalActor;
use crate::state::AppState;

pub async fn health_check(State(state): State<AppState>) -> impl IntoResponse {
    let started = Instant::now();
    let ping = sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await;
    let latency_ms = started.elapsed().as_millis() as u64;

    match ping {
        Ok(_) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "service": "outsole-rust-api",
                "runtime": "rust-axum",
                "version": env!("CARGO_PKG_VERSION"),
                "environment": state.environment,
                "db": {
                    "connected": true,
                    "latencyMs": latency_ms,
                    "error": null
                }
            })),
        ),
        Err(err) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "ok": false,
                "service": "outsole-rust-api",
                "runtime": "rust-axum",
                "version": env!("CARGO_PKG_VERSION"),
                "environment": state.environment,
                "db": {
                    "connected": false,
                    "latencyMs": latency_ms,
                    "error": err.to_string()
                }
            })),
        ),
    }
}

pub async fn whoami(actor: InternalActor) -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "actor": actor
        })),
    )
}

