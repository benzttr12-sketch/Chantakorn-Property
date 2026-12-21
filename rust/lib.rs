use axum::{
    extract::{ConnectInfo, DefaultBodyLimit, OriginalUri, Path, Query, Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::{self, Next},
    response::{Html, IntoResponse, Redirect, Response},
    routing::{get, post},
    Form, Json, Router,
};
use maud::{html, Markup};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value as V};
use std::{
    collections::{BTreeMap, HashMap},
    env,
    sync::{Arc, Mutex},
    time::Duration,
};
use tower_http::services::{ServeDir, ServeFile};
use uuid::Uuid;

// Test binaries can only send credentials to the local emulators.
const FIRESTORE: &str = if cfg!(test) {
    "http://127.0.0.1:8085/v1"
} else {
    "https://firestore.googleapis.com/v1"
};
const IDENTITY: &str = if cfg!(test) {
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1"
} else {
    "https://identitytoolkit.googleapis.com/v1"
};
const LINE_BOT: &str = if cfg!(test) {
    "http://127.0.0.1:3521/v2/bot"
} else {
    "https://api.line.me/v2/bot"
};
const GOOGLE_TOKEN: &str = if cfg!(test) {
    "http://127.0.0.1:3521/token"
} else {
    "https://oauth2.googleapis.com/token"
};

mod admin;
pub mod area;
pub mod auth;
mod catalog;
mod editor;
mod firestore;
mod leads;
mod line;
mod recovery;
mod screens;
mod staging;
mod utilities;

type Fields = BTreeMap<String, String>;
type App = Arc<Context>;
type Res<T> = Result<T, Failure>;
type Web = Res<Response>;
#[derive(Debug, Clone, Copy)]
pub struct Failure(u16, &'static str);
const INVALID: Failure = Failure(400, "กรุณาตรวจสอบข้อมูล");
const DENIED: Failure = Failure(403, "ไม่มีสิทธิ์ใช้งาน");
const MISSING: Failure = Failure(404, "ไม่พบข้อมูล");
const DOWN: Failure = Failure(503, "บริการยังไม่พร้อม กรุณาลองใหม่");
const CONFLICT: Failure = Failure(409, "ข้อมูลมีการเปลี่ยนแปลง กรุณาโหลดใหม่");
impl From<rusqlite::Error> for Failure {
    fn from(_: rusqlite::Error) -> Self {
        DOWN
    }
}
impl From<reqwest::Error> for Failure {
    fn from(_: reqwest::Error) -> Self {
        DOWN
    }
}
impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        (
            StatusCode::from_u16(self.0).unwrap(),
            Json(json!({"error":self.1})),
        )
            .into_response()
    }
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Site,
    Demo,
    Preview,
    Staging,
}
tokio::task_local! {
    static VIEW_MODE: Mode;
}
fn view_mode() -> Mode {
    VIEW_MODE.try_with(|m| *m).unwrap_or(Mode::Site)
}

pub struct Context {
    mode: Mode,
    db: Mutex<Connection>,
    http: reqwest::Client,
    origin: String,
    worker: Option<String>,
    sessions: Mutex<HashMap<String, auth::Session>>,
    budgets: Mutex<HashMap<(std::net::IpAddr, u8), (i64, u32, i64, u32)>>,
    trusted_proxy: Option<std::net::IpAddr>,
    server_token: Option<String>,
    firebase: Option<String>,
    project: String,
    database: String,
    writes: bool,
    line_token: String,
    line_secret: String,
    line_admin: String,
    pictures: tokio::sync::Semaphore,
}
fn setting(key: &str) -> String {
    env::var(key).unwrap_or_default().trim().to_owned()
}
fn valid_origin(raw: &str) -> bool {
    reqwest::Url::parse(raw).is_ok_and(|url| {
        url.origin().ascii_serialization() == raw
            && (url.scheme() == "https"
                || (url.scheme() == "http"
                    && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))))
    })
}
fn now() -> i64 {
    chrono::Utc::now().timestamp()
}
fn stamp() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Micros, true)
}
fn uid() -> String {
    Uuid::new_v4().to_string()
}
fn val<'a>(f: &'a Fields, k: &str) -> &'a str {
    f.get(k).map(|v| v.trim()).unwrap_or("")
}
fn s<'a>(v: &'a V, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.chars().count() <= 120
        && id
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
}
fn required<'a>(value: &'a str, max: usize) -> Res<&'a str> {
    if value.trim().is_empty()
        || value.chars().count() > max
        || value
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
    {
        Err(INVALID)
    } else {
        Ok(value.trim())
    }
}
fn go(to: &str) -> Response {
    Redirect::to(to).into_response()
}
impl Context {
    pub fn new(path: &str, origin: String, catalog: String) -> App {
        Self::open(path, origin, catalog, Mode::Site)
    }

    fn open(path: &str, origin: String, catalog: String, mode: Mode) -> App {
        // The test launchers must never inherit Firebase, LINE or database settings.
        let read_env = |key: &str| {
            match mode {
                Mode::Site => env::var(key).ok(),
                Mode::Staging => env::var(format!("STAGING_{key}")).ok(),
                _ => None,
            }
        };
        let setting = |key: &str| read_env(key).unwrap_or_default().trim().to_owned();
        assert!(
            valid_origin(&origin),
            "SITE_ORIGIN must be an HTTPS origin, or HTTP on loopback"
        );
        let worker = match catalog.as_str() {
            "local" => None,
            "cloudflare" => {
                let url = read_env("NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN").unwrap_or_else(|| {
                    "https://chantakorn-property-api.chantakorn-property.workers.dev".into()
                });
                assert!(valid_origin(&url) && url.starts_with("https://"));
                Some(url)
            }
            _ => panic!("Set CATALOG to cloudflare or local"),
        };
        let key = setting("NEXT_PUBLIC_FIREBASE_API_KEY");
        let project = setting("NEXT_PUBLIC_FIREBASE_PROJECT_ID");
        let database = read_env("FIRESTORE_DATABASE_ID").unwrap_or_else(|| {
            if project == "project-d417918c-0e3b-4185-812" {
                "ai-studio-chantakornproper-360a048e-68fa-490c-b808-4ca065da7f65".into()
            } else {
                "(default)".into()
            }
        });
        if !key.is_empty() {
            assert!(safe_id(&project) && (database == "(default)" || safe_id(&database)));
        }
        let server_token = read_env("FIRESTORE_TOKEN_FILE").filter(|p| !p.is_empty());
        assert!(
            server_token.is_none() || !key.is_empty(),
            "Firestore requires Firebase authentication"
        );
        let db = Connection::open(path).expect("open SQLite");
        db.execute_batch(include_str!("schema.sql"))
            .expect("migrate SQLite");
        Arc::new(Self {
            mode,
            db: Mutex::new(db),
            http: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(10))
                .build()
                .unwrap(),
            worker,
            origin,
            sessions: Mutex::new(HashMap::new()),
            budgets: Mutex::new(HashMap::new()),
            trusted_proxy: match setting("TRUSTED_PROXY_IP").as_str() {
                "" => None,
                ip => Some(ip.parse().expect("TRUSTED_PROXY_IP must be one IP address")),
            },
            server_token,
            firebase: (!key.is_empty()).then_some(key),
            project,
            database,
            writes: setting("ALLOW_WORKER_WRITES") == "1",
            line_token: setting("LINE_CHANNEL_ACCESS_TOKEN"),
            line_secret: setting("LINE_CHANNEL_SECRET"),
            line_admin: setting("LINE_TARGET_USER_ID"),
            pictures: tokio::sync::Semaphore::new(2),
        })
    }
    fn db(&self) -> Res<std::sync::MutexGuard<'_, Connection>> {
        self.db.lock().map_err(|_| DOWN)
    }
    fn doc(&self, kind: &str, id: &str) -> Res<V> {
        let raw: Option<String> = self
            .db()?
            .query_row(
                "SELECT data FROM documents WHERE kind=?1 AND id=?2",
                params![kind, id],
                |row| row.get(0),
            )
            .optional()?;
        serde_json::from_str(&raw.ok_or(MISSING)?).map_err(|_| DOWN)
    }
    fn docs(&self, kind: &str) -> Res<Vec<V>> {
        let db = self.db()?;
        let mut rows = db.prepare("SELECT data FROM documents WHERE kind=? ORDER BY rowid DESC")?;
        let records = rows.query_map([kind], |r| r.get::<_, String>(0))?;
        records
            .map(|raw| serde_json::from_str(&raw?).map_err(|_| DOWN))
            .collect()
    }
    fn put(&self, kind: &str, id: &str, item: &V) -> Res<()> {
        self.db()?.execute("INSERT INTO documents(kind,id,data) VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data",params![kind,id,item.to_string()])?;
        Ok(())
    }
    fn limit(&self, ip: std::net::IpAddr, group: u8, minute: u32, day: u32) -> Res<()> {
        let t = now();
        let mut slots = self.budgets.lock().map_err(|_| DOWN)?;
        if slots.len() > 20000 {
            slots.retain(|_, v| t - v.2 < 86400);
            if slots.len() > 20000 {
                return Err(DOWN);
            }
        }
        let v = slots.entry((ip, group)).or_insert((t, 0, t, 0));
        if t - v.0 >= 60 {
            v.0 = t;
            v.1 = 0;
        }
        if t - v.2 >= 86400 {
            v.2 = t;
            v.3 = 0;
        }
        if v.1 >= minute || v.3 >= day {
            return Err(Failure(429, "ส่งคำขอบ่อยเกินไป กรุณาลองใหม่ภายหลัง"));
        }
        v.1 += 1;
        v.3 += 1;
        Ok(())
    }
}
// The configured proxy must overwrite X-Real-IP with the peer it observed.
fn client_ip(a: &App, req: &Request) -> Res<std::net::IpAddr> {
    let Some(peer) = req.extensions().get::<ConnectInfo<std::net::SocketAddr>>() else {
        return Ok([127, 0, 0, 1].into());
    };
    let ip = peer.0.ip();
    if Some(ip) != a.trusted_proxy {
        return Ok(ip);
    }
    let addresses = req.headers().get_all("x-real-ip");
    let mut values = addresses.iter();
    let raw = values.next().ok_or(INVALID)?;
    if values.next().is_some() {
        return Err(INVALID);
    }
    raw.to_str()
        .ok()
        .and_then(|s| s.parse().ok())
        .ok_or(INVALID)
}

async fn guard(State(a): State<App>, req: Request, next: Next) -> Web {
    let path = req.uri().path();
    if a.mode == Mode::Preview {
        if !matches!(*req.method(), Method::GET | Method::HEAD) {
            return Err(Failure(405, "โหมดดูตัวอย่างไม่รับข้อมูล"));
        }
        if path.starts_with("/admin")
            || path.starts_with("/login")
            || path.starts_with("/api/line/")
            || matches!(path, "/profile" | "/register" | "/forgot-password")
        {
            return Err(MISSING);
        }
    }
    if a.mode == Mode::Staging
        && matches!(
            path,
            "/api/line/broadcast" | "/api/line/restore-rich-menu" | "/api/line/transition-rich-menu"
        )
    {
        return Err(DENIED);
    }
    if a.mode == Mode::Demo && path == "/api/resolve-maps" {
        return Err(DENIED);
    }
    if path.starts_with("/admin/") && matches!(path, "/admin/valuation" | "/admin/profile") {
        auth::staff(&a, req.headers(), false).await?;
    }
    let api = path.starts_with("/api/");
    let asset =
        path.starts_with("/fonts/") || path.starts_with("/videos/") || path.starts_with("/images/");
    if !matches!(*req.method(), Method::GET | Method::HEAD) && path != "/api/line/webhook" {
        let origin = req.headers().get("origin").and_then(|h| h.to_str().ok());
        if origin != Some(&a.origin)
            && (origin.is_some() || !api || req.headers().contains_key("cookie"))
        {
            return Err(DENIED);
        }
        let ip = client_ip(&a, &req)?;
        let (group, m, d) = match path {
            "/contact" | "/sell" | "/api/inquiries" => (1, 5, 30),
            "/api/inquiries/media" => (2, 30, 225),
            "/register" | "/login" | "/forgot-password" => (3, 10, 80),
            _ => (4, 60, 1000),
        };
        a.limit(ip, group, m, d)?;
    }
    let mut response = VIEW_MODE.scope(a.mode, next.run(req)).await;
    if !api && (response.status().is_client_error() || response.status().is_server_error()) {
        let code = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 4096)
            .await
            .unwrap_or_default();
        let error = serde_json::from_slice::<V>(&bytes).unwrap_or_default();
        let message = error["error"]
            .as_str()
            .unwrap_or("กรุณาตรวจสอบข้อมูลหรือลองใหม่อีกครั้ง");
        response = (
            code,
            screens::page(
                "เกิดข้อผิดพลาด",
                html! {section.panel {h1 {(message)} a.btn href="/" {"กลับหน้าแรก"}}},
            ),
        )
            .into_response();
    }
    let h = response.headers_mut();
    if a.mode != Mode::Site {
        h.insert("x-robots-tag", "noindex, nofollow".parse().unwrap());
    }
    let cache = if asset {
        "public, max-age=86400"
    } else {
        "private, no-store"
    };
    h.insert("cache-control", cache.parse().unwrap());
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.entry("referrer-policy")
        .or_insert("strict-origin-when-cross-origin".parse().unwrap());
    h.insert("content-security-policy","default-src 'self'; style-src 'self'; img-src 'self' https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'".parse().unwrap());
    Ok(response)
}
pub async fn demo(origin: String) -> (Router, String) {
    let a = Context::open(":memory:", origin, "local".into(), Mode::Demo);
    let password = auth::demo_admin(&a).await.expect("create disposable admin");
    (app(a), password)
}

pub fn preview(origin: String) -> Router {
    let a = Context::open(":memory:", origin, "cloudflare".into(), Mode::Preview);
    app(a)
}

pub fn app(a: App) -> Router {
    Router::new()
        .merge(screens::routes())
        .merge(catalog::routes())
        .merge(auth::routes())
        .merge(leads::routes())
        .merge(admin::routes())
        .merge(utilities::routes())
        .merge(line::routes())
        .route(
            "/health",
            get(|| async {
                let mode = match view_mode() {
                    Mode::Site => "site",
                    Mode::Demo => "local-demo",
                    Mode::Preview => "read-only",
                    Mode::Staging => "staging",
                };
                Json(json!({"ok":true,"service":"chantakorn-rust","mode":mode}))
            }),
        )
        .route(
            "/site.css",
            get(|| async {
                (
                    [("content-type", "text/css; charset=utf-8")],
                    include_str!("site.css"),
                )
            }),
        )
        .nest_service("/fonts", ServeDir::new("rust/fonts"))
        .nest_service("/images", ServeDir::new("public/images"))
        .nest_service("/videos", ServeDir::new("public/videos"))
        .route_service("/favicon.ico", ServeFile::new("public/favicon.ico"))
        .route_service("/favicon.svg", ServeFile::new("public/favicon.svg"))
        .fallback(|| async { MISSING })
        .layer(middleware::from_fn_with_state(a.clone(), guard))
        .with_state(a)
}
#[cfg(test)]
mod tests;
