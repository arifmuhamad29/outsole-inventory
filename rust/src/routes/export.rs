use axum::extract::{Path, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::{DateTime, NaiveDateTime, SecondsFormat, Utc};
use serde_json::json;
use sqlx::FromRow;

use crate::auth::InternalActor;
use crate::state::AppState;

#[derive(Debug, FromRow)]
struct InventoryExportRow {
    id: String,
    #[sqlx(rename = "qrCode")]
    qr_code: String,
    model: String,
    color: String,
    size: String,
    stock: i32,
    #[sqlx(rename = "updatedAt")]
    updated_at: NaiveDateTime,
}

#[derive(Debug, FromRow)]
struct TransactionExportRow {
    id: String,
    #[sqlx(rename = "createdAt")]
    created_at: NaiveDateTime,
    #[sqlx(rename = "txType")]
    tx_type: String,
    #[sqlx(rename = "userEmail")]
    user_email: Option<String>,
    #[sqlx(rename = "outsoleModel")]
    outsole_model: String,
    #[sqlx(rename = "outsoleSize")]
    outsole_size: String,
    qty: i32,
    notes: Option<String>,
}

#[derive(Debug, FromRow)]
struct AuditExportRow {
    id: String,
    #[sqlx(rename = "createdAt")]
    created_at: NaiveDateTime,
    #[sqlx(rename = "userEmail")]
    user_email: Option<String>,
    action: String,
    #[sqlx(rename = "entityName")]
    entity_name: String,
    #[sqlx(rename = "entityId")]
    entity_id: String,
}

pub fn format_prisma_utc(dt: NaiveDateTime) -> String {
    DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc)
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn csv_field_escape(value: &str) -> String {
    value.replace('"', "\"\"")
}

fn format_inventory_csv(rows: &[InventoryExportRow]) -> String {
    let mut lines = Vec::with_capacity(rows.len() + 1);
    lines.push("ID,QR_CODE,MODEL,COLOR,SIZE,STOCK,UPDATED_AT".to_string());
    for row in rows {
        lines.push(format!(
            "\"{}\",\"{}\",\"{}\",\"{}\",{},{},\"{}\"",
            csv_field_escape(&row.id),
            csv_field_escape(&row.qr_code),
            csv_field_escape(&row.model),
            csv_field_escape(&row.color),
            row.size,
            row.stock,
            format_prisma_utc(row.updated_at),
        ));
    }
    lines.join("\n")
}

fn format_transactions_csv(rows: &[TransactionExportRow]) -> String {
    let mut lines = Vec::with_capacity(rows.len() + 1);
    lines.push("ID,DATE,TYPE,USER,OUTSOLE_MODEL,OUTSOLE_SIZE,QTY,NOTES".to_string());
    for row in rows {
        let email = row.user_email.as_deref().unwrap_or("null");
        let notes = row.notes.as_deref().unwrap_or("");
        lines.push(format!(
            "\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",{},{},\"{}\"",
            csv_field_escape(&row.id),
            format_prisma_utc(row.created_at),
            csv_field_escape(&row.tx_type),
            csv_field_escape(email),
            csv_field_escape(&row.outsole_model),
            row.outsole_size,
            row.qty,
            csv_field_escape(notes),
        ));
    }
    lines.join("\n")
}

fn format_audit_csv(rows: &[AuditExportRow]) -> String {
    let mut lines = Vec::with_capacity(rows.len() + 1);
    lines.push("ID,DATE,USER,ACTION,ENTITY,ENTITY_ID".to_string());
    for row in rows {
        let email = row.user_email.as_deref().unwrap_or("null");
        lines.push(format!(
            "\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\"",
            csv_field_escape(&row.id),
            format_prisma_utc(row.created_at),
            csv_field_escape(email),
            csv_field_escape(&row.action),
            csv_field_escape(&row.entity_name),
            csv_field_escape(&row.entity_id),
        ));
    }
    lines.join("\n")
}

pub async fn export_csv(
    State(state): State<AppState>,
    actor: InternalActor,
    Path(export_type): Path<String>,
) -> Response {
    if !actor.has_permission("VIEW_REPORTS") {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "success": false,
                "message": "Akses ditolak: Anda tidak memiliki izin VIEW_REPORTS."
            })),
        )
            .into_response();
    }

    let csv_result: Result<String, sqlx::Error> = match export_type.as_str() {
        "inventory" => sqlx::query_as::<_, InventoryExportRow>(
            r#"SELECT "id", "qrCode", "model", "color", "size", "stock", "updatedAt"
               FROM "Outsole"
               WHERE "isActive" = true"#,
        )
        .fetch_all(&state.db)
        .await
        .map(|rows| format_inventory_csv(&rows)),
        "transactions" => sqlx::query_as::<_, TransactionExportRow>(
            r#"SELECT t."id", t."createdAt", t."type"::text AS "txType",
                      u."email" AS "userEmail", o."model" AS "outsoleModel",
                      o."size" AS "outsoleSize", t."qty", t."notes"
               FROM "Transaction" t
               JOIN "Outsole" o ON o."id" = t."outsoleId"
               JOIN "User" u ON u."id" = t."userId""#,
        )
        .fetch_all(&state.db)
        .await
        .map(|rows| format_transactions_csv(&rows)),
        "audit" => sqlx::query_as::<_, AuditExportRow>(
            r#"SELECT a."id", a."createdAt", u."email" AS "userEmail",
                      a."action"::text AS "action", a."entityName", a."entityId"
               FROM "AuditLog" a
               JOIN "User" u ON u."id" = a."userId""#,
        )
        .fetch_all(&state.db)
        .await
        .map(|rows| format_audit_csv(&rows)),
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "success": false,
                    "message": "Invalid export type"
                })),
            )
                .into_response();
        }
    };

    match csv_result {
        Ok(csv_body) => {
            let date_stamp = Utc::now().format("%Y-%m-%d").to_string();
            let filename = format!("{export_type}_export_{date_stamp}.csv");
            let mut resp = (StatusCode::OK, csv_body).into_response();
            let headers = resp.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/csv"));
            if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            {
                headers.insert(header::CONTENT_DISPOSITION, disp);
            }
            headers.insert(
                header::HeaderName::from_static("x-backend-engine"),
                HeaderValue::from_static("rust-axum"),
            );
            resp
        }
        Err(err) => {
            tracing::error!("Rust CSV export error ({export_type}): {err}");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({
                    "success": false,
                    "message": "Error generating export"
                })),
            )
                .into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        format_audit_csv, format_inventory_csv, format_prisma_utc, format_transactions_csv,
        AuditExportRow, InventoryExportRow, TransactionExportRow,
    };
    use chrono::NaiveDate;

    fn sample_dt() -> chrono::NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, 12)
            .unwrap()
            .and_hms_milli_opt(15, 30, 45, 123)
            .unwrap()
    }

    #[test]
    fn formats_prisma_utc_like_js_to_iso_string() {
        assert_eq!(format_prisma_utc(sample_dt()), "2026-12-12T15:30:45.123Z");
    }

    #[test]
    fn formats_inventory_csv_matching_nextjs_route() {
        let rows = vec![InventoryExportRow {
            id: "inv-1".to_string(),
            qr_code: "QR-001".to_string(),
            model: "GRANDCOURT".to_string(),
            color: "WHITE".to_string(),
            size: "8T".to_string(),
            stock: 12,
            updated_at: sample_dt(),
        }];
        let csv = format_inventory_csv(&rows);
        assert_eq!(
            csv,
            "ID,QR_CODE,MODEL,COLOR,SIZE,STOCK,UPDATED_AT\n\"inv-1\",\"QR-001\",\"GRANDCOURT\",\"WHITE\",8T,12,\"2026-12-12T15:30:45.123Z\""
        );
    }

    #[test]
    fn formats_transactions_csv_with_optional_fields() {
        let rows = vec![TransactionExportRow {
            id: "tx-1".to_string(),
            created_at: sample_dt(),
            tx_type: "INBOUND".to_string(),
            user_email: None,
            outsole_model: "SAMBA".to_string(),
            outsole_size: "9".to_string(),
            qty: 5,
            notes: Some("Batch \"A\"".to_string()),
        }];
        let csv = format_transactions_csv(&rows);
        assert_eq!(
            csv,
            "ID,DATE,TYPE,USER,OUTSOLE_MODEL,OUTSOLE_SIZE,QTY,NOTES\n\"tx-1\",\"2026-12-12T15:30:45.123Z\",\"INBOUND\",\"null\",\"SAMBA\",9,5,\"Batch \"\"A\"\"\""
        );
    }

    #[test]
    fn formats_audit_csv_matching_nextjs_route() {
        let rows = vec![AuditExportRow {
            id: "aud-1".to_string(),
            created_at: sample_dt(),
            user_email: Some("admin@example.com".to_string()),
            action: "STOCK_IN".to_string(),
            entity_name: "Outsole".to_string(),
            entity_id: "inv-1".to_string(),
        }];
        let csv = format_audit_csv(&rows);
        assert_eq!(
            csv,
            "ID,DATE,USER,ACTION,ENTITY,ENTITY_ID\n\"aud-1\",\"2026-12-12T15:30:45.123Z\",\"admin@example.com\",\"STOCK_IN\",\"Outsole\",\"inv-1\""
        );
    }
}

