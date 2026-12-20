//! Firestore REST access. Staff queries use the signed-in user's ID token.
//! A separately mounted, short-lived server access token is needed for server-only documents.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};

pub fn enabled(a: &App) -> bool {
    a.server_token.is_some()
}
fn root(a: &App) -> String {
    format!("projects/{}/databases/{}/documents", a.project, a.database)
}
fn url(a: &App, path: &str) -> String {
    format!("https://firestore.googleapis.com/v1/{}/{path}", root(a))
}
async fn server(a: &App) -> Res<String> {
    let path = a.server_token.as_ref().ok_or(DOWN)?;
    let raw = tokio::fs::read_to_string(path).await.map_err(|_| DOWN)?;
    Ok(required(&raw, 16384)?.into())
}
fn encode(v: &V) -> V {
    match v {
        V::Object(map) => {
            json!({"mapValue":{"fields":map.iter().map(|(k,v)|(k.clone(),encode(v))).collect::<serde_json::Map<_,_>>()}})
        }
        V::Array(list) => {
            json!({"arrayValue":{"values":list.iter().map(encode).collect::<Vec<_>>()}})
        }
        V::String(t) => json!({"stringValue":t}),
        V::Bool(b) => json!({"booleanValue":b}),
        V::Number(n) if n.is_i64() => json!({"integerValue":n.to_string()}),
        V::Number(n) => json!({"doubleValue":n}),
        V::Null => json!({"nullValue":null}),
    }
}
fn decode(v: &V) -> V {
    if let Some(n) = v["integerValue"].as_str() {
        return json!(n.parse::<i64>().ok());
    }
    for key in [
        "stringValue",
        "doubleValue",
        "timestampValue",
        "booleanValue",
    ] {
        if let Some(value) = v.get(key) {
            return value.clone();
        }
    }
    if let Some(map) = v.get("mapValue") {
        return fields(&map["fields"]);
    }
    if let Some(list) = v.get("arrayValue") {
        return V::Array(
            list["values"]
                .as_array()
                .into_iter()
                .flatten()
                .map(decode)
                .collect(),
        );
    }
    V::Null
}
fn fields(v: &V) -> V {
    V::Object(
        v.as_object()
            .into_iter()
            .flatten()
            .map(|(k, v)| (k.clone(), decode(v)))
            .collect(),
    )
}
pub async fn list(a: &App, u: &auth::User, kind: &str) -> Res<Vec<V>> {
    if !matches!(kind, "inquiries" | "profiles") || u.token.is_empty() {
        return Err(DENIED);
    }
    let mut out = vec![];
    let mut cursor = String::new();
    for _ in 0..50 {
        let mut req = a
            .http
            .get(url(a, kind))
            .bearer_auth(&u.token)
            .query(&[("pageSize", "100")]);
        if !cursor.is_empty() {
            req = req.query(&[("pageToken", &cursor)])
        }
        let data = catalog::json_body(req.send().await?).await?;
        for d in data["documents"].as_array().into_iter().flatten() {
            let key = s(d, "name").rsplit('/').next().ok_or(DOWN)?;
            if !safe_id(key) {
                continue;
            }
            let mut item = fields(&d["fields"]);
            item["id"] = json!(key);
            out.push(item)
        }
        cursor = s(&data, "nextPageToken").into();
        if cursor.is_empty() {
            out.sort_by(|x, y| s(y, "created_at").cmp(s(x, "created_at")));
            return Ok(out);
        }
    }
    Err(DOWN)
}
pub async fn update(
    a: &App,
    u: &auth::User,
    kind: &str,
    id: &str,
    key: &str,
    value: &str,
) -> Res<()> {
    if !safe_id(id)
        || u.token.is_empty()
        || !matches!((kind, key), ("inquiries", "status") | ("profiles", "role"))
    {
        return Err(DENIED);
    }
    let resp = a
        .http
        .patch(url(a, &format!("{kind}/{id}")))
        .bearer_auth(&u.token)
        .query(&[
            ("updateMask.fieldPaths", key),
            ("currentDocument.exists", "true"),
        ])
        .json(&json!({"fields":{(key):{"stringValue":value}}}))
        .send()
        .await?;
    catalog::json_body(resp).await?;
    Ok(())
}
async fn read(a: &App, path: &str) -> Res<Option<V>> {
    let response = a
        .http
        .get(url(a, path))
        .bearer_auth(server(a).await?)
        .send()
        .await?;
    if response.status().as_u16() == 404 {
        return Ok(None);
    }
    Ok(Some(catalog::json_body(response).await?))
}
pub async fn prior(a: &App, id: &str, hash: &str) -> Res<Option<V>> {
    let Some(doc) = read(a, &format!("inquiries/{id}")).await? else {
        return Ok(None);
    };
    let mut old = fields(&doc["fields"]);
    if s(&old, "submission_hash") != hash {
        return Err(CONFLICT);
    }
    // Never expose staff annotations or current workflow status on public retries.
    old.as_object_mut().ok_or(DOWN)?.retain(|k, _| {
        matches!(
            k.as_str(),
            "id" | "created_at"
                | "property_id"
                | "property_title"
                | "phone"
                | "name"
                | "message"
                | "line_id"
                | "inquiry_type"
                | "consignment_details"
        )
    });
    old["status"] = json!("new");
    Ok(Some(old))
}
pub async fn submit(a: &App, v: &V, photos: &[(String, Vec<u8>)]) -> Res<()> {
    let id = s(v, "id");
    let base = root(a);
    let create = |path: String, item: &V| json!({"update":{"name":format!("{base}/{path}"),"fields":encode(item)["mapValue"]["fields"]},"currentDocument":{"exists":false}});
    let mut writes = vec![create(format!("inquiries/{id}"), v)];
    for (key, bytes) in photos {
        if bytes.len() > 700000 {
            return Err(Failure(413, "กรุณาลดขนาดภาพแล้วลองใหม่"));
        }
        let photo = json!({"inquiry_id":id,"data_url":format!("data:image/jpeg;base64,{}",STANDARD.encode(bytes)),"created_at":s(v,"created_at")});
        writes.push(create(format!("inquiry_media/{key}"), &photo));
    }
    let body = json!({"writes":writes}).to_string();
    if body.len() > 9 * 1024 * 1024 {
        return Err(Failure(413, "ไฟล์แนบรวมมีขนาดใหญ่เกินไป"));
    }
    let res = a
        .http
        .post(format!("https://firestore.googleapis.com/v1/{base}:commit"))
        .bearer_auth(server(a).await?)
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await?;
    catalog::json_body(res).await?;
    Ok(())
}
pub async fn image(a: &App, u: &auth::User, id: &str) -> Res<Vec<u8>> {
    if !safe_id(id) || u.token.is_empty() {
        return Err(DENIED);
    }
    let doc = catalog::json_body(
        a.http
            .get(url(a, &format!("inquiry_media/{id}")))
            .bearer_auth(&u.token)
            .send()
            .await?,
    )
    .await?;
    let img = fields(&doc["fields"]);
    let (_, encoded) = s(&img, "data_url").split_once(";base64,").ok_or(MISSING)?;
    leads::picture(a, STANDARD.decode(encoded).map_err(|_| DOWN)?).await
}
pub async fn portfolio(a: &App, update: Option<&V>) -> Res<V> {
    if !enabled(a) {
        return a.doc("portfolio", "v1");
    }
    let path = "server_public_portfolio/v1";
    let doc = read(a, path).await?;
    let current = match &doc {
        Some(doc) => fields(&doc["fields"]),
        None => a.doc("portfolio", "v1")?,
    };
    let Some(new) = update else {
        return Ok(current);
    };
    if current["revision"].as_u64().and_then(|n| n.checked_add(1)) != new["revision"].as_u64() {
        return Err(CONFLICT);
    }
    let mut req = a.http.patch(url(a, path)).bearer_auth(server(a).await?);
    req = match doc {
        Some(doc) => req.query(&[(
            "currentDocument.updateTime",
            required(s(&doc, "updateTime"), 80)?,
        )]),
        None => req.query(&[("currentDocument.exists", "false")]),
    };
    let res = req.json(&encode(new)["mapValue"]).send().await?;
    catalog::json_body(res).await?;
    Ok(new.clone())
}
pub async fn journal(a: &App, key: &str, stage: &str) -> Res<()> {
    let path = format!("server_line_recovery_once/{key}");
    let mut req = a.http.patch(url(a, &path)).bearer_auth(server(a).await?);
    if stage == "claimed" {
        req = req.query(&[("currentDocument.exists", "false")])
    } else {
        req = req.query(&[
            ("currentDocument.exists", "true"),
            ("updateMask.fieldPaths", "stage"),
            ("updateMask.fieldPaths", "updatedAt"),
        ])
    }
    let result = req
        .json(
            &json!({"fields":{"stage":{"stringValue":stage},"updatedAt":{"stringValue":stamp()}}}),
        )
        .send()
        .await?;
    if !result.status().is_success() {
        return Err(CONFLICT);
    }
    Ok(())
}
#[test]
fn nested_firestore_roundtrip() {
    let input = json!({"name":"สงขลา","flag":false,"price":8500000,"land":795.25,"photos":["a","b"],"empty":[],"details":{"size":12}});
    assert_eq!(decode(&encode(&input)), input);
}
