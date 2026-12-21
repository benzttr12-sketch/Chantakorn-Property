use super::*;
use axum::body::Bytes;
use base64::{engine::general_purpose::STANDARD, Engine};
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
const OA: &str = "@930xzcyi";
pub fn caption(a: &App, p: &V) -> String {
    format!(
        "{}\n{}\n{}\n{} บาท{}\n{}{}\nนัดชมทรัพย์ 081-604-0097 · LINE {OA}",
        s(p, "title"),
        catalog::location(p),
        area::label(catalog::amount(p, "land_size")),
        catalog::money(catalog::amount(p, "price")),
        if p["status"] == "rent" {
            "/เดือน"
        } else {
            ""
        },
        a.origin,
        catalog::link(p)
    )
}
fn status(a: &App) -> V {
    let configured = !a.line_token.is_empty() && !a.line_secret.is_empty();
    json!({"service":"Chantakorn Property","status":if configured{"configured"}else{"configuration_required"},"configured":configured,"buildRevision":setting("APP_BUILD_SHA"),
        "credentialValidation":"presence_only","lineId":expected_oa(a),"officialLineOaUrl":if a.mode==Mode::Staging{""}else{screens::LINE},"webhookEndpoint":format!("{}/api/line/webhook",a.origin),
        "isChannelAccessTokenConfigured":!a.line_token.is_empty(),"isChannelSecretConfigured":!a.line_secret.is_empty()})
}
pub(crate) fn expected_oa(a: &App) -> String {
    if a.mode == Mode::Staging {
        setting("STAGING_LINE_OA_ID")
    } else {
        OA.into()
    }
}
pub(crate) async fn account(a: &App) -> Res<()> {
    if a.line_token.is_empty() {
        return Err(DOWN);
    }
    let data = catalog::json_body(
        a.http
            .get(format!("{LINE_BOT}/info"))
            .bearer_auth(&a.line_token)
            .send()
            .await?,
    )
    .await?;
    let expected = expected_oa(a);
    if a.mode == Mode::Staging && (data["basicId"] == OA || data["premiumId"] == OA) {
        return Err(DENIED);
    }
    if data["basicId"] != expected && data["premiumId"] != expected {
        return Err(DENIED);
    }
    Ok(())
}
async fn send(a: &App, kind: &str, payload: V, key: Option<&str>) -> Res<()> {
    if a.line_token.is_empty() {
        return Err(DOWN);
    }
    let mut req = a
        .http
        .post(format!("{LINE_BOT}/message/{kind}"))
        .bearer_auth(&a.line_token)
        .json(&payload);
    if let Some(key) = key {
        req = req.header("x-line-retry-key", key)
    }
    let r = req.send().await?;
    if r.status().is_success()
        || (r.status().as_u16() == 409
            && key.is_some()
            && r.headers().contains_key("x-line-accepted-request-id"))
    {
        Ok(())
    } else {
        Err(DOWN)
    }
}
async fn private(a: &App, text: String, key: &str) -> Res<()> {
    if a.line_admin.is_empty() {
        return Err(DOWN);
    }
    account(a).await?;
    send(
        a,
        "push",
        json!({"to":a.line_admin,"messages":[{"type":"text","text":text}]}),
        Some(key),
    )
    .await
}
pub async fn notify_lead(a: &App, id: &str) {
    if !a.line_admin.is_empty() && !a.line_token.is_empty() {
        let message = format!("มีคำขอใหม่ กรุณาตรวจสอบที่ {}/admin/inquiries", a.origin);
        if private(a, message, id).await.is_err() {
            eprintln!("LINE inquiry notification unavailable")
        }
    }
}
fn service_cards(a: &App, text: &str) -> Option<V> {
    if !a.origin.starts_with("https://") {
        return None;
    }
    let card = |img: &str, ratio: &str, title: &str, body: &str, action: &str, url: &str| {
        json!({
            "type":"bubble","hero":{"type":"image","url":format!("{}/images/line/{img}.png",a.origin),"size":"full","aspectRatio":ratio,"aspectMode":"fit"},
            "body":{"type":"box","layout":"vertical","spacing":"md","contents":[
                {"type":"text","text":title,"weight":"bold","size":"lg","color":"#0F172A","wrap":true},
                {"type":"text","text":body,"size":"sm","color":"#475569","wrap":true},
                {"type":"button","style":"primary","color":"#0F172A","action":{"type":"uri","label":action,"uri":format!("{}{url}",a.origin)}}]}
        })
    };
    let sell = || {
        card(
            "sell-service",
            "1:1",
            "ฝากขายทรัพย์กับเรา",
            "ส่งข้อมูลบ้าน ที่ดิน หรือคอนโดเพื่อให้ทีมงานช่วยวางแผนราคา เตรียมประกาศ และประสานนัดชม",
            "ส่งข้อมูลทรัพย์",
            "/sell",
        )
    };
    let redeem = || {
        card(
            "sale-with-redemption",
            "4:5",
            "ปรึกษาขายฝาก / จำนอง",
            "สอบถามเงื่อนไข ระยะเวลา และค่าใช้จ่ายกับทีมงานก่อนตัดสินใจ",
            "ปรึกษาทีมงาน",
            "/contact",
        )
    };
    let content = match text {
        "บริการฝากขาย" => {
            json!({"type":"carousel","contents":[sell(),redeem()]})
        }
        "ฝากขาย" | "ฝากเช่า" | "ประเมินราคา" | "ฝากขายทรัพย์" => {
            sell()
        }
        "ขายฝาก" | "จำนอง" | "ปรึกษาขายฝาก" | "ปรึกษาจำนอง" | "ขายฝาก / จำนอง" => {
            redeem()
        }
        _ => return None,
    };
    Some(json!({"type":"flex","altText":"บริการของ Chantakorn Property","contents":content}))
}
fn listing_card(a: &App, p: &V) -> V {
    let mut card = json!({"type":"bubble","body":{"type":"box","layout":"vertical","spacing":"sm","contents":[
        {"type":"text","text":s(p,"title"),"weight":"bold","size":"md","wrap":true},
        {"type":"text","text":format!("{} บาท · {}",catalog::money(catalog::amount(p,"price")),catalog::location(p)),"wrap":true},
        {"type":"button","style":"primary","color":"#10243D","action":{"type":"uri","label":"ดูรายละเอียด","uri":format!("{}{}",a.origin,catalog::link(p))}}
    ]}});
    if let Some(url) = catalog::images(p).first() {
        let image = if url.starts_with('/') {
            format!("{}{}", a.origin, url)
        } else {
            url.to_string()
        };
        card["hero"] = json!({"type":"image","url":image,"size":"full","aspectRatio":"20:13","aspectMode":"cover"});
    }
    card
}
async fn webhook(State(a): State<App>, h: HeaderMap, bytes: Bytes) -> Web {
    if a.line_secret.is_empty() {
        return Err(DOWN);
    }
    let sig = STANDARD
        .decode(h.get("x-line-signature").ok_or(DENIED)?.as_bytes())
        .map_err(|_| DENIED)?;
    let mut mac = Hmac::<Sha256>::new_from_slice(a.line_secret.as_bytes()).map_err(|_| DOWN)?;
    mac.update(&bytes);
    mac.verify_slice(&sig).map_err(|_| DENIED)?;
    let v: V = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    for e in v["events"]
        .as_array()
        .filter(|l| l.len() <= 100)
        .ok_or(INVALID)?
    {
        if e["type"] != "follow" && !(e["type"] == "message" && e["message"]["type"] == "text") {
            continue;
        }
        let id = required(s(e, "webhookEventId"), 120)?;
        let reply = required(s(e, "replyToken"), 256)?;
        let text = s(&e["message"], "text").trim();
        let mut rich = service_cards(&a, text);
        let msg = if matches!(text, "ดูทรัพย์" | "ค้นหาทรัพย์" | "all")
        {
            let items = catalog::list(&a, &Fields::new(), 3).await?.items;
            if !items.is_empty() && a.origin.starts_with("https://") {
                rich = Some(
                    json!({"type":"flex","altText":"ทรัพย์ล่าสุด","contents":{"type":"carousel","contents":items.iter().map(|p|listing_card(&a,p)).collect::<Vec<_>>()}}),
                );
            }
            let mut msg = format!("ทรัพย์ล่าสุด\n{}/properties", a.origin);
            for p in items {
                msg.push_str("\n\n");
                msg.push_str(&caption(&a, &p));
            }
            msg
        } else if text == "บริการฝากขาย" || text == "ขายฝาก" {
            format!("ฝากขายบ้านและที่ดิน ส่งรายละเอียดได้ที่ {}/sell\nบริการขายฝากและปิดหนี้ {}/services\nโทร 081-604-0097",a.origin,a.origin)
        } else if text == "บทความข่าวสาร" {
            format!("คำถามที่พบบ่อยและบริการ {}/services", a.origin)
        } else if text.starts_with("CK-") && safe_id(text) {
            match catalog::one(&a, text).await {
                Ok(p) => caption(&a, &p),
                Err(Failure(404, _)) => "ไม่พบรหัสทรัพย์นี้".into(),
                Err(e) => return Err(e),
            }
        } else {
            format!("Chantakorn Property\nดูทรัพย์ {}/properties\nฝากขาย {}/sell\nประเมินที่ดิน {}/land-valuation\nโทร 081-604-0097",a.origin,a.origin,a.origin)
        };
        if a.db()?.execute(
            "INSERT OR IGNORE INTO events VALUES(?,?)",
            params![id, now()],
        )? == 0
        {
            continue;
        }
        let message = rich.unwrap_or_else(|| json!({"type":"text","text":msg}));
        if let Err(e) = send(
            &a,
            "reply",
            json!({"replyToken":reply,"messages":[message]}),
            None,
        )
        .await
        {
            a.db()?.execute("DELETE FROM events WHERE id=?", [id])?;
            return Err(e);
        }
    }
    Ok(Json(json!({"success":true})).into_response())
}
async fn preview(a: &App, id: &str) -> Res<(V, String, String)> {
    let p = catalog::one(a, id).await?;
    let msg = caption(a, &p);
    let rev = format!("{:x}", Sha256::digest(msg.as_bytes()));
    account(a).await?;
    Ok((p, msg, rev))
}
async fn broadcast(State(a): State<App>, h: HeaderMap, Json(body): Json<V>) -> Web {
    auth::staff(&a, &h, true).await?;
    if a.mode == Mode::Staging || setting("ALLOW_LINE_BROADCAST") != "1" {
        return Err(DENIED);
    }
    let key = s(&body, "retryKey");
    if key.len() != 36 || Uuid::parse_str(key).is_err() {
        return Err(INVALID);
    }
    let (_, msg, rev) = preview(&a, s(&body, "propertyId")).await?;
    if body["previewRevision"] != rev {
        return Err(CONFLICT);
    }
    send(
        &a,
        "broadcast",
        json!({"messages":[{"type":"text","text":msg}]}),
        Some(key),
    )
    .await?;
    Ok(Json(json!({"success":true,"deliveryStatus":"accepted"})).into_response())
}
async fn health(State(a): State<App>) -> Json<V> {
    Json(status(&a))
}
pub fn routes() -> Router<App> {
    Router::new().route("/api/line/webhook",get(health).post(webhook))
        .route("/api/line/diagnostics",get(|State(a):State<App>,h:HeaderMap|async move{
            auth::staff(&a,&h,false).await?;let mut result=status(&a);result["accountVerified"]=json!(account(&a).await.is_ok());Ok::<_,Failure>(Json(result))
        }))
        .route("/api/line/notify",get(health).post(|State(a):State<App>,h:HeaderMap,Json(v):Json<V>|async move{
            auth::staff(&a,&h,false).await?;private(&a,required(s(&v,"message"),4000)?.into(),&uid()).await?;
            Ok::<_,Failure>(Json(json!({"success":true})))
        }))
        .route("/api/line/broadcast",get(|State(a):State<App>,h:HeaderMap,Query(q):Query<Fields>|async move{
            auth::staff(&a,&h,true).await?;let (p,msg,rev)=preview(&a,val(&q,"propertyId")).await?;
            Ok::<_,Failure>(Json(json!({"success":true,"property":p,"text":msg,"previewRevision":rev,"audience":"all_followers","oa":OA})))
        }).post(broadcast))
        .route("/api/line/restore-rich-menu",post(recovery::run)).route("/api/line/transition-rich-menu",post(recovery::run))
        .layer(DefaultBodyLimit::max(512*1024))
}

#[test]
fn line_cards_use_public_site_links() {
    let a = Context::new(":memory:", "https://example.invalid".into(), "local".into());
    let msg = service_cards(&a, "บริการฝากขาย").unwrap();
    let cards = msg["contents"]["contents"].as_array().unwrap();
    assert_eq!(cards.len(), 2);
    assert_eq!(
        cards[0]["body"]["contents"][2]["action"]["uri"],
        "https://example.invalid/sell"
    );
    let p = json!({"id":"abc","code":"CK-ABC","title":"ที่ดิน","price":1200000});
    assert_eq!(
        listing_card(&a, &p)["body"]["contents"][2]["action"]["uri"],
        "https://example.invalid/properties/CK-ABC"
    );
}
