//! This binary never opens a production database or reads external account credentials.
use axum::ServiceExt;
use std::{env, net::SocketAddr};
use tower_http::normalize_path::NormalizePath;

#[tokio::main]
async fn main() {
    let mode = env::args().nth(1);
    let preview = mode.as_deref() == Some("--catalog-preview");
    let bind = if preview {
        assert_eq!(env::var("VERCEL_ENV").as_deref(), Ok("preview"));
        let port = env::var("PORT").unwrap_or_else(|_| "80".into());
        format!("0.0.0.0:{}", port.parse::<u16>().expect("PORT"))
    } else {
        assert!(mode.is_none() || mode.as_deref() == Some("--no-browser"));
        if cfg!(windows) {
            let exe = env::current_exe().expect("executable");
            env::set_current_dir(exe.parent().unwrap()).expect("demo directory");
        }
        "127.0.0.1:0".into()
    };
    let listener = tokio::net::TcpListener::bind(bind).await.expect("listen");
    let addr = listener.local_addr().unwrap();
    let router = if preview {
        let host = env::var("VERCEL_URL").expect("preview hostname");
        assert!(host.ends_with(".vercel.app"));
        chantakorn::preview(format!("https://{host}"))
    } else {
        let url = format!("http://{addr}");
        let (router, password) = chantakorn::demo(url.clone()).await;
        println!("Chantakorn Property | Rust | Local demo");
        println!("ใช้ข้อมูลสมมติเท่านั้น ปิดหน้าต่างนี้เพื่อลบข้อมูลทดสอบ");
        println!("Login: {url}/login");
        println!("Email: demo@example.invalid");
        println!("Password: {password}");
        #[cfg(windows)]
        if mode.is_none() {
            let _ = std::process::Command::new("explorer.exe")
                .arg(format!("{url}/login"))
                .spawn();
        }
        router
    };
    let service = NormalizePath::trim_trailing_slash(router);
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
