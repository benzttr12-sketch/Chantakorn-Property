use super::*;
use catalog::{amount, images, kind, link, location, money, TYPES};
pub const LINE: &str = "https://lin.ee/NMSe28T3";
pub fn page(title: &str, body: Markup) -> Response {
    shell(title, body, None)
}
fn shell(title: &str, body: Markup, meta: Option<(&App, &V)>) -> Response {
    Html(html!{
        (maud::DOCTYPE)
        html lang="th"{
        head{
            meta charset="utf-8";meta name="viewport" content="width=device-width, initial-scale=1";
            title{(title)" | Chantakorn Property"}
            link rel="stylesheet" href="/site.css";link rel="icon" href="/favicon.svg";
            meta property="og:title" content=(title);
            @if let Some((a,p))=meta{
                @let url=format!("{}{}",a.origin,link(p));
                link rel="canonical" href=(url);meta property="og:url" content=(url);
                meta property="og:description" content=(format!("{} บาท · {}",money(amount(p,"price")),location(p)));
                @if let Some(img)=images(p).first(){meta property="og:image" content=(if img.starts_with('/') {format!("{}{}",a.origin,img)}else{img.to_string()});}
            }
        }
        body{
            @if view_mode()==Mode::Staging{
                div.test-notice role="status"{"ระบบทดสอบบริการภายนอก · ใช้บัญชีและข้อมูลสำหรับทดสอบเท่านั้น"}
            } @else if view_mode()==Mode::Demo{
                div.test-notice role="status"{"ระบบทดสอบในเครื่อง · ใช้ข้อมูลสมมติเท่านั้น ข้อมูลทั้งหมดจะหายเมื่อปิดโปรแกรม"}
            } @else if view_mode()==Mode::Preview{
                div.test-notice role="status"{"ตัวอย่างเว็บ Rust · ดูประกาศได้อย่างเดียว ปิดการส่งข้อมูลและเข้าสู่ระบบ"}
            }
            header{nav.wrap{
                a.brand href="/"{img src="/favicon.svg" alt="";span{"CHANTAKORN" small{"PROPERTY"}}}
                div.links{a href="/buy"{"ซื้อ"}a href="/rent"{"เช่า"}a href="/sell"{"ฝากขาย"}a href="/services"{"บริการ"}a href="/land-valuation"{"ราคาประเมิน"}a href="/favorites"{"รายการโปรด"}}
                @if view_mode()==Mode::Preview{a.outline href="/properties"{"ค้นหาทรัพย์"}}@else{a.outline href="/profile"{"บัญชีของฉัน"}}
            }}
            main.wrap{(body)}
            footer{div.wrap.row{div{b{"Chantakorn Property"}p{"หาดใหญ่ · สงขลา"}}div.links{
                a href="/about"{"เกี่ยวกับเรา"} a href="/portfolio"{"ผลงาน"}a href="/contact"{"ติดต่อ"} a href="tel:0816040097"{"081-604-0097"} a href=(LINE){"LINE @930xzcyi"}
            }}}
        }}
    }.into_string()).into_response()
}
pub fn field(name: &str, label: &str, v: &str) -> Markup {
    html! {label{(label)input name=(name) value=(v);}}
}
pub fn select(
    name: &str,
    label: &str,
    values: &[(&str, &str)],
    current: &str,
    empty: bool,
) -> Markup {
    html! {label{(label) select name=(name){
        @if empty{option value=""{"ทั้งหมด"}}
        @for (key,l) in values{option value=(key) selected[*key==current]{(l)}}
    }}}
}
pub fn land_fields(total: f64) -> Markup {
    let (r, n, w) = area::parts(total);
    html! {fieldset.wide{legend{"เนื้อที่ดิน"}div.triple{
        @for (name,label,num) in [("rai","ไร่",r.to_string()),("ngan","งาน",n.to_string()),("wah","ตารางวา",w.to_string())]{
            label{(label)input name=(name) inputmode="decimal" value=(if total>0.{&num}else{""}) placeholder="0";}
        }
    }}}
}
fn filters(f: &Fields) -> Markup {
    html! {form.search action="/properties"{
        label{"ทำเลหรือรหัสทรัพย์" input name="searchQuery" placeholder="เช่น คลองหอยโข่ง" value=(val(f,"searchQuery"));}
        (select("status","ต้องการ",&[("sale","ซื้อ"),("rent","เช่า")],val(f,"status"),true))
        (select("type","ประเภททรัพย์",&TYPES,val(f,"type"),true))
        label{"งบสูงสุด (บาท)" input name="maxPrice" inputmode="numeric" value=(val(f,"maxPrice")) placeholder="ไม่จำกัด";}
        button{"ค้นหาทรัพย์"}
        details.wide{summary{"ตัวกรองเพิ่มเติมและการเรียงลำดับ"}div.grid{
            @for(k,l)in[("province","จังหวัด"),("district","อำเภอ"),("subdistrict","ตำบล"),("minPrice","ราคาต่ำสุด"),("bedrooms","ห้องนอนขั้นต่ำ"),("bathrooms","ห้องน้ำขั้นต่ำ")]{(field(k,l,val(f,k)))}
            (select("sortBy","เรียงตาม",&[("newest","ใหม่ล่าสุด"),("price_asc","ราคาต่ำไปสูง"),("price_desc","ราคาสูงไปต่ำ"),("popular","ทรัพย์แนะนำ")],val(f,"sortBy"),false))
        }}
    }}
}
fn card(p: &V) -> Markup {
    html! {a.card href=(link(p)){
        div.cover{
            @if let Some(url)=images(p).first(){img loading="lazy" src=(url) alt=(s(p,"title"));} @else{span{"รอรูปทรัพย์"}}
            b{(if p["status"]=="rent"{"ให้เช่า"}else{"ขาย"})" · "(kind(p))}
        }
        article{
            small{(location(p))}
            h3{(s(p,"title"))}
            div.price{(money(amount(p,"price")))" บาท" @if p["status"]=="rent"{"/เดือน"}}
            div.facts{
                @if amount(p,"land_size")>0.{span{(area::label(amount(p,"land_size")))}}
                @for(k,l)in[("bedrooms"," นอน"),("bathrooms"," น้ำ"),("usable_area"," ตร.ม.")]{@if amount(p,k)>0.{span{(amount(p,k))(l)}}}
            }
        }
    }}
}
fn cards(items: &[V]) -> Markup {
    html! {@if items.is_empty(){p.panel{"ไม่พบประกาศที่ตรงกับเงื่อนไข " a href="/properties"{"ดูทรัพย์ทั้งหมด"}}} @else{div.cards{@for p in items{(card(p))}}}}
}
async fn works(a: &App) -> Res<Markup> {
    let state = firestore::portfolio(a, None).await?;
    Ok(
        html! {div.cards{@for item in state["items"].as_array().into_iter().flatten().filter(|i|i["published"]==true){
            article.panel{small{(s(item,"completedOn"))}h3{(s(item,"title"))}p{(s(item,"description"))}}
        }}},
    )
}
async fn browse(
    State(a): State<App>,
    OriginalUri(uri): OriginalUri,
    Query(mut f): Query<Fields>,
) -> Web {
    let path = uri.path().trim_end_matches('/');
    let home = path.is_empty();
    let title = match path {
        "" => "บ้านและที่ดิน หาดใหญ่–สงขลา",
        "/buy" => {
            f.insert("status".into(), "sale".into());
            "ทรัพย์ขาย"
        }
        "/rent" => {
            f.insert("status".into(), "rent".into());
            "ทรัพย์ให้เช่า"
        }
        _ => "ค้นหาทรัพย์",
    };
    if let Some(q) = f.remove("q") {
        f.entry("searchQuery".into()).or_insert(q);
    }
    let result = catalog::list(&a, &f, if home { 12 } else { 24 }).await;
    if !home {
        if let Err(e) = &result {
            return Err(*e);
        }
    }
    let content = html! {
        @if home{
            section.hero{
                video autoplay muted loop playsinline preload="metadata" poster="/images/singhanakhon_land.jpg" aria-hidden="true"{source src="/videos/chantakorn-home-reveal.mp4" type="video/mp4";}
                div{small{"CHANTAKORN PROPERTY"}h1{"บ้านและที่ดิน" br;em{"หาดใหญ่–สงขลา"}}p{"เลือกซื้อ เช่า หรือฝากขายกับทีมงานในพื้นที่"}a.btn href="/sell"{"ฝากขายกับเรา ↗"}}
            }
        }@else{h1{(title)}}
        (filters(&f))
        @if home{div.row{h2{"ทรัพย์ล่าสุด"}a href="/properties"{"ดูทั้งหมด →"}}}
        @if let Ok(page)=result{
            (cards(&page.items))
            @if !page.next.is_empty(){
                form.next action="/properties"{
                    @for(k,v) in &f{@if k!="cursor"{input type="hidden" name=(k) value=(v);}}
                    input type="hidden" name="cursor" value=(page.next);button{"ดูทรัพย์ถัดไป →"}
                }
            }
            @if home{
                @let mut seen=std::collections::HashSet::new();
                @for p in &page.items{
                    @if !s(&p["agent"],"name").is_empty() && seen.insert(s(&p["agent"],"name")){
                        div.row.panel{h3{(s(&p["agent"],"name"))}span{(s(&p["agent"],"phone"))} a href=(link(p)){"ดูทรัพย์ของนายหน้า →"}}
                    }
                }
            }
        }@else{p.panel{"โหลดรายการไม่ได้ในขณะนี้ " a href="/"{"ลองอีกครั้ง"}" หรือโทร 081-604-0097"}}
        @if home{
            h2{"ผลงานที่ผ่านมา"}(works(&a).await.unwrap_or_else(|_|html!{p{"โหลดผลงานไม่ได้ในขณะนี้"}}))
            section.panel{div.row{h2{"เครื่องมือคำนวณ"}a href="/land-valuation"{"ค้นหาราคาประเมินสงขลา →"}}(utilities::calc_form(&Fields::new()))}
            @for r in a.docs("reviews")?.iter().filter(|r|r["published"]==true).take(6){article.panel{h3{(s(r,"title"))}p{(s(r,"description"))}}}
            div.row.panel id="booking-section"{h2{"ต้องการให้ช่วยหาทรัพย์?"}a.btn href="/contact"{"คุยกับทีมงาน"}}
        }
    };
    Ok(page(title, content))
}
fn cookie<'a>(h: &'a HeaderMap, key: &str) -> &'a str {
    h.get("cookie")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("")
        .split(';')
        .filter_map(|x| x.trim().split_once('='))
        .find(|(k, _)| *k == key)
        .map_or("", |(_, v)| v)
}
fn saved<'a>(h: &'a HeaderMap, k: &str) -> Vec<&'a str> {
    cookie(h, k)
        .split(',')
        .filter(|v| v.is_ascii() && safe_id(v))
        .take(30)
        .collect()
}
async fn toggle(OriginalUri(uri): OriginalUri, h: HeaderMap, Form(f): Form<Fields>) -> Web {
    let key = if uri.path() == "/compare" {
        "compare"
    } else {
        "favorites"
    };
    let id = val(&f, "id");
    if !id.is_ascii() || !safe_id(id) || id.len() > 64 {
        return Err(INVALID);
    }
    let mut list = saved(&h, key);
    if list.contains(&id) {
        list.retain(|v| *v != id)
    } else {
        list.insert(0, id)
    }
    list.truncate(if key == "compare" { 3 } else { 30 });
    let mut res = go(&format!("/{key}"));
    res.headers_mut().insert(
        "set-cookie",
        format!(
            "{key}={}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000",
            list.join(",")
        )
        .parse()
        .map_err(|_| INVALID)?,
    );
    Ok(res)
}
async fn favorites(State(a): State<App>, OriginalUri(uri): OriginalUri, h: HeaderMap) -> Web {
    let compare = uri.path().starts_with("/compare");
    let key = if compare { "compare" } else { "favorites" };
    let title = if compare {
        "เปรียบเทียบทรัพย์"
    } else {
        "รายการโปรด"
    };
    let ids = saved(&h, key);
    let mut items = vec![];
    if !ids.is_empty() {
        for p in catalog::all(&a).await? {
            if ids.contains(&s(&p, "id")) {
                items.push(p)
            }
        }
    }
    Ok(page(
        title,
        html! {h1{(title)}(cards(&items))
            @if compare{div.panel{@for p in &items{p{(s(p,"title"))" · "(area::label(amount(p,"land_size")))" · "(money(amount(p,"price")))" บาท"}}}}
            a.btn href="/properties"{"เลือกทรัพย์เพิ่มเติม"}
        },
    ))
}
async fn detail(a: App, h: HeaderMap, key: &str) -> Web {
    let p = catalog::one(&a, key).await?;
    let id = s(&p, "id");
    let title = s(&p, "title");
    let photos = images(&p);
    let text = format!(
        "{}\n{}\n{} บาท\n{}{}",
        title,
        location(&p),
        money(amount(&p, "price")),
        a.origin,
        link(&p)
    );
    let share = serde_urlencoded::to_string([("url", format!("{}{}", a.origin, link(&p)))])
        .map_err(|_| INVALID)?;
    Ok(shell(
        title,
        html! {
            p{a href="/properties"{"← ทรัพย์ทั้งหมด"}" / "(kind(&p))" / "(s(&p,"code"))}
            div.split{section{
                @if !photos.is_empty(){
                    div.gallery{@for (n,src) in photos.iter().enumerate(){img id=(format!("photo-{n}")) src=(src) alt=(format!("{title} รูปที่ {}",n+1));}}
                    div.thumbs{@for(n,src) in photos.iter().enumerate(){a href=(format!("#photo-{n}")){img src=(src) alt=(format!("รูปที่ {}",n+1)) loading="lazy";}}}
                    details{summary{"เปิดรูปเพื่อบันทึก"}div.links{@for(n,src)in photos.iter().enumerate(){a href=(src) download="" target="_blank" rel="noopener"{"รูป "(n+1)}}}}
                }@else{p.panel{"ยังไม่มีภาพทรัพย์"}}
                h1{(title)}p{(location(&p))" "(s(&p,"address"))}
                p.pre{(s(&p,"description"))}
                div.facts{@for(k,l)in[("bedrooms"," ห้องนอน"),("bathrooms"," ห้องน้ำ"),("parking"," ที่จอดรถ"),("usable_area"," ตร.ม.")]{@if amount(&p,k)>0.{span{(amount(&p,k))(l)}}}
                    @for item in p["features"].as_array().into_iter().flatten().filter_map(V::as_str){span{(item)}}}
                @if p["coordinates_available"]==true{
                    a.outline href=(format!("https://www.google.com/maps/search/?api=1&query={},{}",amount(&p,"latitude"),amount(&p,"longitude"))){"เปิดแผนที่"}
                }
                @if s(&p,"video_url").starts_with("https://"){a.outline href=(s(&p,"video_url")){"ดูวิดีโอ"}}
                details.panel{summary{"ข้อความสำหรับแชร์ประกาศ"}textarea rows="6" readonly{(text)} a href=(format!("https://social-plugins.line.me/lineit/share?{share}")){"แชร์ทาง LINE"}}
            }
            aside.panel{
                small{(if p["status"]=="rent"{"ให้เช่า"}else{"ขาย"})" · "(kind(&p))}
                h2{(money(amount(&p,"price")))" บาท" @if p["status"]=="rent"{"/เดือน"}}
                @if amount(&p,"land_size")>0.{p{(area::label(amount(&p,"land_size")))}}
                @if view_mode()!=Mode::Preview{div.row{@for(k,l)in[("favorites","รายการโปรด"),("compare","เปรียบเทียบ")]{form method="post" action=(format!("/{k}")){input type="hidden" name="id" value=(id);button.outline{(if saved(&h,k).contains(&id){"ลบจาก"}else{"+ "})(l)}}}}}
                @if !s(&p["agent"],"name").is_empty(){p{(s(&p["agent"],"name"))" "(s(&p["agent"],"phone"))}}
                a.btn href="tel:0816040097"{"โทร 081-604-0097"}" " a.outline href=(LINE){"LINE"}
                @if view_mode()!=Mode::Preview{h3{"นัดชมทรัพย์"}(leads::form("viewing",id))}
            }}
        },
        Some((&a, &p)),
    ))
}
async fn info(State(a): State<App>, OriginalUri(uri): OriginalUri) -> Web {
    let (title, body) = match uri.path().trim_end_matches('/') {
        "/about" => (
            "เกี่ยวกับเรา",
            html! {h2{"Chantakorn Property"}p{"เราช่วยเจ้าของทรัพย์และผู้ซื้อในหาดใหญ่และสงขลา ตั้งแต่เตรียมประกาศ คัดเลือกทำเล นัดชม ไปจนถึงประสานงานซื้อขาย"}a.btn href="/portfolio"{"ผลงานของเรา"}
            @for agent in a.docs("agents")?.iter().filter(|r|r["published"]==true){article.panel{h3{(s(agent,"name"))}p{(s(agent,"phone"))" · "(s(agent,"line_id"))}}}},
        ),
        "/portfolio" => ("ผลงานที่ผ่านมา", works(&a).await?),
        _ => (
            "บริการของเรา",
            html! {div.cards id="consult"{@for (t,b,url) in [("ซื้อและเช่า","เลือกบ้าน ที่ดิน คอนโด และทรัพย์ลงทุนตามทำเลและงบประมาณ","/properties"),("ฝากขาย","แจ้งราคา เนื้อที่ และแนบภาพทรัพย์ให้ทีมงานติดต่อกลับ","/sell"),("ขายฝากและปิดหนี้","ติดต่อทีมงานเพื่อพูดคุยเรื่องทรัพย์ เอกสาร และเงื่อนไข","/contact")]{a.card href=(url){article{h2{(t)}p{(b)}b{"ดูรายละเอียด →"}}}}}h2{"คำถามที่พบบ่อย"}(utilities::faq_view())},
        ),
    };
    Ok(page(
        title,
        html! {h1{(title)}(body)p{a.outline href=(LINE){"ปรึกษาทีมงานทาง LINE"}}},
    ))
}
pub fn routes() -> Router<App> {
    let mut r = Router::new();
    for path in ["/", "/buy", "/rent", "/properties"] {
        r = r.route(path, get(browse))
    }
    for path in ["/services", "/about", "/portfolio"] {
        r = r.route(path, get(info))
    }
    r.route("/favorites", get(favorites).post(toggle))
        .route("/compare", get(favorites).post(toggle))
        .route(
            "/properties/detail",
            get(
                |State(a): State<App>, h: HeaderMap, Query(q): Query<Fields>| async move {
                    detail(a, h, val(&q, "slug")).await
                },
            ),
        )
        .route(
            "/properties/{key}",
            get(
                |State(a): State<App>, h: HeaderMap, Path(key): Path<String>| async move {
                    detail(a, h, &key).await
                },
            ),
        )
}
