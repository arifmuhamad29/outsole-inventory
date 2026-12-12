pub mod auth;
pub mod db;
pub mod routes;
pub mod state;

use axum::routing::get;
use axum::Router;
use state::AppState;

/// Load database pool and HMAC secret from environment variables.
pub fn create_state_from_env() -> Result<AppState, String> {
    let database_url = std::env::var("RUST_DATABASE_URL")
        .or_else(|_| std::env::var("DATABASE_URL"))
        .map_err(|_| "Missing RUST_DATABASE_URL or DATABASE_URL".to_string())?;

    let internal_secret = std::env::var("RUST_INTERNAL_SECRET")
        .or_else(|_| std::env::var("AUTH_SECRET"))
        .map_err(|_| "Missing RUST_INTERNAL_SECRET or AUTH_SECRET".to_string())?;

    let environment = std::env::var("VERCEL_ENV").unwrap_or_else(|_| "local".to_string());

    let db = db::create_pg_pool(&database_url)
        .map_err(|err| format!("Failed to initialize Postgres pool: {err}"))?;

    Ok(AppState {
        db,
        internal_secret,
        environment,
    })
}

/// Build the unified Axum router used by both local server and Vercel serverless binary.
pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/rust", get(routes::health::health_check))
        .route("/api/rust/health", get(routes::health::health_check))
        .route("/api/rust/whoami", get(routes::health::whoami))
        .route("/api/rust/export/{export_type}", get(routes::export::export_csv))
        .with_state(state)
}

