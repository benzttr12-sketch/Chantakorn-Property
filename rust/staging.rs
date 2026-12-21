//! Isolated, opt-in checks for a separate provider stack. Never promote a deployment here.
use super::*;

fn isolated_origin(value: &str) -> bool {
    if !valid_origin(value) || !value.starts_with("https://") {
        return false;
    }
    let Ok(url) = reqwest::Url::parse(value) else {
        return false;
    };
    !matches!(
        url.host_str().unwrap_or("").trim_end_matches('.'),
        "" | "chantakornproperty.com"
            | "www.chantakornproperty.com"
            | "chantakornproperty-benz-ca8e.vercel.app"
            | "chantakornproperty-git-main-benz-ca8e.vercel.app"
            | "chantakorn-property-api.chantakorn-property.workers.dev"
    )
}

fn required_setting(key: &'static str) -> Result<String, &'static str> {
    let value = setting(key);
    if value.is_empty() {
        return Err(key);
    }
    Ok(value)
}

impl Context {
    pub async fn staging() -> Result<App, &'static str> {
        let origin = required_setting("STAGING_SITE_ORIGIN")?;
        let worker = required_setting("STAGING_NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN")?;
        let project = required_setting("STAGING_NEXT_PUBLIC_FIREBASE_PROJECT_ID")?;
        let oa = required_setting("STAGING_LINE_OA_ID")?;
        if !isolated_origin(&origin) || !isolated_origin(&worker) || origin == worker {
            return Err("use separate HTTPS staging site and Worker origins");
        }
        if !safe_id(&project) || project == "project-d417918c-0e3b-4185-812" {
            return Err("use a separate Firebase project");
        }
        if !oa.starts_with('@') || oa.len() < 2 || oa == "@930xzcyi" {
            return Err("use a dedicated test LINE account");
        }
        for key in [
            "STAGING_NEXT_PUBLIC_FIREBASE_API_KEY",
            "STAGING_FIRESTORE_TOKEN_FILE",
            "STAGING_GOOGLE_CLIENT_ID",
            "STAGING_GOOGLE_CLIENT_SECRET",
            "STAGING_LINE_CHANNEL_ACCESS_TOKEN",
            "STAGING_LINE_CHANNEL_SECRET",
            "STAGING_LINE_TARGET_USER_ID",
        ] {
            required_setting(key)?;
        }
        // Temporary local records are disposable. Server-side inquiries and portfolio
        // must use the separate Firestore project. Never fall back to local writes.
        let a = Self::open(":memory:", origin, "cloudflare".into(), Mode::Staging);
        if !firestore::enabled(&a) || a.worker.as_deref() != Some(worker.as_str()) {
            return Err("staging database or Worker is not configured");
        }
        auth::google_config(&a).map_err(|_| "Google client configuration missing")?;
        catalog::list(&a, &Fields::new(), 1)
            .await
            .map_err(|_| "staging Worker catalog unavailable")?;
        firestore::portfolio(&a, None)
            .await
            .map_err(|_| "staging Firestore unavailable")?;
        line::account(&a)
            .await
            .map_err(|_| "test LINE account identity not confirmed")?;
        Ok(a)
    }
}

#[test]
fn reject_live_origins_for_staging() {
    for origin in [
        "https://www.chantakornproperty.com",
        "https://chantakornproperty.com",
        "https://chantakornproperty.com.:444",
        "https://chantakorn-property-api.chantakorn-property.workers.dev",
        "http://localhost:3000",
    ] {
        assert!(!isolated_origin(origin));
    }
    assert!(isolated_origin("https://staging.example.invalid"));
}
