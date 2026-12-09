//! Where sent notifications are kept: PostgreSQL (notification_db) when DATABASE_URL is
//! set, memory otherwise (tests, quick local runs).

use crate::templates::Template;
use crate::{Delivery, Notification};
use sqlx::{postgres::PgPoolOptions, PgPool, Row};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    RwLock,
};
use std::time::Duration;

const SCHEMA: [&str; 3] = [
    "CREATE SEQUENCE IF NOT EXISTS notification_seq START 800001",
    "CREATE TABLE IF NOT EXISTS notifications (
        id          TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        recipient   TEXT NOT NULL,
        template    TEXT NOT NULL,
        message     TEXT NOT NULL,
        deliveries  JSONB NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL
    )",
    "CREATE INDEX IF NOT EXISTS notifications_customer_id_idx ON notifications (customer_id)",
];

pub enum Store {
    Memory {
        sent: RwLock<Vec<Notification>>,
        seq: AtomicU64,
    },
    Postgres(PgPool),
}

pub type StoreError = Box<dyn std::error::Error + Send + Sync>;

impl Store {
    pub fn memory() -> Self {
        Store::Memory {
            sent: RwLock::new(Vec::new()),
            seq: AtomicU64::new(800_001),
        }
    }

    pub async fn postgres(url: &str) -> Result<Self, StoreError> {
        let mut last_err = None;
        for _ in 0..30 {
            match PgPoolOptions::new().max_connections(10).connect(url).await {
                Ok(pool) => {
                    for stmt in SCHEMA {
                        sqlx::query(stmt).execute(&pool).await?;
                    }
                    return Ok(Store::Postgres(pool));
                }
                Err(e) => {
                    last_err = Some(e);
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            }
        }
        Err(format!("cannot connect to notification database: {:?}", last_err).into())
    }

    pub async fn next_id(&self) -> Result<String, StoreError> {
        match self {
            Store::Memory { seq, .. } => Ok(format!("NTF-{}", seq.fetch_add(1, Ordering::Relaxed))),
            Store::Postgres(pool) => {
                let n: i64 = sqlx::query_scalar("SELECT nextval('notification_seq')")
                    .fetch_one(pool)
                    .await?;
                Ok(format!("NTF-{n}"))
            }
        }
    }

    pub async fn insert(&self, n: &Notification) -> Result<(), StoreError> {
        match self {
            Store::Memory { sent, .. } => {
                sent.write().unwrap().push(n.clone());
                Ok(())
            }
            Store::Postgres(pool) => {
                sqlx::query(
                    "INSERT INTO notifications (id, customer_id, recipient, template, message, deliveries, created_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)",
                )
                .bind(&n.id)
                .bind(&n.customer_id)
                .bind(&n.recipient)
                .bind(template_name(n.template))
                .bind(&n.message)
                .bind(serde_json::to_value(&n.deliveries)?)
                .bind(n.created_at)
                .execute(pool)
                .await?;
                Ok(())
            }
        }
    }

    pub async fn list(&self, customer_id: Option<&str>) -> Result<Vec<Notification>, StoreError> {
        match self {
            Store::Memory { sent, .. } => Ok(sent
                .read()
                .unwrap()
                .iter()
                .filter(|n| customer_id.is_none_or(|c| n.customer_id == c))
                .cloned()
                .collect()),
            Store::Postgres(pool) => {
                let rows = sqlx::query(
                    "SELECT * FROM notifications WHERE $1::text IS NULL OR customer_id = $1 ORDER BY created_at",
                )
                .bind(customer_id)
                .fetch_all(pool)
                .await?;
                rows.iter().map(from_row).collect()
            }
        }
    }

    pub async fn get(&self, id: &str) -> Result<Option<Notification>, StoreError> {
        match self {
            Store::Memory { sent, .. } => {
                Ok(sent.read().unwrap().iter().find(|n| n.id == id).cloned())
            }
            Store::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM notifications WHERE id = $1")
                    .bind(id)
                    .fetch_optional(pool)
                    .await?;
                row.as_ref().map(from_row).transpose()
            }
        }
    }
}

fn template_name(t: Template) -> String {
    serde_json::to_value(t)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_default()
}

fn from_row(r: &sqlx::postgres::PgRow) -> Result<Notification, StoreError> {
    let template: String = r.try_get("template")?;
    let deliveries: serde_json::Value = r.try_get("deliveries")?;
    Ok(Notification {
        id: r.try_get("id")?,
        customer_id: r.try_get("customer_id")?,
        recipient: r.try_get("recipient")?,
        template: serde_json::from_value(serde_json::Value::String(template))?,
        message: r.try_get("message")?,
        deliveries: serde_json::from_value::<Vec<Delivery>>(deliveries)?,
        created_at: r.try_get("created_at")?,
    })
}
