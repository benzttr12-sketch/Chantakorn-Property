use super::*;
use catalog::money;
use screens::{field, land_fields, page};
fn faq(category: &str, query: &str) -> V {
    let data: V = serde_json::from_str(include_str!("faq.json")).expect("FAQ");
    let category = if data[category].is_array() {
        category
    } else {
        "all"
    };
    let items = &data[category];
    let mut response = json!({"success":true,"category":category,"categoryTitle":"คำถามที่พบบ่อย","faqs":items,"source":"curated-expert-database"});
    if !query.is_empty() {
        let answer = data
            .as_object()
            .into_iter()
            .flat_map(|o| o.values())
            .flat_map(|v| v.as_array().into_iter().flatten())
            .find(|i| {
                s(i, "question").contains(query)
                    || query.contains(s(i, "tag")) && !s(i, "tag").is_empty()
            });
        response["answer"] = json!(answer
            .map(|i| s(i, "answer"))
            .unwrap_or("สอบถามทีมงานได้ที่ 081-604-0097"));
    }
    response
}
pub fn faq_view() -> Markup {
    let data = faq("all", "");
    html! {@for q in data["faqs"].as_array().into_iter().flatten(){details.panel{summary{(s(q,"question"))}p{(s(q,"answer"))}}}}
}
pub fn calc_form(f: &Fields) -> Markup {
    html! {form.grid action="/valuation"{
        @for (k,l,default) in [("value","มูลค่าทรัพย์ (บาท)","3500000"),("ratio","วงเงิน (%)","60"),("rate","ดอกเบี้ยต่อปี (%)","12"),("years","ระยะเวลา (ปี)","1")]{
            (field(k,l,if f.contains_key(k){val(f,k)}else{default}))
        }
        button{"คำนวณขายฝาก–จำนอง"}
    }}
}
async fn calc(Query(f): Query<Fields>) -> Web {
    let result = if f.contains_key("value") {
        let value = area::price(val(&f, "value")).ok_or(INVALID)? as f64;
        let read = |k: &str, max: f64| {
            area::digits(val(&f, k))
                .parse::<f64>()
                .ok()
                .filter(|v| *v > 0. && *v <= max)
                .ok_or(INVALID)
        };
        let loan = (value * read("ratio", 100.)? / 100.).round();
        let months = read("years", 30.)? * 12.;
        if months.fract() != 0. {
            return Err(INVALID);
        }
        let monthly = (loan * read("rate", 100.)? / 1200.).round();
        html! {h2{"วงเงิน "(money(loan))" บาท"}p{"ดอกเบี้ยต่อเดือน "(money(monthly))" บาท · รวม "(months)" เดือน "(money(monthly*months))" บาท"}p{"รวมเงินต้นและดอกเบี้ย "(money(loan+monthly*months))" บาท"}}
    } else {
        html! {}
    };
    Ok(page(
        "คำนวณวงเงิน",
        html! {section.panel{h1{"คำนวณวงเงิน"}(calc_form(&f))(result)p{"ประมาณการแบบดอกเบี้ยคงที่ตามข้อมูลที่กรอก ยังไม่รวมค่าใช้จ่ายอื่น"}a href="/land-valuation"{"ค้นหาราคาประเมินที่ดิน →"}}},
    ))
}
fn sheet(f: &Fields) -> Res<Vec<V>> {
    let number = |k: &str, max: usize, optional: bool| -> Res<String> {
        let n = area::digits(val(f, k));
        if n.len() > max || (!optional && n.is_empty()) || !n.bytes().all(|c| c.is_ascii_digit()) {
            return Err(INVALID);
        }
        Ok(n)
    };
    let first = number("map1", 4, false)?;
    if first.len() != 4 {
        return Err(INVALID);
    }
    let key = format!(
        "{}-{}-{:0>4}",
        first,
        number("map2", 1, false)?,
        number("map3", 4, false)?
    );
    let query = [
        number("map4", 3, true)?,
        number("scale", 4, true)?,
        number("landNo", 8, false)?,
    ];
    let index: V = serde_json::from_str(include_str!("../src/data/songkhla-land-index.json"))
        .map_err(|_| DOWN)?;
    let count = index["sheets"][&key]
        .as_u64()
        .ok_or(Failure(404, "ไม่พบระวางนี้ในชุดข้อมูลสงขลา"))?;
    let version = s(&index, "version");
    if version.len() != 16 || !version.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(DOWN);
    }
    let raw = std::fs::read(format!("public/data/songkhla-land/{version}/{key}.json"))
        .map_err(|_| DOWN)?;
    if raw.len() > 2097152 {
        return Err(DOWN);
    }
    let data: V = serde_json::from_slice(&raw).map_err(|_| DOWN)?;
    if data["schemaVersion"] != 1 || data["version"] != version || data["key"] != key {
        return Err(DOWN);
    }
    let mut found = vec![];
    let mut total = 0;
    for group in data["groups"]
        .as_array()
        .filter(|l| l.len() <= 10)
        .ok_or(DOWN)?
    {
        let parts = group["reference"]
            .as_array()
            .filter(|p| p.len() == 3)
            .ok_or(DOWN)?;
        if format!(
            "{}-{}-{:0>4}",
            parts[0].as_str().ok_or(DOWN)?,
            parts[1].as_str().ok_or(DOWN)?,
            parts[2].as_str().ok_or(DOWN)?
        ) != key
        {
            return Err(DOWN);
        }
        for r in group["rows"].as_array().ok_or(DOWN)? {
            total += 1;
            if total > 20000
                || !r.as_array().is_some_and(|l| l.len() == 5)
                || !r[3].as_f64().is_some_and(|v| v > 0.)
                || !r[4]
                    .as_u64()
                    .is_some_and(|id| id >= 2 && id <= index["rowCount"].as_u64().unwrap_or(0) + 1)
            {
                return Err(DOWN);
            }
            let mut matches = true;
            for (i, q) in query.iter().enumerate() {
                let n = r[i]
                    .as_str()
                    .and_then(|v| v.parse::<u32>().ok())
                    .ok_or(DOWN)?;
                if !q.is_empty() && q.parse::<u32>().ok() != Some(n) {
                    matches = false
                }
            }
            if matches {
                found.push(r.clone())
            }
        }
    }
    if total != count {
        return Err(DOWN);
    }
    found.sort_by_key(|r| r[4].as_u64());
    Ok(found)
}
async fn lookup(Query(f): Query<Fields>) -> Web {
    let search = f.contains_key("landNo");
    let rows = if search {
        let copy = f.clone();
        tokio::task::spawn_blocking(move || sheet(&copy))
            .await
            .map_err(|_| DOWN)??
    } else {
        vec![]
    };
    let size = leads::input_area(&f)?;
    Ok(page(
        "ราคาประเมินที่ดินสงขลา",
        html! {section.panel{
            h1{"ค้นหาราคาประเมินที่ดินสงขลา"}
            p{"ข้อมูลกรมธนารักษ์ อัปเดต 10 มิถุนายน 2569 โปรดตรวจสอบรอบราคากับหน่วยงานก่อนใช้งาน"}
            form.grid{
                @for(k,l)in[("map1","ระวาง 1 (4 หลัก)"),("map2","ระวาง 2"),("map3","ระวาง 3"),("map4","ระวาง 4 (ถ้ามี)"),("scale","มาตราส่วน (ถ้ามี)"),("landNo","เลขที่ดิน")]{(field(k,l,val(&f,k)))}
                (land_fields(size.unwrap_or(0.)))button{"ค้นหาระวาง"}
            }
            @if search{
                h2{"พบ "(rows.len())" รายการ"}
                @if rows.len()>1{p{"พบหลายรายการ กรุณาเทียบระวางและมาตราส่วนให้ตรงกับเอกสาร"}}
                @for r in rows{article.panel{
                    b{(r[3])" บาท/ตร.ว."}p{"ระวางส่วนที่ 4 "(r[0].as_str().unwrap_or(""))" · มาตราส่วน 1 ต่อ "(r[1].as_str().unwrap_or(""))" · แถวต้นทาง "(r[4])}
                    @if let Some(n)=size{p{(area::label(n))" คิดเป็น " (format!("{:.2}",r[3].as_f64().unwrap_or(0.)*n))" บาท"}}
                }}
            }
            div.links{a href="https://landsmaps.dol.go.th/"{"LandsMaps"}a href="https://assessprice.treasury.go.th/"{"กรมธนารักษ์"}a href="https://catalog.treasury.go.th/dataset/land-valuation"{"ชุดข้อมูลต้นทาง"}}
        }},
    ))
}
fn caps() -> V {
    json!({"success":true,"officialDataFetched":false,"source":"manual_official_lookup","links":{"landsmaps":"https://landsmaps.dol.go.th/","treasury":"https://assessprice.treasury.go.th/"},"capabilities":{"officialLookup":"external_website","manualValuation":true,"parcelApi":false}})
}
fn coordinates(x: f64, y: f64) -> bool {
    x.abs() <= 90. && y.abs() <= 180.
}
async fn valuation(Json(v): Json<V>) -> Web {
    let size = v["landSizeSqWah"]
        .as_f64()
        .filter(|n| *n > 0. && *n <= 1e9)
        .ok_or(INVALID)?;
    let num = |k: &str| {
        if v[k].is_null() {
            Ok(None)
        } else {
            v[k].as_f64().map(Some).ok_or(INVALID)
        }
    };
    let mut out = caps();
    match (num("latitude")?, num("longitude")?) {
        (Some(x), Some(y)) if coordinates(x, y) => {
            out["links"]["googleMaps"] = json!(format!(
                "https://www.google.com/maps/search/?api=1&query={x},{y}"
            ))
        }
        (None, None) => (),
        _ => return Err(INVALID),
    }
    let round = |x: f64| (x * 100.).round() / 100.;
    let price = num("appraisalPricePerSqWah")?;
    let asking = num("askingPrice")?;
    let max = 90_071_992_547_409.9;
    if asking.is_some_and(|n| n < 0. || n > max || n / size > max) {
        return Err(INVALID);
    }
    if let Some(rate) = price {
        let date = chrono::NaiveDate::parse_from_str(s(&v, "appraisalCheckedAt"), "%Y-%m-%d")
            .map_err(|_| INVALID)?;
        if date > chrono::Utc::now().date_naive()
            || date < chrono::NaiveDate::from_ymd_opt(2000, 1, 1).unwrap()
            || rate <= 0.
            || rate > 1e9
            || rate * size > max
        {
            return Err(INVALID);
        }
        required(s(&v, "appraisalReference"), 2000)?;
        required(s(&v, "appraisalPeriod"), 100)?;
    }
    let total = price.map(|v| round(size * v));
    out["data"] = json!({"totalSqWah":size,"totalSqMeters":size*4.,"totalAppraisalValue":total,"askingPricePerSqWah":asking.map(|v|round(v/size)),
        "differencePercentage":total.filter(|n|*n>0.).zip(asking).map(|(n,p)|round((p-n)/n*100.)),"standardTransferFee":total.map(|n|round(n*0.02))});
    out["input"] = v;
    Ok(Json(out).into_response())
}
async fn resolve(State(a): State<App>, Json(v): Json<V>) -> Web {
    let mut text = required(s(&v, "url"), 2048)?.to_owned();
    for _ in 0..5 {
        let mut candidates = vec![text.clone()];
        if let Ok(url) = reqwest::Url::parse(&text) {
            if url.scheme() != "https"
                || url.port().is_some()
                || !url.username().is_empty()
                || url.password().is_some()
                || !matches!(
                    url.host_str(),
                    Some(
                        "maps.app.goo.gl"
                            | "goo.gl"
                            | "www.google.com"
                            | "maps.google.com"
                            | "www.google.co.th"
                            | "maps.google.co.th"
                            | "google.com"
                    )
                )
            {
                return Err(INVALID);
            }
            candidates.extend(
                url.query_pairs()
                    .filter(|(k, _)| matches!(k.as_ref(), "q" | "query" | "ll" | "destination"))
                    .map(|(_, v)| v.into_owned()),
            );
            if let Some((_, xy)) = url.path().split_once('@') {
                candidates.push(xy.into())
            }
            if let Some((_, loc)) = url.path().split_once("!3d") {
                candidates.insert(0, loc.replace("!4d", ","))
            }
        }
        for pair in candidates {
            let mut it = pair.split([',', '!', '/']);
            if let (Some(x), Some(y)) = (
                it.next().and_then(|v| v.trim().parse().ok()),
                it.next().and_then(|v| v.trim().parse().ok()),
            ) {
                if coordinates(x, y) {
                    return Ok(Json(json!({"success":true,"lat":x,"lng":y,"resolvedUrl":text,"sourceType":"resolved"})).into_response());
                }
            }
        }
        let url = reqwest::Url::parse(&text).map_err(|_| INVALID)?;
        if !matches!(url.host_str(), Some("maps.app.goo.gl" | "goo.gl")) {
            break;
        }
        let r = a.http.get(url).send().await?;
        text = r
            .headers()
            .get("location")
            .and_then(|h| h.to_str().ok())
            .ok_or(INVALID)?
            .to_owned();
    }
    Err(Failure(422, "ไม่พบพิกัดในลิงก์"))
}
async fn market(State(a): State<App>, Json(v): Json<V>) -> Web {
    let query = s(&v, "query").trim();
    if query.chars().count() > 120 {
        return Err(INVALID);
    }
    let mut f = Fields::new();
    f.insert("searchQuery".into(), query.into());
    f.insert("status".into(), "sale".into());
    let page = catalog::list(&a, &f, 30).await?;
    let mut prices: Vec<_> = page
        .items
        .iter()
        .filter_map(|p| p["price"].as_f64())
        .collect();
    prices.sort_by(f64::total_cmp);
    let answer = if prices.is_empty() {
        "ไม่พบประกาศขายที่ตรงกับคำค้น".to_string()
    } else {
        format!("ประกาศขายที่พบ {} รายการ ราคาเสนอขาย {} ถึง {} บาท ข้อมูลจากประกาศสูงสุด 30 รายการ ไม่ใช่ราคาปิดการขาย",prices.len(),money(prices[0]),money(prices[prices.len()-1]))
    };
    Ok(Json(json!({"success":true,"answer":answer,"sources":[{"title":"Chantakorn Property","uri":format!("{}/properties",a.origin)}],"searchQueries":[query],"timestamp":stamp()})).into_response())
}
pub fn routes() -> Router<App> {
    Router::new().route("/land-valuation",get(lookup)).route("/admin/valuation",get(lookup)).route("/valuation",get(calc))
        .route("/api/landsmaps",get(||async{Json(caps())}).post(valuation))
        .route("/api/resolve-maps",post(resolve))
        .route("/api/ai/faq",get(|Query(q):Query<Fields>|async move{Json(faq(val(&q,"category"),""))})
            .post(|Json(q):Json<V>|async move{Json(faq(s(&q,"category"),s(&q,"customQuestion")))}))
        .route("/api/ai/market-intelligence",post(market))
        .route("/api/ai/generate-property-description",post(|State(a):State<App>,h:HeaderMap,Json(mut v):Json<V>|async move{
            auth::staff(&a,&h,false).await?;
            if !v.is_object(){return Err(INVALID)}
            if v["property_type"].is_null(){v["property_type"]=v["propertyType"].clone()}
            if v["land_size"].is_null(){v["land_size"]=v["landSize"].clone()}
            for k in ["price","land_size"]{if let Some(n)=v[k].as_str().and_then(|v|v.parse::<f64>().ok()){v[k]=json!(n)}}
            let headline=format!("{}{} {}",if v["status"]=="rent"{"ให้เช่า"}else{"ขาย"},catalog::kind(&v),catalog::location(&v));
            let price=money(v["price"].as_f64().filter(|n|*n>0.).ok_or(INVALID)?);
            let text=format!("{headline}\n{}\nราคา {price} บาท\nนัดชม 081-604-0097 · LINE @930xzcyi",area::label(catalog::amount(&v,"land_size")));
            Ok::<_,Failure>(Json(json!({"success":true,"source":"smart-template-engine","headline":headline,"description":text,"socialCaption":text,"keyPoints":[catalog::location(&v),price],"hashtags":["#ChantakornProperty"]})))
        })).layer(DefaultBodyLimit::max(24576))
}
