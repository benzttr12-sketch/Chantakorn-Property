use super::*;
use axum::extract::Multipart;
use base64::{engine::general_purpose::STANDARD, Engine};
use screens::{field, land_fields, page, select};
use sha2::{Digest, Sha256};

pub fn form(kind: &str, id: &str) -> Markup {
    html! {form method="post" action=(if kind=="consignment_sell"{"/sell"}else{"/contact"}) enctype="multipart/form-data"{
        input type="hidden" name="id" value=(uid());input type="hidden" name="property_id" value=(id);
        @if kind=="consignment_sell"{
            div.grid{
                (select("property_type","ประเภททรัพย์",&catalog::TYPES,"land",false))
                (field("expected_price","ราคาที่ต้องการ (บาท)",""))
                (field("province","จังหวัด","สงขลา"))(field("district","อำเภอ",""))(field("subdistrict","ตำบล",""))
                (field("usable_area","พื้นที่ใช้สอย (ตร.ม.)",""))
                (land_fields(0.))
                label.wide{"แนบรูปได้ 15 รูป รูปละไม่เกิน 2 MB" input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple;}
            }
        }
        label{"ชื่อผู้ติดต่อ" input name="name" required maxlength="120" autocomplete="name";}
        label{"โทรศัพท์" input name="phone" required autocomplete="tel" type="tel";}
        (field("line_id","LINE ID (ถ้ามี)",""))
        label{"ข้อความ" textarea name="message" required rows="3" maxlength="4000"{(match kind{"viewing"=>"สนใจนัดชมทรัพย์","consignment_sell"=>"ต้องการฝากขายทรัพย์",_=>""})}}
        button{"ส่งข้อมูลให้ทีมงาน"}
    }}
}
pub async fn picture(a: &App, bytes: Vec<u8>) -> Res<Vec<u8>> {
    if bytes.is_empty() || bytes.len() > 2 * 1024 * 1024 {
        return Err(Failure(413, "รูปต้องไม่เกิน 2 MB"));
    }
    let _permit = a.pictures.acquire().await.map_err(|_| DOWN)?;
    tokio::task::spawn_blocking(move || {
        use image::{codecs::jpeg::JpegEncoder, ImageFormat, ImageReader};
        let mut reader = ImageReader::new(std::io::Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|_| INVALID)?;
        if !matches!(
            reader.format(),
            Some(ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP)
        ) {
            return Err(INVALID);
        }
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(4096);
        limits.max_image_height = Some(4096);
        limits.max_alloc = Some(96 * 1024 * 1024);
        reader.limits(limits);
        let img = reader
            .decode()
            .map_err(|_| Failure(400, "ไฟล์ภาพไม่ถูกต้องหรือเกิน 4096 พิกเซล"))?;
        let img = if img.width().max(img.height()) > 1800 {
            img.thumbnail(1800, 1800)
        } else {
            img
        };
        let mut data = vec![];
        JpegEncoder::new_with_quality(&mut data, 84)
            .encode_image(&img.to_rgb8())
            .map_err(|_| INVALID)?;
        if data.len() > 2097152 {
            return Err(INVALID);
        }
        Ok(data)
    })
    .await
    .map_err(|_| DOWN)?
}
pub async fn parse(a: &App, mut m: Multipart) -> Res<(Fields, Vec<Vec<u8>>)> {
    let mut f = Fields::new();
    let mut photos = vec![];
    while let Some(part) = m.next_field().await.map_err(|_| INVALID)? {
        let key = part.name().ok_or(INVALID)?.to_owned();
        if key == "photos" {
            if part.file_name() == Some("") {
                continue;
            }
            if photos.len() >= 15 {
                return Err(INVALID);
            }
            photos.push(picture(a, part.bytes().await.map_err(|_| INVALID)?.to_vec()).await?);
        } else {
            let value = part.text().await.map_err(|_| INVALID)?;
            if value.len() > 24000 || f.len() > 60 || f.insert(key, value).is_some() {
                return Err(INVALID);
            }
        }
    }
    Ok((f, photos))
}
pub fn input_area(f: &Fields) -> Res<Option<f64>> {
    area::land(val(f, "rai"), val(f, "ngan"), val(f, "wah")).map_err(|e| Failure(400, e))
}
pub fn usable(f: &Fields) -> Res<Option<f64>> {
    let raw = area::digits(val(f, "usable_area"));
    if raw.is_empty() {
        return Ok(None);
    }
    if !raw.bytes().all(|c| c.is_ascii_digit() || c == b'.')
        || raw.split_once('.').is_some_and(|(_, d)| d.len() > 4)
    {
        return Err(INVALID);
    }
    raw.parse::<f64>()
        .ok()
        .filter(|n| *n > 0. && *n <= 1e9)
        .map(Some)
        .ok_or(INVALID)
}
fn validate(raw: &V) -> Res<V> {
    if raw.as_object().ok_or(INVALID)?.keys().any(|k| {
        !matches!(
            k.as_str(),
            "id" | "name"
                | "phone"
                | "message"
                | "line_id"
                | "property_id"
                | "property_title"
                | "inquiry_type"
                | "consignment_details"
                | "media_token"
                | "status"
        )
    }) {
        return Err(INVALID);
    }
    let id = s(raw, "id");
    if id.len() != 36 || Uuid::parse_str(id).is_err() {
        return Err(INVALID);
    }
    let kind = s(raw, "inquiry_type");
    if !matches!(kind, "inquiry" | "viewing" | "consignment_sell") {
        return Err(INVALID);
    }
    let phone = area::digits(s(raw, "phone"));
    if phone.len() > 30
        || !(7..=15).contains(&phone.bytes().filter(u8::is_ascii_digit).count())
        || !phone
            .strip_prefix('+')
            .unwrap_or(&phone)
            .bytes()
            .all(|c| c.is_ascii_digit() || b" ()-".contains(&c))
    {
        return Err(Failure(400, "กรุณาตรวจสอบเบอร์โทรศัพท์"));
    }
    let mut v = json!({"id":id,"name":required(s(raw,"name"),120)?,"phone":phone,"message":required(s(raw,"message"),4000)?,
        "line_id":s(raw,"line_id"),"status":"new","inquiry_type":kind});
    if s(raw, "line_id").chars().count() > 120 {
        return Err(INVALID);
    }
    if !s(raw, "property_id").is_empty() {
        if !safe_id(s(raw, "property_id")) {
            return Err(INVALID);
        }
        v["property_id"] = raw["property_id"].clone()
    }
    if kind == "consignment_sell" {
        let d = &raw["consignment_details"];
        let price = d["expected_price"]
            .as_u64()
            .filter(|n| (1..=1_000_000_000_000).contains(n))
            .ok_or(INVALID)?;
        let mut info = json!({"expected_price":price,"property_type":required(s(d,"property_type"),100)?,"province":required(s(d,"province"),100)?,
            "district":required(s(d,"district"),100)?,"subdistrict":s(d,"subdistrict")});
        if s(d, "subdistrict").chars().count() > 100 {
            return Err(INVALID);
        }
        for key in ["land_size", "usable_area"] {
            if !d[key].is_null() {
                let n = d[key]
                    .as_f64()
                    .filter(|n| *n > 0. && *n <= 1e9 && (n * 1e4).round() / 1e4 == *n)
                    .ok_or(INVALID)?;
                info[key] = json!(n);
            }
        }
        if !d["land_size_unit"].is_null() {
            if d["land_size_unit"] != "sq_wah" || d["land_size"].is_null() {
                return Err(INVALID);
            }
            info["land_size_unit"] = json!("sq_wah");
        }
        let ids = if d["photos"].is_null() {
            vec![]
        } else {
            d["photos"].as_array().ok_or(INVALID)?.clone()
        };
        if ids.len() > 15
            || ids
                .iter()
                .any(|i| Uuid::parse_str(i.as_str().unwrap_or("")).is_err())
        {
            return Err(INVALID);
        }
        info["photos_count"] = json!(ids.len());
        info["photos"] = json!(ids);
        v["consignment_details"] = info;
    } else if !raw["consignment_details"].is_null() {
        return Err(INVALID);
    }
    Ok(v)
}
fn photos(db: &Connection, id: &str) -> Res<Vec<String>> {
    let mut stmt = db.prepare("SELECT id FROM media WHERE owner=? AND private=1 ORDER BY rowid")?;
    let records = stmt.query_map([id], |r| r.get(0))?;
    Ok(records.collect::<Result<_, _>>()?)
}
fn session(db: &Connection, id: &str, token: &str) -> Res<()> {
    let digest = Sha256::digest(token.as_bytes()).to_vec();
    if !db.query_row(
        "SELECT EXISTS(SELECT 1 FROM upload_sessions WHERE id=? AND digest=? AND expires>?)",
        params![id, digest, now()],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(INVALID);
    }
    Ok(())
}
async fn media(State(a): State<App>, Json(v): Json<V>) -> Web {
    let id = s(&v, "id");
    if Uuid::parse_str(id).is_err() {
        return Err(INVALID);
    }
    if v["action"] == "start" {
        let token = format!("{}{}", uid(), uid());
        let mut db = a.db()?;
        let tx = db.transaction()?;
        tx.execute("DELETE FROM media WHERE private=1 AND owner IN(SELECT id FROM upload_sessions WHERE expires<=?)",[now()])?;
        tx.execute("DELETE FROM upload_sessions WHERE expires<=?", [now()])?;
        if tx.execute("INSERT OR IGNORE INTO upload_sessions SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM documents WHERE kind='inquiries' AND id=?)",params![id,Sha256::digest(token.as_bytes()).to_vec(),now()+3600,id])?!=1{return Err(CONFLICT)}
        tx.commit()?;
        return Ok(Json(json!({"token":token})).into_response());
    }
    if v["action"] != "upload" {
        return Err(INVALID);
    }
    let index = v["index"].as_u64().filter(|i| *i < 15).ok_or(INVALID)? as usize;
    session(&*a.db()?, id, s(&v, "token"))?;
    let (ty, data) = s(&v, "photo").split_once(";base64,").ok_or(INVALID)?;
    if !matches!(ty, "data:image/jpeg" | "data:image/png" | "data:image/webp") {
        return Err(INVALID);
    }
    let bytes = STANDARD.decode(data).map_err(|_| INVALID)?;
    if bytes.len() > 450000 {
        return Err(INVALID);
    }
    let data = picture(&a, bytes).await?;
    let db = a.db()?;
    session(&db, id, s(&v, "token"))?;
    let ids = photos(&db, id)?;
    let key = if index < ids.len() {
        ids[index].clone()
    } else {
        if index != ids.len() {
            return Err(INVALID);
        }
        let key = uid();
        db.execute("INSERT INTO media VALUES(?,?,1,?)", params![key, id, data])?;
        key
    };
    Ok(Json(json!({"mediaId":key})).into_response())
}
fn prior(a: &App, id: &str, hash: &str) -> Res<Option<V>> {
    match a.doc("inquiries", id) {
        Ok(mut old) if s(&old, "_hash") == hash => {
            old.as_object_mut().ok_or(DOWN)?.remove("_hash");
            Ok(Some(old))
        }
        Ok(_) => Err(CONFLICT),
        Err(Failure(404, _)) => Ok(None),
        Err(e) => Err(e),
    }
}
async fn save(a: &App, raw: V, files: Vec<Vec<u8>>) -> Res<V> {
    let mut v = validate(&raw)?;
    let id = s(&v, "id").to_owned();
    let mut dig = Sha256::new();
    dig.update(v.to_string());
    for file in &files {
        dig.update(Sha256::digest(file))
    }
    let hash = format!("{:x}", dig.finalize());
    let old = if firestore::enabled(a) {
        firestore::prior(a, &id, &hash).await?
    } else {
        prior(a, &id, &hash)?
    };
    if let Some(old) = old {
        return Ok(old);
    }
    if !s(&v, "property_id").is_empty() {
        let p = catalog::one(a, s(&v, "property_id")).await?;
        v["property_title"] = p["title"].clone()
    }
    v["created_at"] = json!(stamp());
    if firestore::enabled(a) {
        let mut pictures = vec![];
        {
            let db = a.db()?;
            let keys = &v["consignment_details"]["photos"];
            if keys.as_array().is_some_and(|l| !l.is_empty()) {
                session(&db, &id, s(&raw, "media_token"))?;
                let ids = photos(&db, &id)?;
                if json!(ids) != *keys {
                    return Err(INVALID);
                }
                for k in ids {
                    let bytes = db.query_row(
                        "SELECT bytes FROM media WHERE id=? AND private=1",
                        [&k],
                        |r| r.get::<_, Vec<u8>>(0),
                    )?;
                    pictures.push((k, bytes))
                }
            }
        }
        if !files.is_empty() {
            if v["inquiry_type"] != "consignment_sell" || !pictures.is_empty() {
                return Err(INVALID);
            }
            for file in files {
                pictures.push((uid(), file))
            }
            v["consignment_details"]["photos"] =
                json!(pictures.iter().map(|p| &p.0).collect::<Vec<_>>());
            v["consignment_details"]["photos_count"] = json!(pictures.len());
        }
        v["submission_hash"] = json!(hash);
        firestore::submit(a, &v, &pictures).await?;
        v.as_object_mut().ok_or(DOWN)?.remove("submission_hash");
        let mut db = a.db()?;
        let tx = db.transaction()?;
        tx.execute("DELETE FROM media WHERE private=1 AND owner=?", [&id])?;
        tx.execute("DELETE FROM upload_sessions WHERE id=?", [&id])?;
        tx.commit()?;
    } else {
        v["_hash"] = json!(hash);
        let mut db = a.db()?;
        let tx = db.transaction()?;
        let keys = &v["consignment_details"]["photos"];
        if keys.as_array().is_some_and(|l| !l.is_empty()) {
            session(&tx, &id, s(&raw, "media_token"))?;
            if json!(photos(&tx, &id)?) != *keys {
                return Err(INVALID);
            }
        } else if !photos(&tx, &id)?.is_empty() {
            return Err(CONFLICT);
        }
        if !files.is_empty() {
            if v["inquiry_type"] != "consignment_sell" {
                return Err(INVALID);
            }
            let mut ids = vec![];
            for bytes in files {
                let mid = uid();
                tx.execute("INSERT INTO media VALUES(?,?,1,?)", params![mid, id, bytes])?;
                ids.push(mid)
            }
            v["consignment_details"]["photos_count"] = json!(ids.len());
            v["consignment_details"]["photos"] = json!(ids);
        }
        tx.execute("DELETE FROM upload_sessions WHERE id=?", [&id])?;
        tx.execute(
            "INSERT INTO documents VALUES('inquiries',?,?)",
            params![id, v.to_string()],
        )
        .map_err(|_| CONFLICT)?;
        tx.commit()?;
    }
    v.as_object_mut().ok_or(DOWN)?.remove("_hash");
    line::notify_lead(a, &id).await;
    Ok(v)
}
async fn receive(State(a): State<App>, OriginalUri(uri): OriginalUri, m: Multipart) -> Web {
    let (f, files) = parse(&a, m).await?;
    let kind = if uri.path().starts_with("/sell") {
        "consignment_sell"
    } else if !val(&f, "property_id").is_empty() {
        "viewing"
    } else {
        "inquiry"
    };
    let mut v = json!({"id":val(&f,"id"),"name":val(&f,"name"),"phone":val(&f,"phone"),"line_id":val(&f,"line_id"),"inquiry_type":kind,
        "message":val(&f,"message"),"property_id":val(&f,"property_id")});
    if kind == "consignment_sell" {
        let mut d = json!({"province":val(&f,"province"),"district":val(&f,"district"),"subdistrict":val(&f,"subdistrict"),"property_type":val(&f,"property_type"),
            "expected_price":area::price(val(&f,"expected_price")).ok_or(Failure(400,"กรุณาระบุราคาขายเป็นจำนวนเต็มบาท"))?,"usable_area":usable(&f)?});
        if let Some(n) = input_area(&f)? {
            d["land_size"] = json!(n);
            d["land_size_unit"] = json!("sq_wah");
        }
        v["consignment_details"] = d;
    }
    save(&a, v, files).await?;
    Ok(go("/contact?received=1"))
}
async fn contact(
    State(a): State<App>,
    OriginalUri(uri): OriginalUri,
    Query(f): Query<Fields>,
) -> Response {
    let sell = uri.path().starts_with("/sell");
    let title = if sell {
        "ฝากขายทรัพย์"
    } else {
        "ติดต่อเรา"
    };
    page(
        title,
        html! {div.split{section.panel{
            h1{(title)}
            @if view_mode()==Mode::Preview{p{"ตัวอย่างนี้ไม่รับคำขอหรือข้อมูลติดต่อ"}a.btn href="/properties"{"กลับไปดูประกาศ"}}@else if val(&f,"received")=="1"{p{"บันทึกคำขอเรียบร้อยแล้ว"}}@else{(form(if sell{"consignment_sell"}else{"inquiry"},""))}
        }aside.panel{h2{"Chantakorn Property"}p{"คุณฉันทากร (เบนซ์)"}
            @for item in a.docs("settings").unwrap_or_default().iter().filter(|i|i["published"]==true){h3{(s(item,"title"))}p{(s(item,"description"))}}a.btn href="tel:0816040097"{"081-604-0097"}p{a href=(screens::LINE){"LINE @930xzcyi"}}}}},
    )
}
pub fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/inquiries",
            post(|State(a): State<App>, Json(v): Json<V>| async move {
                Ok::<_, Failure>((
                    StatusCode::CREATED,
                    Json(json!({"inquiry":save(&a,v,vec![]).await?})),
                ))
            })
            .layer(DefaultBodyLimit::max(24576)),
        )
        .route(
            "/api/inquiries/media",
            post(media).layer(DefaultBodyLimit::max(610 * 1024)),
        )
        .route("/contact", get(contact).post(receive))
        .route("/sell", get(contact).post(receive))
        .layer(DefaultBodyLimit::max(32 * 1024 * 1024))
}
