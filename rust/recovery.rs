//! The one-time recovery markers must be shared with the original deployment.
use super::*;
use sha2::{Digest, Sha256};
const IMAGE_HASH: &str = "bb23eaa5f61efae55bc5fda683fe3bad0e0847e7527383acef4d05642044086d";
fn api(a: &App, method: Method, path: &str) -> reqwest::RequestBuilder {
    let host = if path.ends_with("/content") {
        "api-data.line.me"
    } else {
        "api.line.me"
    };
    a.http
        .request(method, format!("https://{host}/v2/bot/{path}"))
        .bearer_auth(&a.line_token)
}
async fn get(a: &App, path: &str) -> Res<V> {
    catalog::json_body(api(a, Method::GET, path).send().await?).await
}
fn menu_id(value: &V) -> Res<String> {
    let id = s(value, "richMenuId");
    let hex = id.strip_prefix("richmenu-").ok_or(CONFLICT)?;
    if hex.len() != 32 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(CONFLICT);
    }
    Ok(id.into())
}
async fn current(a: &App) -> Res<Option<String>> {
    let resp = api(a, Method::GET, "user/all/richmenu").send().await?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    menu_id(&catalog::json_body(resp).await?).map(Some)
}
async fn check_set(a: &App, expected: Vec<String>) -> Res<()> {
    let list = get(a, "richmenu/list").await?;
    let menus = list["richmenus"].as_array().ok_or(CONFLICT)?;
    let ids = menus
        .iter()
        .map(menu_id)
        .collect::<Res<std::collections::HashSet<_>>>()?;
    if menus.len() != expected.len()
        || ids.len() != expected.len()
        || !expected.iter().all(|id| ids.contains(id))
    {
        return Err(CONFLICT);
    }
    Ok(())
}
async fn verify(a: &App, id: &str, expected: &V) -> Res<()> {
    let mut stored = get(a, &format!("richmenu/{id}")).await?;
    if stored["richMenuId"] != id {
        return Err(CONFLICT);
    }
    stored.as_object_mut().ok_or(CONFLICT)?.remove("richMenuId");
    if stored != *expected {
        return Err(CONFLICT);
    }
    let mut r = api(a, Method::GET, &format!("richmenu/{id}/content"))
        .send()
        .await?;
    if !r.status().is_success() {
        return Err(DOWN);
    }
    let mut hash = Sha256::new();
    let mut total = 0;
    while let Some(chunk) = r.chunk().await? {
        total += chunk.len();
        if total > 519186 {
            return Err(CONFLICT);
        }
        hash.update(&chunk)
    }
    if total != 519186 || format!("{:x}", hash.finalize()) != IMAGE_HASH {
        return Err(CONFLICT);
    }
    Ok(())
}
async fn rotate(a: &App, transition: bool, image: Vec<u8>, key: &str) -> Res<()> {
    if get(a, "info").await?["basicId"] != "@930xzcyi" {
        return Err(DENIED);
    }
    let original: V = serde_json::from_str(include_str!("../src/lib/line-recovery/menu.json"))
        .map_err(|_| DOWN)?;
    let mut target = original.clone();
    let old = current(a).await?;
    if transition != old.is_some() {
        return Err(CONFLICT);
    }
    let mut expected: Vec<String> = old.iter().cloned().collect();
    check_set(a, expected.clone()).await?;
    if let Some(id) = &old {
        verify(a, id, &original).await?;
        target["areas"][1]["action"] =
            json!({"type":"message","label":"ฝากขายทรัพย์","text":"บริการฝากขาย"});
    }
    firestore::journal(a, key, "creating").await?;
    let data = catalog::json_body(
        api(a, Method::POST, "richmenu")
            .json(&target)
            .send()
            .await?,
    )
    .await?;
    let id = menu_id(&data)?;
    if expected.contains(&id) {
        return Err(CONFLICT);
    }
    firestore::journal(a, key, "uploading").await?;
    api(a, Method::POST, &format!("richmenu/{id}/content"))
        .header("content-type", "image/jpeg")
        .body(image)
        .send()
        .await?
        .error_for_status()?;
    verify(a, &id, &target).await?;
    firestore::journal(a, key, "setting_default").await?;
    expected.push(id.clone());
    check_set(a, expected).await?;
    if let Some(before) = &old {
        verify(a, before, &original).await?
    }
    if current(a).await? != old {
        return Err(CONFLICT);
    }
    api(a, Method::POST, &format!("user/all/richmenu/{id}"))
        .send()
        .await?
        .error_for_status()?;
    if current(a).await?.as_deref() != Some(id.as_str()) {
        return Err(CONFLICT);
    }
    verify(a, &id, &target).await?;
    firestore::journal(a, key, "completed").await
}
pub async fn run(
    State(a): State<App>,
    OriginalUri(uri): OriginalUri,
    h: HeaderMap,
    Json(v): Json<V>,
) -> Web {
    auth::staff(&a, &h, true).await?;
    if v != json!({"confirmation":"@930xzcyi"}) {
        return Err(INVALID);
    }
    if setting("ALLOW_LINE_RECOVERY") != "1"
        || !firestore::enabled(&a)
        || a.line_token.is_empty()
        || a.project != "project-d417918c-0e3b-4185-812"
        || a.database != "ai-studio-chantakornproper-360a048e-68fa-490c-b808-4ca065da7f65"
        || a.origin != "https://chantakornproperty.com"
    {
        return Err(DENIED);
    }
    let image = tokio::fs::read("src/lib/line-recovery/original-rich-menu.jpg")
        .await
        .map_err(|_| DOWN)?;
    if image.len() != 519186 || format!("{:x}", Sha256::digest(&image)) != IMAGE_HASH {
        return Err(DOWN);
    }
    let transition = uri.path().contains("transition");
    let key = if transition {
        "transition_930xzcyi_v2"
    } else {
        "restore_930xzcyi_v1"
    };
    firestore::journal(&a, key, "claimed").await?;
    if rotate(&a, transition, image, key).await.is_err() {
        return Ok((
            StatusCode::CONFLICT,
            Json(json!({"success":false,"code":"PARTIAL_OR_UNCERTAIN"})),
        )
            .into_response());
    }
    Ok(
        Json(json!({"success":true,"code":if transition{"TRANSITIONED"}else{"RESTORED"}}))
            .into_response(),
    )
}
