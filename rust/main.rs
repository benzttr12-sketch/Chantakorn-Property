use axum::ServiceExt;
use chantakorn::{app, Context};
use std::{env, net::SocketAddr};
use tower_http::normalize_path::NormalizePath;

#[tokio::main]
async fn main() {
    let addr: SocketAddr = env::var("BIND")
        .unwrap_or_else(|_| "127.0.0.1:3000".into())
        .parse()
        .expect("BIND");
    let state = Context::new(
        &env::var("DATABASE_PATH").unwrap_or_else(|_| "chantakorn.sqlite3".into()),
        env::var("SITE_ORIGIN").unwrap_or_else(|_| format!("http://{addr}")),
        env::var("CATALOG").unwrap_or_else(|_| "cloudflare".into()),
    );
    if env::args().nth(1).as_deref() == Some("init-admin") {
        chantakorn::auth::bootstrap(&state)
            .await
            .expect("Admin initialization failed");
        return;
    }
    let listener = tokio::net::TcpListener::bind(addr).await.expect("listen");
    println!("Chantakorn Property on {addr}");
    let service = NormalizePath::trim_trailing_slash(app(state));
    axum::serve(
        listener,
        ServiceExt::<axum::extract::Request>::into_make_service_with_connect_info::<SocketAddr>(
            service,
        ),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await
    .expect("serve");
}
