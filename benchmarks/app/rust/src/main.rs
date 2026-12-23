// Dummy checkout service. Usage: PORT=8080 app <none|tracing>
// Every request gets a span bound to its trace id and logs one line with six
// fields; every 50th request also logs an error.
use axum::{extract::Query, http::header, response::IntoResponse, routing::get, Router};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::Instant;
use tracing::{error, info, info_span, Level};

static COUNT: AtomicU64 = AtomicU64::new(0);
static LOGGING: OnceLock<bool> = OnceLock::new();

#[derive(Deserialize)]
struct Params {
    user: Option<u64>,
}

#[derive(Serialize)]
struct Item {
    sku: String,
    qty: u64,
    price: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Order {
    order_id: String,
    user_id: u64,
    items: Vec<Item>,
    total: f64,
    currency: &'static str,
}

async fn checkout(Query(p): Query<Params>) -> impl IntoResponse {
    let start = Instant::now();
    let n = COUNT.fetch_add(1, Ordering::Relaxed) + 1;
    let user_id = p.user.unwrap_or(0);
    let mut items = Vec::with_capacity(5);
    let mut total = 0.0;
    for i in 0..5u64 {
        let price = 9.99 + i as f64;
        items.push(Item { sku: format!("sku-{}", (user_id * 7 + i) % 1000), qty: i + 1, price });
        total += price * (i + 1) as f64;
    }
    let body = serde_json::to_string(&Order {
        order_id: format!("ord-{n}"),
        user_id,
        items,
        total: (total * 100.0).round() / 100.0,
        currency: "USD",
    })
    .unwrap();

    if *LOGGING.get().unwrap() {
        let span = info_span!("request", service = "checkout", traceId = %format!("tr-{n}"));
        let _g = span.enter();
        if n % 50 == 0 {
            let err = std::io::Error::other("card declined");
            error!(error = %err, "payment retry");
        }
        let duration_ms = start.elapsed().as_nanos() as f64 / 1e6;
        info!(method = "GET", path = "/checkout", status = 200, durationMs = duration_ms, userId = user_id, items = 5, "request handled");
    }
    ([(header::CONTENT_TYPE, "application/json")], body)
}

#[tokio::main]
async fn main() {
    let logger = std::env::args().nth(1).unwrap();
    LOGGING.set(logger == "tracing").unwrap();
    if logger == "tracing" {
        tracing_subscriber::fmt()
            .json()
            .with_max_level(Level::INFO)
            .with_target(false)
            .with_span_list(false)
            .with_writer(std::io::stdout)
            .init();
    } else {
        assert_eq!(logger, "none", "unknown logger");
    }
    let app = Router::new().route("/checkout", get(checkout));
    let port = std::env::var("PORT").unwrap();
    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{port}")).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
