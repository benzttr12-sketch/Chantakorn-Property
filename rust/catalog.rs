use super::*;
pub const TYPES: [(&str, &str); 6] = [
    ("land", "ที่ดิน"),
    ("house", "บ้าน"),
    ("condo", "คอนโด"),
    ("commercial", "อาคารพาณิชย์"),
    ("investment", "ทรัพย์ลงทุน"),
    ("consignment", "ขายฝาก"),
];
pub fn kind(p: &V) -> &'static str {
    TYPES
        .iter()
        .find(|t| t.0 == s(p, "property_type"))
        .map_or("อสังหาริมทรัพย์", |t| t.1)
}
pub fn amount(p: &V, k: &str) -> f64 {
    p[k].as_f64().unwrap_or(0.)
}
pub fn money(n: f64) -> String {
    let raw = format!("{:.0}", n);
    let mut out = String::new();
    for (i, c) in raw.chars().enumerate() {
        if i > 0 && (raw.len() - i) % 3 == 0 {
            out.push(',')
        }
        out.push(c)
    }
    out
}
pub fn link(p: &V) -> String {
    let code = s(p, "code");
    format!(
        "/properties/{}",
        if safe_id(code) { code } else { s(p, "id") }
    )
}
pub fn location(p: &V) -> String {
    ["subdistrict", "district", "province"]
        .iter()
        .map(|k| s(p, k))
        .filter(|v| !v.is_empty())
        .collect::<Vec<_>>()
        .join(" · ")
}
pub fn images(p: &V) -> Vec<&str> {
    let mut out = vec![];
    for url in std::iter::once(s(p, "cover_image")).chain(
        p["images"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(V::as_str),
    ) {
        if (url.starts_with("https://") || url.starts_with("/media/")) && !out.contains(&url) {
            out.push(url)
        }
    }
    out
}
pub async fn json_body(response: reqwest::Response) -> Res<V> {
    let mut response = response;
    match response.status().as_u16() {
        200..=299 => {}
        400 => return Err(INVALID),
        401 | 403 => return Err(DENIED),
        404 => return Err(MISSING),
        409 => return Err(CONFLICT),
        _ => return Err(DOWN),
    }
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await? {
        if bytes.len() + chunk.len() > 2_097_152 {
            return Err(DOWN);
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| DOWN)
}
pub fn clean(a: &App, mut p: V, private: bool) -> Res<V> {
    if !safe_id(s(&p, "id")) || !p["price"].is_number() || s(&p, "title").is_empty() {
        return Err(DOWN);
    }
    if !private {
        if a.worker.is_none() {
            let agent = if safe_id(s(&p, "agent_id")) {
                a.doc("agents", s(&p, "agent_id"))
                    .ok()
                    .filter(|v| v["published"] == true)
            } else {
                None
            };
            p["agent"] = agent.unwrap_or(V::Null);
        }
        if p["published"] != true || !p["deleted_at"].is_null() || !p["deletedAt"].is_null() {
            return Err(MISSING);
        }
        p.as_object_mut().ok_or(DOWN)?.retain(|k, _| {
            matches!(
                k.as_str(),
                "id" | "code"
                    | "title"
                    | "slug"
                    | "description"
                    | "price"
                    | "property_type"
                    | "status"
                    | "province"
                    | "district"
                    | "subdistrict"
                    | "address"
                    | "latitude"
                    | "longitude"
                    | "coordinates_available"
                    | "bedrooms"
                    | "bathrooms"
                    | "parking"
                    | "land_size"
                    | "usable_area"
                    | "year_built"
                    | "features"
                    | "furniture"
                    | "images"
                    | "cover_image"
                    | "video_url"
                    | "videos"
                    | "created_at"
                    | "updated_at"
                    | "published"
                    | "featured"
                    | "facing_direction"
                    | "agent"
                    | "agent_id"
            )
        });
        if let Some(agent) = p["agent"].as_object_mut() {
            agent.retain(|k, _| {
                matches!(
                    k.as_str(),
                    "id" | "name"
                        | "title"
                        | "phone"
                        | "line_id"
                        | "email"
                        | "photo_url"
                        | "bio"
                        | "facebook"
                )
            })
        }
    }
    let fix = |v: &mut V| {
        if let Some(id) = v
            .as_str()
            .and_then(|v| v.strip_prefix("/v1/media/properties/"))
        {
            if let Some(origin) = &a.worker {
                if Uuid::parse_str(id).is_ok() {
                    *v = json!(format!("{origin}/v1/media/properties/{id}"));
                    return;
                }
            }
            *v = V::Null;
        }
    };
    fix(&mut p["cover_image"]);
    if let Some(items) = p["images"].as_array_mut() {
        items.iter_mut().for_each(fix)
    }
    Ok(p)
}
pub async fn one(a: &App, key: &str) -> Res<V> {
    if !safe_id(key) {
        return Err(MISSING);
    }
    if let Some(base) = &a.worker {
        let data = json_body(
            a.http
                .get(format!("{base}/v1/properties/{key}"))
                .send()
                .await?,
        )
        .await?;
        let p = &data["data"];
        if !["id", "code", "slug"].iter().any(|k| s(p, k) == key) {
            return Err(MISSING);
        }
        clean(a, p.clone(), false)
    } else {
        let p = a
            .docs("properties")?
            .into_iter()
            .find(|p| ["id", "code", "slug"].iter().any(|k| s(p, k) == key))
            .ok_or(MISSING)?;
        clean(a, p, false)
    }
}
pub struct Page {
    pub items: Vec<V>,
    pub next: String,
}
pub async fn list(a: &App, f: &Fields, limit: usize) -> Res<Page> {
    let mut q = Fields::new();
    for k in [
        "type",
        "status",
        "province",
        "district",
        "subdistrict",
        "minPrice",
        "maxPrice",
        "bedrooms",
        "bathrooms",
        "searchQuery",
        "sortBy",
        "featured",
        "hasVideo",
        "features",
        "cursor",
    ] {
        let value = val(f, k);
        if !matches!(value, "" | "all" | "any") {
            q.insert(
                k.into(),
                required(
                    value,
                    if k == "cursor" {
                        512
                    } else if k == "features" {
                        1000
                    } else {
                        120
                    },
                )?
                .into(),
            );
        }
    }
    for k in ["minPrice", "maxPrice", "bedrooms", "bathrooms"] {
        if let Some(v) = q.get_mut(k) {
            let n = area::digits(v).parse::<u64>().map_err(|_| INVALID)?;
            *v = n.to_string()
        }
    }
    q.insert("limit".into(), limit.to_string());
    if let Some(base) = &a.worker {
        let data = json_body(
            a.http
                .get(format!("{base}/v1/properties"))
                .query(&q)
                .send()
                .await?,
        )
        .await?;
        let records = data["data"]
            .as_array()
            .filter(|r| r.len() <= limit)
            .ok_or(DOWN)?;
        let mut items = vec![];
        for row in records {
            if row["published"] == true && row["deleted_at"].is_null() && row["deletedAt"].is_null()
            {
                items.push(clean(a, row.clone(), false)?)
            }
        }
        let next = s(&data, "next_cursor").to_owned();
        if !next.is_empty() && (next == val(f, "cursor") || next.len() > 512) {
            return Err(DOWN);
        }
        return Ok(Page { items, next });
    }
    let features: Vec<String> = if let Some(v) = q.get("features") {
        serde_json::from_str(v).map_err(|_| INVALID)?
    } else {
        vec![]
    };
    let mut items: Vec<V> = a
        .docs("properties")?
        .into_iter()
        .filter(|p| {
            let includes = |k: &str, v: &str| s(p, k).to_lowercase().contains(&v.to_lowercase());
            p["published"] == true
                && p["deleted_at"].is_null()
                && q.iter().all(|(k, v)| match k.as_str() {
                    "type" => s(p, "property_type") == v,
                    "status" => s(p, "status") == v,
                    "province" | "district" | "subdistrict" => includes(k, v),
                    "featured" => p["featured"] == (v == "true"),
                    "hasVideo" => v != "true" || !s(p, "video_url").is_empty(),
                    "features" => features.iter().all(|feat| {
                        p["features"]
                            .as_array()
                            .is_some_and(|arr| arr.iter().any(|t| t == feat))
                    }),
                    "searchQuery" => [
                        "title",
                        "description",
                        "province",
                        "district",
                        "subdistrict",
                        "id",
                        "code",
                    ]
                    .iter()
                    .any(|k| includes(k, v)),
                    "minPrice" => amount(p, "price") >= v.parse().unwrap_or(0.),
                    "maxPrice" => amount(p, "price") <= v.parse().unwrap_or(0.),
                    "bedrooms" | "bathrooms" => amount(p, k) >= v.parse().unwrap_or(0.),
                    _ => true,
                })
        })
        .map(|p| clean(a, p, false))
        .collect::<Res<_>>()?;
    match val(f, "sortBy") {
        "price_asc" => items.sort_by(|x, y| amount(x, "price").total_cmp(&amount(y, "price"))),
        "price_desc" => items.sort_by(|x, y| amount(y, "price").total_cmp(&amount(x, "price"))),
        "popular" => items.sort_by_key(|p| p["featured"] != true),
        _ => (),
    }
    let offset = if let Some(c) = q.get("cursor") {
        c.parse::<usize>().map_err(|_| INVALID)?
    } else {
        0
    };
    let next = if offset.saturating_add(limit) < items.len() {
        (offset + limit).to_string()
    } else {
        String::new()
    };
    Ok(Page {
        items: items.into_iter().skip(offset).take(limit).collect(),
        next,
    })
}
pub async fn all(a: &App) -> Res<Vec<V>> {
    let mut q = Fields::new();
    let mut out = vec![];
    for _ in 0..40 {
        let page = list(a, &q, 25).await?;
        out.extend(page.items);
        if page.next.is_empty() {
            return Ok(out);
        }
        q.insert("cursor".into(), page.next);
    }
    Err(DOWN)
}
async fn photo(a: App, key: &str, q: &Fields) -> Web {
    let p = one(&a, key).await?;
    let options = images(&p);
    let url = if let Some(media) = q.get("media") {
        options
            .iter()
            .find(|v| v.rsplit('/').next() == Some(media.as_str()))
    } else {
        options.first()
    }
    .ok_or(MISSING)?;
    Ok(Redirect::temporary(url).into_response())
}
pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/properties",get(|State(a):State<App>,Query(q):Query<Fields>|async move{
            if q.is_empty(){return Ok::<_,Failure>(Json(json!({"properties":all(&a).await?})))}
            let page=list(&a,&q,24).await?;
            Ok(Json(json!({"properties":page.items,"next_cursor":page.next})))
        }))
        .route("/api/properties/{id}",get(|State(a):State<App>,Path(id):Path<String>|async move{one(&a,&id).await.map(Json)}))
        .route("/api/properties/{id}/image",get(|State(a):State<App>,Path(id):Path<String>,Query(q):Query<Fields>|async move{photo(a,&id,&q).await}))
        .route("/api/line/property-image",get(|State(a):State<App>,Query(q):Query<Fields>|async move{photo(a,val(&q,"id"),&q).await}))
        .route("/media/{id}",get(|State(a):State<App>,Path(id):Path<String>|async move{
            let bytes:Vec<u8>=a.db()?.query_row("SELECT m.bytes FROM media m JOIN documents d ON d.id=m.owner WHERE m.id=? AND m.private=0 AND d.kind='properties' AND json_extract(d.data,'$.published')=1 AND json_extract(d.data,'$.deleted_at') IS NULL",[id],|r|r.get(0)).optional()?.ok_or(MISSING)?;
            Ok::<_,Failure>(([("content-type","image/jpeg")],bytes))
        }))
        .route("/robots.txt",get(|State(a):State<App>|async move{format!("User-agent: *\nDisallow: /admin\nDisallow: /profile\nSitemap: {}/sitemap.xml\n",a.origin)}))
        .route("/sitemap.xml",get(|State(a):State<App>|async move{
            let mut urls=String::from("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");
            for path in ["/","/properties","/buy","/rent","/sell","/land-valuation","/services","/about","/portfolio","/contact"].into_iter().map(String::from).chain(all(&a).await?.iter().map(link)){
                urls.push_str(&format!("<url><loc>{}{}</loc></url>",a.origin,path));
            }
            urls.push_str("</urlset>");
            Ok::<_,Failure>(([("content-type","application/xml; charset=utf-8")],urls))
        }))
}
