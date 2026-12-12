use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::PgPool;
use std::str::FromStr;
use std::time::Duration;

const PRISMA_ONLY_PARAMS: &[&str] = &[
    "pgbouncer",
    "schema",
    "connection_limit",
    "pool_timeout",
    "connect_timeout",
];

/// Strip Prisma-specific query string parameters (e.g. `pgbouncer=true`, `schema=public`)
/// that `sqlx` / `PgConnectOptions` rejects or does not recognize.
pub fn sanitize_postgres_url(raw: &str) -> String {
    let trimmed = raw.trim();
    let Some((base, query)) = trimmed.split_once('?') else {
        return trimmed.to_string();
    };

    let kept: Vec<&str> = query
        .split('&')
        .filter(|part| {
            if part.is_empty() {
                return false;
            }
            let key = part.split_once('=').map(|(k, _)| k).unwrap_or(part);
            !PRISMA_ONLY_PARAMS
                .iter()
                .any(|blocked| blocked.eq_ignore_ascii_case(key))
        })
        .collect();

    if kept.is_empty() {
        base.to_string()
    } else {
        format!("{base}?{}", kept.join("&"))
    }
}

/// Create a lazy PostgreSQL connection pool safe for Supabase PgBouncer poolers
/// and serverless runtimes (`statement_cache_capacity(0)` + bounded `max_connections`).
pub fn create_pg_pool(database_url: &str) -> Result<PgPool, sqlx::Error> {
    let clean_url = sanitize_postgres_url(database_url);
    let opts = PgConnectOptions::from_str(&clean_url)?.statement_cache_capacity(0);

    Ok(PgPoolOptions::new()
        .max_connections(3)
        .acquire_timeout(Duration::from_secs(10))
        .connect_lazy_with(opts))
}

#[cfg(test)]
mod tests {
    use super::sanitize_postgres_url;

    #[test]
    fn strips_prisma_query_params_and_preserves_sslmode() {
        let input = "postgresql://user:pass@host:5432/postgres?pgbouncer=true&schema=public&sslmode=require&connection_limit=5";
        assert_eq!(
            sanitize_postgres_url(input),
            "postgresql://user:pass@host:5432/postgres?sslmode=require"
        );
    }

    #[test]
    fn removes_query_mark_when_only_prisma_params_present() {
        let input = "postgresql://user:pass@host:5432/postgres?pgbouncer=true&schema=public";
        assert_eq!(
            sanitize_postgres_url(input),
            "postgresql://user:pass@host:5432/postgres"
        );
    }

    #[test]
    fn keeps_url_without_query_unchanged() {
        let input = "postgresql://user:pass@host:5432/postgres";
        assert_eq!(sanitize_postgres_url(input), input);
    }
}

