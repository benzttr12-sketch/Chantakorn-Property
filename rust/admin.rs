use super::*;
use screens::{field, page, select};
const MENU: [(&str, &str); 11] = [
    ("properties", "ประกาศ"),
    ("properties/new", "เพิ่มหรือแก้ไขทรัพย์"),
    ("inquiries", "ผู้สนใจ"),
    ("agents", "นายหน้า"),
    ("users", "สมาชิก"),
    ("portfolio", "ผลงาน"),
    ("reviews", "รีวิว"),
    ("work-phases", "ขั้นตอนงาน"),
    ("automation", "เตรียมโพสต์"),
    ("settings", "ตั้งค่า"),
    ("valuation", "ประเมินที่ดิน"),
];
const STATUSES: [(&str, &str); 4] = [
    ("new", "ใหม่"),
    ("contacted", "ติดต่อแล้ว"),
    ("viewing", "นัดชม"),
    ("closed", "ปิดงาน"),
];
async fn inbox(a: &App, user: &auth::User) -> Res<Markup> {
    let rows = if firestore::enabled(a) {
        firestore::list(a, user, "inquiries").await?
    } else {
        a.docs("inquiries")?
    };
    Ok(html! {@for p in &rows{
        @let d=&p["consignment_details"];
        article.panel{small{(s(p,"created_at"))" · "(s(p,"inquiry_type"))}h3{(s(p,"name"))" · "(s(p,"phone"))" · "(s(p,"line_id"))}
            b{(s(p,"property_title"))}p.pre{(s(p,"message"))}
            @if d.is_object(){p{(s(d,"property_type"))" · "(catalog::location(d))" · "(catalog::money(catalog::amount(d,"expected_price")))" บาท"}
                @if d["land_size_unit"]=="sq_wah"{p{(area::label(catalog::amount(d,"land_size")))}}
                div.thumbs{@for photo in d["photos"].as_array().into_iter().flatten().filter_map(V::as_str){
                    @let url=format!("/admin/media/{photo}");
                    a href=(url){img loading="lazy" src=(url) alt="ภาพฝากขาย";}}
                }
            }
            form.row method="post"{input type="hidden" name="id" value=(s(p,"id"));(select("status","ติดตาม",&STATUSES,s(p,"status"),false))button{"อัปเดต"}}
        }
    }})
}
fn validate_portfolio(v: &V) -> Res<V> {
    let rev = v["revision"]
        .as_u64()
        .filter(|n| *n < 9007199254740991)
        .ok_or(INVALID)?;
    let rows = v["items"]
        .as_array()
        .filter(|i| i.len() <= 50)
        .ok_or(INVALID)?;
    let mut ids = std::collections::HashSet::new();
    let mut clean = vec![];
    for r in rows {
        let id = required(s(r, "id"), 100)?;
        let date = s(r, "completedOn");
        if !ids.insert(id)
            || !safe_id(id)
            || !r["published"].is_boolean()
            || date.len() != 10
            || date < "2000-01-01"
            || date > "2100-12-31"
            || chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err()
        {
            return Err(INVALID);
        }
        clean.push(json!({"id":id,"completedOn":date,"title":required(s(r,"title"),120)?,"description":required(s(r,"description"),1200)?,"published":r["published"]}));
    }
    Ok(json!({"revision":rev+1,"items":clean}))
}
async fn update_portfolio(a: &App, v: &V) -> Res<V> {
    let out = validate_portfolio(v)?;
    if firestore::enabled(a) {
        return firestore::portfolio(a, Some(&out)).await;
    }
    if a.db()?.execute("UPDATE documents SET data=? WHERE kind='portfolio' AND id='v1' AND json_extract(data,'$.revision')=?",params![out.to_string(),v["revision"].as_u64()])?!=1{return Err(CONFLICT)}
    Ok(out)
}
fn users(a: &App) -> Res<Markup> {
    let db = a.db()?;
    let mut stmt = db.prepare("SELECT id,email,name,role FROM members ORDER BY email")?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(
        html! {@for (id,email,name,role) in rows{form.panel.row method="post"{input type="hidden" name="id" value=(id);span{(name)" "(email)}(select("role","สิทธิ์",&[("USER","สมาชิก"),("AGENT","นายหน้า"),("ADMIN","ผู้ดูแล")],&role,false))button{"บันทึก"}}}},
    )
}
async fn collection(a: &App, k: &str) -> Res<Markup> {
    let state = if k == "portfolio" {
        firestore::portfolio(a, None).await?
    } else {
        V::Null
    };
    let mut data = if k == "portfolio" {
        state["items"].as_array().cloned().ok_or(DOWN)?
    } else {
        a.docs(k)?
    };
    data.insert(0, json!({}));
    Ok(html! {@for item in &data{form.panel.grid method="post"{
        input type="hidden" name="revision" value=(state["revision"].to_string());
        input type="hidden" name="id" value=(s(item,"id"));
        @if k=="agents"{(field("name","ชื่อนายหน้า",s(item,"name")))(field("phone","โทรศัพท์",s(item,"phone")))(field("line_id","LINE",s(item,"line_id")))}
        @else{
            (field("title",match k{"reviews"=>"ผู้รีวิว","settings"=>"หัวข้อข้อมูลติดต่อ","portfolio"=>"ชื่อผลงาน",_=>"ชื่องาน"},s(item,"title")))
            @if k=="portfolio"{label{"วันที่เสร็จ" input type="date" name="completedOn" required value=(s(item,"completedOn"));}}
            label.wide{"รายละเอียด" textarea name="description"{(s(item,"description"))}}
        }
        label{input type="checkbox" name="published" checked[item["published"]==true];" "(if k=="work-phases"{"เสร็จแล้ว"}else{"แสดงบนเว็บไซต์"})}
        button{(if s(item,"id").is_empty(){"เพิ่ม"}else{"บันทึก"})}
        @if !s(item,"id").is_empty(){details{summary{"ลบ"}button name="remove" value="yes" formnovalidate{"ยืนยันลบ"}}}
    }}})
}
async fn dashboard(
    State(a): State<App>,
    h: HeaderMap,
    OriginalUri(uri): OriginalUri,
    Query(q): Query<Fields>,
) -> Web {
    let key = uri
        .path()
        .trim_end_matches('/')
        .trim_start_matches("/admin")
        .trim_start_matches('/');
    let user = auth::staff(&a, &h, matches!(key, "users" | "settings" | "portfolio")).await?;
    let title = MENU
        .iter()
        .find(|m| m.0 == key)
        .map_or("จัดการเว็บไซต์", |m| m.1);
    let content = match key {
        "" => {
            html! {section.panel{h2{"สวัสดี "(user.name)}@if !firestore::enabled(&a){p{"คำขอใหม่ "(a.docs("inquiries")?.iter().filter(|r|r["status"]=="new").count())" รายการ"}}p{"แคตตาล็อก "(if a.worker.is_some(){"Cloudflare"}else{"SQLite"})}a.btn href="/admin/inquiries"{"ดูผู้สนใจ"}}}
        }
        "properties" => editor::properties(&a, &user, &q).await?,
        "properties/new" => editor::form(&a, &user, &q).await?,
        "inquiries" => inbox(&a, &user).await?,
        "users" if a.firebase.is_some() => {
            let profiles = firestore::list(&a, &user, "profiles").await?;
            html! {@for p in &profiles{form.panel.row method="post"{
                input type="hidden" name="id" value=(s(p,"id"));span{(s(p,"full_name"))" · "(s(p,"email"))}
                (select("role","สิทธิ์",&[("USER","สมาชิก"),("AGENT","นายหน้า"),("ADMIN","ผู้ดูแล")],s(p,"role"),false))
                @if s(p,"id")!=user.id{button{"บันทึก"}}
            }}}
        }
        "users" => users(&a)?,
        "agents" if a.worker.is_some() => {
            let rows = editor::agents(&a, &user).await?;
            html! {@for p in rows{article.panel{b{(s(&p,"name"))}p{(s(&p,"phone"))" · "(s(&p,"line_id"))}}}}
        }
        "automation" => {
            let items = catalog::all(&a).await?;
            html! {@for p in items{article.panel{h3{(s(&p,"title"))}textarea rows="6" readonly{(line::caption(&a,&p))}}}}
        }
        "agents" | "reviews" | "work-phases" | "settings" | "portfolio" => {
            collection(&a, key).await?
        }
        _ => return Err(MISSING),
    };
    Ok(page(
        title,
        html! {h1{(title)}nav.links.panel{a href="/admin"{"ภาพรวม"}@for(k,l)in MENU{
            @if user.admin()||!matches!(k,"users"|"settings"|"portfolio"|"properties/new"){a href=(format!("/admin/{k}")){(l)}}
        }}(content)},
    ))
}
async fn change(
    State(a): State<App>,
    h: HeaderMap,
    OriginalUri(uri): OriginalUri,
    Form(f): Form<Fields>,
) -> Web {
    let k = uri
        .path()
        .trim_end_matches('/')
        .trim_start_matches("/admin/");
    let u = auth::staff(&a, &h, matches!(k, "users" | "settings" | "portfolio")).await?;
    let id = if val(&f, "id").is_empty() {
        uid()
    } else {
        val(&f, "id").to_owned()
    };
    if !safe_id(&id) {
        return Err(INVALID);
    }
    let remove = val(&f, "remove") == "yes";
    match k {
        "inquiries" => {
            let status = val(&f, "status");
            if !STATUSES.iter().any(|t| t.0 == status) {
                return Err(INVALID);
            }
            if firestore::enabled(&a){firestore::update(&a,&u,"inquiries",&id,"status",status).await?;}
            else if a.db()?.execute("UPDATE documents SET data=json_set(data,'$.status',?) WHERE kind='inquiries' AND id=?",params![status,id])?!=1{return Err(MISSING)}
        }
        "users" => {
            let role = val(&f, "role");
            if id == u.id || !matches!(role, "USER" | "AGENT" | "ADMIN") {
                return Err(DENIED);
            }
            if a.firebase.is_some() {
                firestore::update(&a, &u, "profiles", &id, "role", role).await?
            } else if a
                .db()?
                .execute("UPDATE members SET role=? WHERE id=?", params![role, id])?
                != 1
            {
                return Err(MISSING);
            }
        }
        "agents" if a.worker.is_some() => return Err(DENIED),
        "portfolio" | "reviews" | "agents" | "settings" | "work-phases" => {
            let mut item = json!({"id":id,"published":f.contains_key("published")});
            if !remove {
                if k == "agents" {
                    item["name"] = json!(required(val(&f, "name"), 120)?);
                    item["phone"] = json!(required(val(&f, "phone"), 30)?);
                    item["line_id"] = json!(val(&f, "line_id"))
                } else {
                    item["title"] = json!(required(val(&f, "title"), 120)?);
                    item["description"] = json!(required(val(&f, "description"), 1200)?);
                    item["completedOn"] = json!(val(&f, "completedOn"))
                }
            }
            if k == "portfolio" {
                let mut state = firestore::portfolio(&a, None).await?;
                if state["revision"].as_u64() != val(&f, "revision").parse().ok() {
                    return Err(CONFLICT);
                }
                let items = state["items"].as_array_mut().ok_or(DOWN)?;
                items.retain(|v| v["id"] != id);
                if !remove {
                    items.insert(0, item)
                }
                update_portfolio(&a, &state).await?;
            } else if remove {
                a.db()?.execute(
                    "DELETE FROM documents WHERE kind=? AND id=?",
                    params![k, id],
                )?;
            } else {
                a.put(k, &id, &item)?
            }
        }
        _ => return Err(DENIED),
    }
    Ok(go(&format!("/admin/{k}")))
}
pub fn routes() -> Router<App> {
    let mut r = Router::new().route("/admin", get(dashboard));
    for (k, _) in MENU {
        if matches!(k, "valuation" | "properties/new") {
            continue;
        }
        r = r.route(&format!("/admin/{k}"), get(dashboard).post(change));
    }
    r.route("/admin/properties/new",get(dashboard).post(editor::save).layer(DefaultBodyLimit::max(32*1024*1024)))
        .route("/admin/media/{id}",get(|State(a):State<App>,Path(id):Path<String>,h:HeaderMap|async move{
            let user=auth::staff(&a,&h,false).await?;
            let data:Vec<u8>=if firestore::enabled(&a){firestore::image(&a,&user,&id).await?}else{a.db()?.query_row("SELECT m.bytes FROM media m JOIN documents d ON m.owner=d.id WHERE m.private=1 AND m.id=? AND d.kind='inquiries'",[id],|r|r.get(0)).optional()?.ok_or(MISSING)?};
            Ok::<_,Failure>(([("content-type","image/jpeg")],data))
        }))
        .route("/api/portfolio",get(|State(a):State<App>,h:HeaderMap,Query(q):Query<Fields>|async move{
            let mut state=firestore::portfolio(&a,None).await?;
            if val(&q,"admin")=="1"{auth::staff(&a,&h,true).await?;state["readOnly"]=json!(false);return Ok::<_,Failure>(Json(state))}
            let items=state["items"].as_array_mut().ok_or(DOWN)?;items.retain(|p|p["published"]==true);
            Ok(Json(json!({"items":items})))
        }).put(|State(a):State<App>,h:HeaderMap,Json(v):Json<V>|async move{
            auth::staff(&a,&h,true).await?;
            update_portfolio(&a,&v).await.map(Json)
        }).layer(DefaultBodyLimit::max(512*1024)))
}
