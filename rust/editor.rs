use super::*;
use auth::User;
use catalog::{amount, json_body, money, TYPES};
use screens::{field, land_fields, select};
async fn worker(a: &App, u: &User, method: Method, path: &str) -> Res<reqwest::RequestBuilder> {
    if u.token.is_empty() {
        return Err(Failure(403, "บัญชี Cloudflare ต้องเข้าสู่ระบบผ่าน Firebase"));
    }
    if method != Method::GET && (!a.writes || !u.admin()) {
        return Err(Failure(403, "ยังไม่ได้เปิดให้เขียนข้อมูล Cloudflare"));
    }
    let base = a.worker.as_ref().ok_or(DOWN)?;
    Ok(a.http
        .request(method, format!("{base}/v1/{path}"))
        .header("origin", &a.origin)
        .bearer_auth(&u.token))
}
pub async fn agents(a: &App, u: &User) -> Res<Vec<V>> {
    if a.worker.is_none() {
        return a.docs("agents");
    }
    let data = json_body(
        worker(a, u, Method::GET, "admin/agents?limit=100")
            .await?
            .send()
            .await?,
    )
    .await?;
    data["data"].as_array().cloned().ok_or(DOWN)
}
pub async fn properties(a: &App, u: &User, q: &Fields) -> Res<Markup> {
    let (items, cursor) = if a.worker.is_some() {
        let mut r = worker(a, u, Method::GET, "admin/properties?limit=24").await?;
        if let Some(c) = q.get("cursor") {
            r = r.query(&[("cursor", c)])
        }
        let data = json_body(r.send().await?).await?;
        (
            data["data"].as_array().cloned().ok_or(DOWN)?,
            s(&data, "next_cursor").to_string(),
        )
    } else {
        (a.docs("properties")?, String::new())
    };
    Ok(html! {
        @if u.admin(){a.btn href="/admin/properties/new"{"เพิ่มประกาศ"}}
        @for p in &items{div.panel.row{
            div{small{(s(p,"code"))" · "(if p["published"]==true{"เผยแพร่แล้ว"}else{"ฉบับร่าง"})}h3{(s(p,"title"))}p{(money(amount(p,"price")))" บาท"}}
            @if u.admin() && safe_id(s(p,"id")){a.outline href=(format!("/admin/properties/new?id={}",s(p,"id"))){"แก้ไข"}}
        }}
        @if !cursor.is_empty(){a.btn href=(format!("?cursor={cursor}")){"หน้าถัดไป"}}
    })
}
pub async fn form(a: &App, u: &User, q: &Fields) -> Res<Markup> {
    if !u.admin() {
        return Err(DENIED);
    }
    let id = val(q, "id");
    let p = if id.is_empty() {
        json!({"province":"สงขลา","status":"sale","property_type":"land"})
    } else {
        if !safe_id(id) {
            return Err(INVALID);
        }
        if a.worker.is_some() {
            json_body(
                worker(a, u, Method::GET, &format!("admin/properties/{id}"))
                    .await?
                    .send()
                    .await?,
            )
            .await?["data"]
                .clone()
        } else {
            a.doc("properties", id)?
        }
    };
    let agents = agents(a, u).await?;
    let number = |key: &str| p[key].as_f64().map(|n| n.to_string()).unwrap_or_default();
    Ok(
        html! {form.panel.grid method="post" enctype="multipart/form-data" action="/admin/properties/new"{
            input type="hidden" name="id" value=(id);input type="hidden" name="revision" value=(s(&p,"updated_at"));
            label.wide{"ชื่อประกาศ" input name="title" minlength="5" maxlength="180" required value=(s(&p,"title"));}
            (field("slug","ชื่อในลิงก์ (เว้นว่างเพื่อสร้างใหม่)",s(&p,"slug")))
            (select("property_type","ประเภท",&TYPES,s(&p,"property_type"),false))
            (select("status","สถานะ",&[("sale","ขาย"),("rent","ให้เช่า")],s(&p,"status"),false))
            (field("price","ราคา (บาท)",&number("price")))
            @for(k,l)in[("province","จังหวัด"),("district","อำเภอ"),("subdistrict","ตำบล"),("address","ที่อยู่")]{(field(k,l,s(&p,k)))}
            (land_fields(amount(&p,"land_size")))
            @for(k,l)in[("usable_area","พื้นที่ใช้สอย (ตร.ม.)"),("bedrooms","ห้องนอน"),("bathrooms","ห้องน้ำ"),("parking","ที่จอดรถ"),("latitude","ละติจูด"),("longitude","ลองจิจูด")]{
                @let v=number(k);
                (field(k,l,if (k=="latitude"||k=="longitude") && p["coordinates_available"]==false || (k=="usable_area"&&v=="0"){""}else{&v}))
            }
            label{"นายหน้า" select name="agent_id"{option value=""{"ยังไม่ระบุ"}
                @if !s(&p,"agent_id").is_empty()&&!agents.iter().any(|r|r["id"]==p["agent_id"]){option selected value=(s(&p,"agent_id")){"คงนายหน้าปัจจุบัน"}}
                @for agent in &agents{option value=(s(agent,"id")) selected[p["agent_id"]==agent["id"]]{(s(agent,"name"))}}
            }}
            label.wide{"รายละเอียด" textarea rows="7" name="description"{(s(&p,"description"))}}
            label.wide{"หมายเหตุภายใน" textarea name="internal_notes"{(s(&p,"internal_notes"))}}
            label.wide{"เพิ่มภาพ JPG, PNG, WebP ไม่เกิน 2 MB ต่อภาพ" input type="file" name="photos" multiple accept="image/jpeg,image/png,image/webp";}
            label{input type="checkbox" name="featured" checked[p["featured"]==true];" ทรัพย์แนะนำ"}
            label{input type="checkbox" name="published" checked[p["published"]==true];" เผยแพร่"}
            button{"บันทึกประกาศ"}
            @if !id.is_empty(){details.wide{summary{"นำประกาศออก"}button name="remove" value="yes"{"ยืนยันนำประกาศออก"}}}
        }},
    )
}
fn fields(f: &Fields) -> Res<V> {
    let title = required(val(f, "title"), 180)?;
    if title.chars().count() < 5
        || !TYPES.iter().any(|t| t.0 == val(f, "property_type"))
        || !matches!(val(f, "status"), "sale" | "rent")
    {
        return Err(INVALID);
    }
    let slug = if val(f, "slug").is_empty() {
        uid()
    } else {
        val(f, "slug").to_owned()
    };
    if !safe_id(&slug) {
        return Err(INVALID);
    }
    let mut v = json!({"title":title,"slug":slug,"price":area::price(val(f,"price")).ok_or(INVALID)?,
        "property_type":val(f,"property_type"),"status":val(f,"status"),"province":required(val(f,"province"),100)?,
        "district":required(val(f,"district"),100)?,"subdistrict":val(f,"subdistrict"),"address":val(f,"address"),
        "description":val(f,"description"),"internal_notes":val(f,"internal_notes"),"land_size":leads::input_area(f)?.unwrap_or(0.),
        "usable_area":leads::usable(f)?.unwrap_or(0.),"published":f.contains_key("published"),"featured":f.contains_key("featured"),
        "agent_id":f.get("agent_id").filter(|v|!v.is_empty())});
    for k in ["bedrooms", "bathrooms", "parking"] {
        let n = val(f, k);
        v[k] = json!(if n.is_empty() {
            0
        } else {
            n.parse::<u16>().ok().filter(|n| *n <= 500).ok_or(INVALID)?
        })
    }
    for (k, max) in [("latitude", 90.), ("longitude", 180.)] {
        v[k] = if val(f, k).is_empty() {
            V::Null
        } else {
            json!(val(f, k)
                .parse::<f64>()
                .ok()
                .filter(|n| n.abs() <= max)
                .ok_or(INVALID)?)
        };
    }
    if v["latitude"].is_null() != v["longitude"].is_null() {
        return Err(INVALID);
    }
    Ok(v)
}
async fn remote_save(
    a: &App,
    u: &User,
    id: &str,
    revision: &str,
    mut updates: V,
    files: Vec<Vec<u8>>,
) -> Res<()> {
    let publish = updates["published"] == true;
    let new = id.is_empty();
    if new {
        updates["published"] = json!(false)
    }
    if !new && !files.is_empty() && publish {
        return Err(Failure(400, "บันทึกเป็นฉบับร่างก่อนเพิ่มรูป แล้วจึงเผยแพร่"));
    }
    let request = if new {
        worker(a, u, Method::POST, "admin/properties")
            .await?
            .json(&updates)
    } else {
        worker(a, u, Method::PATCH, &format!("admin/properties/{id}"))
            .await?
            .json(&json!({"updates":updates,"expected_updated_at":revision}))
    };
    let data = json_body(request.send().await?).await?;
    let id = s(&data["data"], "id");
    if !safe_id(id) {
        return Err(DOWN);
    }
    let mut version = s(&data["data"], "updated_at").to_owned();
    if !files.is_empty() {
        let count = files.len();
        let session = json_body(
            worker(
                a,
                u,
                Method::POST,
                &format!("media/properties/{id}/sessions?uploads={count}"),
            )
            .await?
            .send()
            .await?,
        )
        .await?;
        let key = s(&session, "session_id");
        if session["owner_id"] != id || Uuid::parse_str(key).is_err() {
            return Err(DOWN);
        }
        let mut cover = None;
        for file in files {
            let res = worker(a, u, Method::POST, &format!("media/properties/{id}"))
                .await?
                .header("x-upload-session", key)
                .header("content-type", "image/jpeg")
                .body(file)
                .send()
                .await?;
            let uploaded = json_body(res)
                .await
                .map_err(|_| Failure(503, "บันทึกประกาศแล้ว แต่แนบรูปไม่ครบ โปรดตรวจฉบับร่าง"))?;
            let media = required(s(&uploaded, "media_id"), 64)?.to_owned();
            if cover.is_none() {
                cover = Some(media)
            }
        }
        if s(&data["data"], "cover_image").is_empty() {
            let payload = json!({"updates":{"featured":updates["featured"]},"expected_updated_at":version,"cover_media_id":cover});
            let res = worker(a, u, Method::PATCH, &format!("admin/properties/{id}"))
                .await?
                .json(&payload)
                .send()
                .await?;
            version = s(&json_body(res).await?["data"], "updated_at").into();
        }
    }
    if publish && new {
        let res = worker(a, u, Method::PATCH, &format!("admin/properties/{id}"))
            .await?
            .json(&json!({"updates":{"published":true},"expected_updated_at":version}))
            .send()
            .await?;
        json_body(res).await?;
    }
    Ok(())
}
pub fn local_save(a: &App, f: &Fields, files: Vec<Vec<u8>>) -> Res<String> {
    let new = val(f, "id").is_empty();
    let id = if new { uid() } else { val(f, "id").to_owned() };
    let mut p = fields(f)?;
    if !s(&p, "agent_id").is_empty() {
        let agent = a.doc("agents", s(&p, "agent_id"))?;
        if agent["published"] == true {
            p["agent"] = agent
        }
    }
    let mut db = a.db()?;
    let tx = db.transaction()?;
    let old = if new {
        json!({"created_at":stamp(),"code":format!("CK-{}",id[..8].to_uppercase()),"images":[]})
    } else {
        let raw: String = tx
            .query_row(
                "SELECT data FROM documents WHERE kind='properties' AND id=?",
                [&id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(MISSING)?;
        let old: V = serde_json::from_str(&raw).map_err(|_| DOWN)?;
        if s(&old, "updated_at") != val(f, "revision") {
            return Err(CONFLICT);
        }
        old
    };
    p["code"] = old["code"].clone();
    p["id"] = json!(id);
    p["created_at"] = old["created_at"].clone();
    p["updated_at"] = json!(stamp());
    p["coordinates_available"] = json!(!p["latitude"].is_null());
    let mut photos = old["images"].as_array().cloned().unwrap_or_default();
    if photos.len() + files.len() > 60 {
        return Err(INVALID);
    }
    for bytes in files {
        let mid = uid();
        tx.execute(
            "INSERT INTO media VALUES (?,?,0,?)",
            params![mid, id, bytes],
        )?;
        photos.push(json!(format!("/media/{mid}")))
    }
    p["cover_image"] = photos.first().cloned().unwrap_or(json!(""));
    p["images"] = json!(photos);
    tx.execute("INSERT INTO documents VALUES('properties',?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data",params![id,p.to_string()]).map_err(|_|CONFLICT)?;
    tx.commit()?;
    Ok(id)
}
pub async fn save(State(a): State<App>, h: HeaderMap, m: axum::extract::Multipart) -> Web {
    let u = auth::staff(&a, &h, true).await?;
    let (f, files) = leads::parse(&a, m).await?;
    let id = val(&f, "id");
    let revision = val(&f, "revision");
    if !id.is_empty() && (!safe_id(id) || revision.is_empty()) {
        return Err(INVALID);
    }
    if val(&f, "remove") == "yes" {
        if id.is_empty() {
            return Err(INVALID);
        }
        if a.worker.is_some() {
            let req = worker(&a, &u, Method::DELETE, &format!("admin/properties/{id}")).await?;
            json_body(
                req.json(&json!({"expected_updated_at":revision}))
                    .send()
                    .await?,
            )
            .await?;
        } else {
            let mut db = a.db()?;
            let tx = db.transaction()?;
            if tx.execute("DELETE FROM documents WHERE kind='properties' AND id=? AND json_extract(data,'$.updated_at')=?",params![id,revision])?!=1{return Err(CONFLICT)}
            tx.execute("DELETE FROM media WHERE owner=? AND private=0", [id])?;
            tx.commit()?;
        }
    } else if a.worker.is_some() {
        remote_save(&a, &u, id, revision, fields(&f)?, files).await?
    } else {
        local_save(&a, &f, files)?;
    }
    Ok(go("/admin/properties"))
}
