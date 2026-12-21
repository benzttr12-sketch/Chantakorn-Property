use super::*;
use axum::body::{to_bytes, Body};
use tower::ServiceExt;
const HOST: &str = "http://localhost:3000";
fn local() -> App {
    Context::new(":memory:", HOST.into(), "local".into())
}
async fn call(
    a: &App,
    method: &str,
    url: &str,
    body: &str,
    cookie: &str,
) -> (u16, String, HeaderMap) {
    let request = Request::builder()
        .uri(url)
        .method(method)
        .header("origin", HOST)
        .header("cookie", cookie)
        .header(
            "content-type",
            if url.starts_with("/api/") {
                "application/json"
            } else {
                "application/x-www-form-urlencoded"
            },
        )
        .body(Body::from(body.to_owned()))
        .unwrap();
    let out = app(a.clone()).oneshot(request).await.unwrap();
    let status = out.status().as_u16();
    let headers = out.headers().clone();
    let body = to_bytes(out.into_body(), 2_000_000).await.unwrap();
    (status, String::from_utf8_lossy(&body).into_owned(), headers)
}
fn listing() -> Fields {
    [
        ("title", "ขายที่ดิน <script>"),
        ("district", "หาดใหญ่"),
        ("province", "สงขลา"),
        ("price", "8.5 ล้าน"),
        ("status", "sale"),
        ("property_type", "land"),
        ("slug", "airport"),
        ("rai", "9"),
        ("ngan", "2"),
        ("wah", "10"),
        ("published", "on"),
        ("internal_notes", "private-note"),
    ]
    .into_iter()
    .map(|(k, v)| (k.into(), v.into()))
    .collect()
}
fn admin_session(a: &App) -> String {
    let uid = uid();
    a.db().unwrap().execute("INSERT INTO members(id,email,hash,name,role) VALUES(?,'staff@example.invalid','','Staff','ADMIN')",[&uid]).unwrap();
    a.sessions.lock().unwrap().insert(
        "test".into(),
        auth::Session {
            id: uid,
            token: String::new(),
            expires: now() + 30,
        },
    );
    "ck_session=test".into()
}
#[tokio::test]
async fn public_routes_and_metadata() {
    let a = local();
    let id = editor::local_save(&a, &listing(), vec![]).unwrap();
    let p = a.doc("properties", &id).unwrap();
    for url in [
        "/",
        "/properties",
        "/rent",
        "/buy",
        "/sell",
        "/contact",
        "/about",
        "/services",
        "/portfolio",
        "/favorites",
        "/compare",
        "/login",
        "/register",
        "/forgot-password",
        "/land-valuation",
        "/valuation",
        "/api/properties",
        "/api/portfolio",
        "/api/ai/faq",
        "/sitemap.xml",
        "/health",
    ] {
        let (status, text, _) = call(&a, "GET", url, "", "").await;
        assert_eq!(status, 200, "{url} {text}");
        assert!(!text.contains("private-note"));
    }
    for url in [
        catalog::link(&p),
        format!("/properties/{id}"),
        "/properties/airport".into(),
        "/properties/detail?slug=airport".into(),
    ] {
        let (status, text, _) = call(&a, "GET", &url, "", "").await;
        assert_eq!(status, 200);
        assert!(text.contains("9 ไร่ 2 งาน 10 ตร.ว."));
        assert!(text.contains("8,500,000"));
        assert!(text.contains("og:url"));
        assert!(!text.contains("<script>"));
        assert!(!text.contains("private-note"));
    }
    let (_, body, _) = call(&a, "GET", "/api/properties?maxPrice=10000", "", "").await;
    assert_eq!(
        serde_json::from_str::<V>(&body).unwrap()["properties"],
        json!([])
    );
}
#[tokio::test]
async fn hidden_listings_and_concurrent_edits() {
    let a = local();
    let mut f = listing();
    f.remove("published");
    let id = editor::local_save(&a, &f, vec![vec![1, 2]]).unwrap();
    let p = a.doc("properties", &id).unwrap();
    let img = s(&p, "cover_image");
    assert_eq!(call(&a, "GET", img, "", "").await.0, 404);
    assert_eq!(call(&a, "GET", "/properties/airport", "", "").await.0, 404);
    f.insert("revision".into(), s(&p, "updated_at").into());
    f.insert("id".into(), id);
    f.insert("published".into(), "on".into());
    editor::local_save(&a, &f, vec![]).unwrap();
    assert_eq!(editor::local_save(&a, &f, vec![]).unwrap_err().0, 409);
    assert_eq!(call(&a, "GET", img, "", "").await.0, 200);
    assert_eq!(call(&a, "GET", "/properties/airport", "", "").await.0, 200);
}
#[tokio::test]
async fn roles_forms_and_csrf() {
    let a = local();
    let admin = admin_session(&a);
    for url in [
        "/admin",
        "/admin/properties",
        "/admin/properties/new",
        "/admin/agents",
        "/admin/reviews",
        "/admin/settings",
        "/admin/work-phases",
        "/admin/automation",
        "/admin/users",
        "/admin/inquiries",
        "/admin/portfolio",
    ] {
        assert_eq!(call(&a, "GET", url, "", "").await.0, 403, "{url}");
        assert_eq!(call(&a, "GET", url, "", &admin).await.0, 200, "{url}");
    }
    let req = Request::builder()
        .method("POST")
        .uri("/admin/settings")
        .header("origin", "https://other.invalid")
        .header("cookie", admin)
        .body(Body::empty())
        .unwrap();
    assert_eq!(app(a.clone()).oneshot(req).await.unwrap().status(), 403);
    let (status, _, h) = call(
        &a,
        "POST",
        "/register",
        "email=abc%40example.invalid&name=test&role=ADMIN&password=fixture-pass-123",
        "",
    )
    .await;
    assert_eq!(status, 303);
    let cookie = h["set-cookie"].to_str().unwrap().split(';').next().unwrap();
    assert_eq!(call(&a, "GET", "/admin", "", "").await.0, 403);
    assert_eq!(call(&a, "GET", "/admin", "", cookie).await.0, 403);
    assert_eq!(call(&a, "GET", "/profile", "", cookie).await.0, 200);
    assert_eq!(call(&a, "POST", "/logout", "", cookie).await.0, 303);
    assert_ne!(call(&a, "GET", "/profile", "", cookie).await.0, 200);
}
#[tokio::test]
async fn inquiries_are_idempotent_and_private() {
    let a = local();
    let mut v = json!({"id":uid(),"name":"Test","phone":"๐๘๑๒๓๔๕๖๗๘","inquiry_type":"consignment_sell","message":"test",
        "consignment_details":{"expected_price":2000000,"property_type":"land","province":"สงขลา","district":"นาทวี","land_size":795,"land_size_unit":"sq_wah"}});
    for _ in 0..2 {
        let (status, body, _) = call(&a, "POST", "/api/inquiries", &v.to_string(), "").await;
        assert_eq!(status, 201, "{body}");
        assert!(body.contains("0812345678"));
        assert!(!body.contains("_hash"));
    }
    assert_eq!(a.docs("inquiries").unwrap().len(), 1);
    v["name"] = json!("Changed");
    assert_eq!(
        call(&a, "POST", "/api/inquiries", &v.to_string(), "")
            .await
            .0,
        409
    );
    v["consignment_details"]["photos"] = json!([uid()]);
    v["id"] = json!(uid());
    assert_eq!(
        call(&a, "POST", "/api/inquiries", &v.to_string(), "")
            .await
            .0,
        400
    );
    assert_eq!(call(&a, "GET", "/admin/media/test", "", "").await.0, 403);
}
#[tokio::test]
async fn land_evidence() {
    let a = local();
    let (status, html, _) = call(
        &a,
        "GET",
        "/land-valuation?map1=5021&map2=4&map3=4266&landNo=78&rai=1",
        "",
        "",
    )
    .await;
    assert_eq!(status, 200);
    assert!(html.contains("180000.00"));
    assert_eq!(
        call(
            &a,
            "POST",
            "/api/landsmaps",
            r#"{"landSizeSqWah":400,"appraisalPricePerSqWah":450}"#,
            ""
        )
        .await
        .0,
        400
    );
    assert_eq!(
        call(
            &a,
            "POST",
            "/api/resolve-maps",
            r#"{"url":"https://example.invalid/@7,100"}"#,
            ""
        )
        .await
        .0,
        400
    );
}
#[tokio::test]
async fn line_verification_and_portfolio() {
    let mut a = local();
    Arc::get_mut(&mut a).unwrap().line_secret = "test".into();
    assert_eq!(
        call(&a, "POST", "/api/line/webhook", r#"{"events":[]}"#, "")
            .await
            .0,
        403
    );
    let admin = admin_session(&a);
    let state = a.doc("portfolio", "v1").unwrap().to_string();
    assert_eq!(call(&a, "PUT", "/api/portfolio", &state, "").await.0, 403);
    assert_eq!(
        call(&a, "PUT", "/api/portfolio", &state, &admin).await.0,
        200
    );
    assert_eq!(
        call(&a, "PUT", "/api/portfolio", &state, &admin).await.0,
        409
    );
    assert_eq!(
        call(&a, "POST", "/api/line/broadcast", "{}", &admin)
            .await
            .0,
        403
    );
}

#[tokio::test]
async fn real_http_multipart_and_public_documents() {
    let a = local();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let router = app(a.clone());
    let task = tokio::spawn(async move {
        axum::serve(
            listener,
            router.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await
        .unwrap()
    });
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();
    let mut body = String::new();
    let id = uid();
    for (k, v) in [
        ("id", id.as_str()),
        ("name", "Test customer"),
        ("phone", "0812345678"),
        ("message", "ฝากขาย"),
        ("property_type", "land"),
        ("expected_price", "8.5 ล้าน"),
        ("rai", "9"),
        ("ngan", "2"),
        ("wah", "10"),
        ("province", "สงขลา"),
        ("district", "คลองหอยโข่ง"),
    ] {
        body.push_str(&format!(
            "--test-boundary\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n"
        ))
    }
    body.push_str("--test-boundary--\r\n");
    let response = client
        .post(format!("http://{addr}/sell"))
        .header("origin", HOST)
        .header(
            "content-type",
            "multipart/form-data; boundary=test-boundary",
        )
        .body(body)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 303);
    let record = a.doc("inquiries", &id).unwrap();
    assert_eq!(record["consignment_details"]["expected_price"], 8500000);
    assert_eq!(
        record["consignment_details"]["land_size"].as_f64(),
        Some(3810.)
    );
    for path in [
        "/",
        "/health",
        "/site.css",
        "/favicon.svg",
        "/images/singhanakhon_land.jpg",
        "/videos/chantakorn-home-reveal.mp4",
    ] {
        let res = client
            .get(format!("http://{addr}{path}"))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 200, "{path}");
    }
    task.abort();
}
#[tokio::test]
async fn private_upload_can_only_be_bound_once() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let a = local();
    let id = uid();
    let (_, result, _) = call(
        &a,
        "POST",
        "/api/inquiries/media",
        &json!({"action":"start","id":id}).to_string(),
        "",
    )
    .await;
    let token = serde_json::from_str::<V>(&result).unwrap()["token"].clone();
    let img = image::RgbImage::new(5, 5);
    let mut file = std::io::Cursor::new(vec![]);
    img.write_to(&mut file, image::ImageFormat::Png).unwrap();
    let encoded = STANDARD.encode(file.into_inner());
    let upload = json!({"action":"upload","id":id,"token":token,"index":0,"photo":format!("data:image/png;base64,{encoded}")});
    let (status, body, _) = call(&a, "POST", "/api/inquiries/media", &upload.to_string(), "").await;
    assert_eq!(status, 200, "{body}");
    let mid = serde_json::from_str::<V>(&body).unwrap()["mediaId"]
        .as_str()
        .unwrap()
        .to_string();
    let mut lead = json!({"id":id,"name":"Test","phone":"0812345678","message":"Test","inquiry_type":"consignment_sell","consignment_details":{"expected_price":750000,"property_type":"land","province":"สงขลา","district":"หาดใหญ่","photos":[mid]}});
    assert_eq!(
        call(&a, "POST", "/api/inquiries", &lead.to_string(), "")
            .await
            .0,
        400
    );
    lead["media_token"] = token;
    assert_eq!(
        call(&a, "POST", "/api/inquiries", &lead.to_string(), "")
            .await
            .0,
        201
    );
    assert_eq!(
        call(&a, "POST", "/api/inquiries/media", &upload.to_string(), "")
            .await
            .0,
        400
    );
    assert_eq!(
        call(&a, "GET", &format!("/media/{mid}"), "", "").await.0,
        404
    );
    let private = format!("/admin/media/{mid}");
    assert_eq!(call(&a, "GET", &private, "", "").await.0, 403);
    assert_eq!(
        call(&a, "GET", &private, "", &admin_session(&a)).await.0,
        200
    );
}
#[tokio::test]
async fn catalog_cursor_and_legacy_compact_links() {
    let a = local();
    for n in 0..26 {
        let mut f = listing();
        f.insert("slug".into(), format!("example-{n}"));
        f.insert("price".into(), (2000000 + n).to_string());
        editor::local_save(&a, &f, vec![]).unwrap();
    }
    assert_eq!(catalog::all(&a).await.unwrap().len(), 26);
    let mut q = Fields::new();
    q.insert("sortBy".into(), "price_asc".into());
    let first = catalog::list(&a, &q, 24).await.unwrap();
    assert_eq!(first.items.len(), 24);
    q.insert("cursor".into(), first.next);
    let second = catalog::list(&a, &q, 24).await.unwrap();
    assert_eq!(second.items.len(), 2);
    assert_eq!(second.items[0]["price"], 2000024);
}

#[tokio::test]
async fn webhook_signed_and_redelivery() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use hmac::{Hmac, Mac};
    use sha2::Sha256;
    let mut a = local();
    Arc::get_mut(&mut a).unwrap().line_secret = "fixture".into();
    let body = r#"{"events":[]}"#;
    let mut mac = Hmac::<Sha256>::new_from_slice(b"fixture").unwrap();
    mac.update(body.as_bytes());
    let signature = STANDARD.encode(mac.finalize().into_bytes());
    for (payload, status) in [(body, 200), (r#"{"events":[{}]}"#, 403)] {
        let req = Request::builder()
            .method("POST")
            .uri("/api/line/webhook")
            .header("x-line-signature", &signature)
            .body(Body::from(payload))
            .unwrap();
        let r = app(a.clone()).oneshot(req).await.unwrap();
        assert_eq!(r.status().as_u16(), status);
    }
}

#[tokio::test]
async fn private_draft_and_status_are_never_exposed() {
    let a = local();
    let mut p = json!({"id":"test","published":true,"price":8_500_000,"title":"test","deletedAt":"2025-01-01"});
    assert!(catalog::clean(&a, p.clone(), false).is_err());
    p["deletedAt"] = V::Null;
    p["published"] = json!(false);
    assert!(catalog::clean(&a, p, false).is_err());
    for path in [
        "/admin/profile",
        "/admin/valuation",
        "/api/line/diagnostics",
        "/api/portfolio?admin=1",
    ] {
        assert_eq!(call(&a, "GET", path, "", "").await.0, 403);
    }
}

#[tokio::test]
#[ignore = "run under the local Firebase emulators with the Worker test dependencies installed"]
async fn service_contracts() {
    assert_eq!(setting("GCLOUD_PROJECT"), "demo-chantakorn-rust");
    assert_eq!(setting("FIRESTORE_EMULATOR_HOST"), "127.0.0.1:8085");
    assert_eq!(setting("FIREBASE_AUTH_EMULATOR_HOST"), "127.0.0.1:9099");
    let mut a = Context::new(
        ":memory:",
        "https://admin.example.test".into(),
        "local".into(),
    );
    let ctx = Arc::get_mut(&mut a).unwrap();
    ctx.project = "demo-chantakorn-rust".into();
    ctx.database = "(default)".into();
    ctx.firebase = Some("demo-key".into());
    ctx.worker = Some("http://127.0.0.1:3521".into());
    ctx.writes = true;
    ctx.line_admin = "test-inbox".into();
    ctx.line_token = "local-token".into();
    ctx.line_secret = "local-secret".into();
    let token = std::env::temp_dir().join(uid());
    std::fs::write(&token, "owner").unwrap();
    ctx.server_token = Some(token.to_string_lossy().into_owned());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:3520")
        .await
        .unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app(a)).await.unwrap() });
    let status = tokio::task::spawn_blocking(|| {
        std::process::Command::new("node")
            .arg("rust/checks/services.cjs")
            .status()
    })
    .await
    .unwrap();
    server.abort();
    std::fs::remove_file(token).unwrap();
    assert!(status.unwrap().success());
}

#[test]
fn client_quotas_only_trust_the_configured_proxy() {
    let mut a = local();
    let peer = "127.0.0.1:5001".parse::<std::net::SocketAddr>().unwrap();
    let mut req = Request::new(Body::empty());
    req.extensions_mut().insert(ConnectInfo(peer));
    req.headers_mut()
        .insert("x-real-ip", "192.0.2.1".parse().unwrap());
    assert_eq!(client_ip(&a, &req).unwrap(), peer.ip());
    Arc::get_mut(&mut a).unwrap().trusted_proxy = Some(peer.ip());
    let first = client_ip(&a, &req).unwrap();
    assert_eq!(first.to_string(), "192.0.2.1");
    a.limit(first, 1, 1, 10).unwrap();
    assert_eq!(a.limit(first, 1, 1, 10).unwrap_err().0, 429);
    req.headers_mut()
        .insert("x-real-ip", "2001:db8::1".parse().unwrap());
    a.limit(client_ip(&a, &req).unwrap(), 1, 1, 10).unwrap();
    req.headers_mut()
        .append("x-real-ip", "192.0.2.2".parse().unwrap());
    assert!(client_ip(&a, &req).is_err());
    req.headers_mut().remove("x-real-ip");
    assert!(client_ip(&a, &req).is_err());
}

#[tokio::test]
async fn preview_is_read_only() {
    let router = preview("https://isolated.vercel.app".into());
    for (method, path, expected) in [
        ("GET", "/health", 200),
        ("GET", "/sell", 200),
        ("GET", "/login/google", 404),
        ("GET", "/admin", 404),
        ("POST", "/login", 405),
        ("POST", "/contact", 405),
        ("POST", "/api/inquiries", 405),
        ("POST", "/api/line/webhook", 405),
        ("PUT", "/api/portfolio", 405),
    ] {
        let req = Request::builder()
            .uri(path)
            .method(method)
            .body(Body::empty())
            .unwrap();
        let r = router.clone().oneshot(req).await.unwrap();
        assert_eq!(r.status().as_u16(), expected);
        if expected == 200 {
            assert_eq!(r.headers()["x-robots-tag"], "noindex, nofollow");
            let bytes = to_bytes(r.into_body(), 100000).await.unwrap();
            let body = String::from_utf8(bytes.to_vec()).unwrap();
            assert!(!body.contains("<form"));
            assert!(body.contains("read-only") || body.contains("ตัวอย่างเว็บ Rust"));
        }
    }
}

#[tokio::test]
async fn staging_disallows_broadcast_and_menu_changes() {
    let mut a = local();
    Arc::get_mut(&mut a).unwrap().mode = Mode::Staging;
    let cookie = admin_session(&a);
    for path in [
        "/api/line/broadcast",
        "/api/line/transition-rich-menu",
        "/api/line/restore-rich-menu",
    ] {
        assert_eq!(call(&a, "POST", path, "{}", &cookie).await.0, 403);
    }
    let (_, body, _) = call(&a, "GET", "/health", "", "").await;
    assert!(body.contains("staging"));
}
