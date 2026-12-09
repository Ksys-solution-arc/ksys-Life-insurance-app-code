mod store;
mod templates;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::HashMap, sync::Arc};
use store::Store;
use templates::{Channel, Template};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendRequest {
    customer_id: String,
    recipient: String,
    channels: Vec<Channel>,
    template: Template,
    #[serde(default)]
    variables: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Delivery {
    channel: Channel,
    status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    id: String,
    customer_id: String,
    recipient: String,
    template: Template,
    message: String,
    deliveries: Vec<Delivery>,
    created_at: DateTime<Utc>,
}

type Shared = Arc<Store>;

fn store_error(e: store::StoreError) -> Response {
    eprintln!("store error: {e}");
    error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "STORE_ERROR",
        "could not read or save notifications",
    )
}

fn error(status: StatusCode, code: &str, message: impl Into<String>) -> Response {
    (
        status,
        Json(json!({ "error": code, "message": message.into() })),
    )
        .into_response()
}

/// Stand-in for real providers (SES/SMTP, an SMS gateway, WhatsApp Business API, FCM).
async fn dispatch(channel: Channel, recipient: &str, message: &str) -> Delivery {
    println!("[{channel:?}] -> {recipient}: {message}");
    Delivery {
        channel,
        status: "SENT".into(),
    }
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({ "status": "UP", "service": "notification-service" }))
}

async fn send(State(state): State<Shared>, Json(req): Json<SendRequest>) -> Response {
    if req.channels.is_empty() {
        return error(
            StatusCode::BAD_REQUEST,
            "VALIDATION_FAILED",
            "at least one channel is required",
        );
    }
    let message = match req.template.render(&req.variables) {
        Ok(m) => m,
        Err(missing) => {
            return error(
                StatusCode::BAD_REQUEST,
                "VALIDATION_FAILED",
                format!("missing template variables: {}", missing.join(", ")),
            )
        }
    };

    // Fan out to every channel concurrently.
    let tasks: Vec<_> = req
        .channels
        .iter()
        .map(|&ch| {
            let (r, m) = (req.recipient.clone(), message.clone());
            tokio::spawn(async move { dispatch(ch, &r, &m).await })
        })
        .collect();
    let mut deliveries = Vec::with_capacity(tasks.len());
    for (task, &ch) in tasks.into_iter().zip(req.channels.iter()) {
        deliveries.push(task.await.unwrap_or(Delivery {
            channel: ch,
            status: "FAILED".into(),
        }));
    }

    let id = match state.next_id().await {
        Ok(id) => id,
        Err(e) => return store_error(e),
    };
    let n = Notification {
        id,
        customer_id: req.customer_id,
        recipient: req.recipient,
        template: req.template,
        message,
        deliveries,
        created_at: Utc::now(),
    };
    if let Err(e) = state.insert(&n).await {
        return store_error(e);
    }
    (StatusCode::CREATED, Json(n)).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListQuery {
    customer_id: Option<String>,
}

async fn list(State(state): State<Shared>, Query(q): Query<ListQuery>) -> Response {
    match state.list(q.customer_id.as_deref()).await {
        Ok(list) => Json(list).into_response(),
        Err(e) => store_error(e),
    }
}

async fn get_one(State(state): State<Shared>, Path(id): Path<String>) -> Response {
    match state.get(&id).await {
        Ok(Some(n)) => Json(n).into_response(),
        Ok(None) => error(
            StatusCode::NOT_FOUND,
            "NOT_FOUND",
            format!("Notification {id} not found"),
        ),
        Err(e) => store_error(e),
    }
}

pub fn app(store: Store) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/api/notifications", post(send).get(list))
        .route("/api/notifications/:id", get(get_one))
        .with_state(Arc::new(store))
}

#[tokio::main]
async fn main() {
    let port = std::env::var("PORT").unwrap_or_else(|_| "8086".into());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .unwrap();
    let store = match std::env::var("DATABASE_URL") {
        Ok(url) => {
            let s = Store::postgres(&url).await.expect("notification database");
            println!("storage: PostgreSQL (notification_db)");
            s
        }
        Err(_) => {
            println!("storage: in-memory (set DATABASE_URL to use PostgreSQL)");
            Store::memory()
        }
    };
    println!("notification-service listening on {port}");
    axum::serve(listener, app(store)).await.unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    /// notification_db when TEST_DATABASE_URL is set, memory otherwise.
    async fn test_app() -> Router {
        match std::env::var("TEST_DATABASE_URL") {
            Ok(url) => app(Store::postgres(&url).await.unwrap()),
            Err(_) => app(Store::memory()),
        }
    }

    async fn call(router: Router, req: Request<Body>) -> (StatusCode, serde_json::Value) {
        let resp = router.oneshot(req).await.unwrap();
        let status = resp.status();
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap())
    }

    fn post(body: serde_json::Value) -> Request<Body> {
        Request::post("/api/notifications")
            .header("content-type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap()
    }

    #[tokio::test]
    async fn sends_on_every_channel_and_reads_back() {
        let router = test_app().await;
        let (status, body) = call(
            router.clone(),
            post(json!({
                "customerId": "CUS-1", "recipient": "+919876543210",
                "channels": ["SMS", "WHATSAPP"], "template": "PAYMENT_RECEIVED",
                "variables": {"name":"Asha","policyId":"POL-1","amount":"1250","paymentId":"PAY-1"}
            })),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(body["deliveries"].as_array().unwrap().len(), 2);
        assert!(body["message"].as_str().unwrap().contains("PAY-1"));

        let id = body["id"].as_str().unwrap();
        let uri = format!("/api/notifications/{id}");
        let (status, again) = call(
            router,
            Request::get(uri.as_str()).body(Body::empty()).unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(again["template"], "PAYMENT_RECEIVED");
        assert_eq!(again["deliveries"][1]["channel"], "WHATSAPP");
    }

    #[tokio::test]
    async fn rejects_missing_variables() {
        let (status, body) = call(
            test_app().await,
            post(json!({
                "customerId": "CUS-1", "recipient": "a@b.com",
                "channels": ["EMAIL"], "template": "POLICY_ISSUED", "variables": {}
            })),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], "VALIDATION_FAILED");
    }

    #[tokio::test]
    async fn unknown_id_is_404() {
        let (status, _) = call(
            test_app().await,
            Request::get("/api/notifications/NTF-1")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
}
