use super::*;
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use screens::{field, page};
#[derive(Clone)]
pub struct Session {
    pub token: String,
    pub id: String,
    pub expires: i64,
}
#[derive(Clone)]
pub struct User {
    pub id: String,
    pub name: String,
    pub email: String,
    pub phone: String,
    pub role: String,
    pub token: String,
}
impl User {
    pub fn admin(&self) -> bool {
        self.role == "ADMIN"
    }
    pub fn staff(&self) -> bool {
        matches!(self.role.as_str(), "ADMIN" | "AGENT")
    }
}
fn session_id(h: &HeaderMap) -> &str {
    h.get("cookie")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .find_map(|p| p.trim().strip_prefix("ck_session="))
        .unwrap_or("")
}
fn local(a: &App, id: &str) -> Res<User> {
    a.db()?
        .query_row(
            "SELECT id,name,email,phone,role FROM members WHERE id=?",
            [id],
            |r| {
                Ok(User {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    email: r.get(2)?,
                    phone: r.get(3)?,
                    role: r.get(4)?,
                    token: String::new(),
                })
            },
        )
        .optional()?
        .ok_or(DENIED)
}
fn profile_url(a: &App, id: &str) -> String {
    format!(
        "https://firestore.googleapis.com/v1/projects/{}/databases/{}/documents/profiles/{id}",
        a.project, a.database
    )
}
async fn firebase(a: &App, action: &str, payload: V) -> Res<V> {
    let key = a.firebase.as_ref().ok_or(DOWN)?;
    let res = a
        .http
        .post(format!(
            "https://identitytoolkit.googleapis.com/v1/accounts:{action}"
        ))
        .query(&[("key", key)])
        .json(&payload)
        .send()
        .await?;
    if !res.status().is_success() {
        return Err(Failure(401, "ตรวจสอบอีเมล รหัสผ่าน หรือสถานะบัญชี"));
    }
    catalog::json_body(res).await
}
pub async fn member(a: &App, h: &HeaderMap) -> Res<User> {
    let session = a
        .sessions
        .lock()
        .map_err(|_| DOWN)?
        .get(session_id(h))
        .filter(|s| s.expires > now())
        .cloned();
    if a.firebase.is_none() {
        return local(a, &session.ok_or(DENIED)?.id);
    }
    let token = h
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(String::from)
        .or_else(|| session.map(|s| s.token))
        .ok_or(DENIED)?;
    let data = firebase(a, "lookup", json!({"idToken":token})).await?;
    let u = &data["users"][0];
    let id = s(u, "localId");
    if !safe_id(id) || u["disabled"] == true {
        return Err(DENIED);
    }
    let remote = a
        .http
        .get(profile_url(a, id))
        .bearer_auth(&token)
        .send()
        .await?;
    let doc = if remote.status().as_u16() == 404 {
        V::Null
    } else {
        catalog::json_body(remote).await?
    };
    let field = |key: &str| s(&doc["fields"][key], "stringValue").to_owned();
    Ok(User {
        id: id.into(),
        email: s(u, "email").into(),
        name: field("full_name"),
        phone: field("phone"),
        role: if u["emailVerified"] == true {
            field("role")
        } else {
            "USER".into()
        },
        token,
    })
}
pub async fn staff(a: &App, h: &HeaderMap, admin: bool) -> Res<User> {
    let u = member(a, h).await?;
    if !u.staff() || (admin && !u.admin()) {
        return Err(DENIED);
    }
    Ok(u)
}
async fn create(a: &App, email: &str, password: String, name: &str, role: &str) -> Res<String> {
    if password.len() < 10 || password.len() > 256 {
        return Err(Failure(400, "รหัสผ่านต้องมีอย่างน้อย 10 ตัวอักษร"));
    }
    let hash = tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(
                password.as_bytes(),
                &SaltString::encode_b64(Uuid::new_v4().as_bytes())?,
            )
            .map(|p| p.to_string())
    })
    .await
    .map_err(|_| DOWN)?
    .map_err(|_| DOWN)?;
    let id = uid();
    a.db()?
        .execute(
            "INSERT INTO members(id,email,hash,name,role) VALUES(?,?,?,?,?)",
            params![id, email, hash, name, role],
        )
        .map_err(|_| CONFLICT)?;
    Ok(id)
}
pub async fn bootstrap(a: &App) -> Res<()> {
    if a.firebase.is_some()
        || a.db()?
            .query_row("SELECT COUNT(*) FROM members WHERE role='ADMIN'", [], |r| {
                r.get::<_, i64>(0)
            })?
            > 0
    {
        return Err(DENIED);
    }
    let email = setting("ADMIN_EMAIL").to_lowercase();
    if !email.contains('@') {
        return Err(INVALID);
    }
    create(a, &email, setting("ADMIN_PASSWORD"), "ผู้ดูแลระบบ", "ADMIN").await?;
    Ok(())
}
async fn account(OriginalUri(uri): OriginalUri) -> Response {
    let path = uri.path().trim_end_matches('/');
    let title = match path {
        "/register" => "สมัครสมาชิก",
        "/forgot-password" => "ลืมรหัสผ่าน",
        _ => "เข้าสู่ระบบ",
    };
    page(
        title,
        html! {section.panel.narrow{h1{(title)}
            form method="post" action=(path){
                @if path=="/register"{(field("name","ชื่อที่แสดง",""))}
                label{"อีเมล" input type="email" name="email" required autocomplete="email";}
                @if path!="/forgot-password"{label{"รหัสผ่าน" input type="password" name="password" required maxlength="256" autocomplete=(if path=="/login"{"current-password"}else{"new-password"});}}
                button{(title)}
            }div.links{a href="/login"{"เข้าสู่ระบบ"}a href="/register"{"สมัครสมาชิก"}a href="/forgot-password"{"ลืมรหัสผ่าน"}}
        }},
    )
}
async fn sign(
    State(a): State<App>,
    OriginalUri(uri): OriginalUri,
    h: HeaderMap,
    Form(f): Form<Fields>,
) -> Web {
    let path = uri.path().trim_end_matches('/');
    let email = required(val(&f, "email"), 254)?.to_lowercase();
    if !email.contains('@') {
        return Err(INVALID);
    }
    if path == "/forgot-password" {
        if a.firebase.is_none() {
            return Ok(page(
                "กู้บัญชี",
                html! {p.panel{"บัญชีในเครื่องนี้ต้องให้ผู้ดูแลช่วยกู้คืน " a href="/contact"{"ติดต่อผู้ดูแล"}}},
            ));
        }
        let _ = firebase(
            &a,
            "sendOobCode",
            json!({"requestType":"PASSWORD_RESET","email":email}),
        )
        .await;
        return Ok(page(
            "กู้บัญชี",
            html! {p.panel{"หากมีบัญชีนี้ โปรดตรวจสอบอีเมลเพื่อเปลี่ยนรหัสผ่าน"}},
        ));
    }
    let register = path == "/register";
    let password = f
        .get("password")
        .filter(|v| !v.is_empty() && v.len() <= 256)
        .ok_or(INVALID)?
        .clone();
    let name = if register {
        required(val(&f, "name"), 120)?
    } else {
        ""
    };
    let (id, token) = if a.firebase.is_some() {
        let data = firebase(
            &a,
            if register {
                "signUp"
            } else {
                "signInWithPassword"
            },
            json!({"email":email,"password":password,"returnSecureToken":true}),
        )
        .await?;
        let token = required(s(&data, "idToken"), 10000)?.to_owned();
        let id = required(s(&data, "localId"), 120)?.to_owned();
        if register {
            if !safe_id(&id) {
                return Err(DENIED);
            }
            firebase(
                &a,
                "sendOobCode",
                json!({"requestType":"VERIFY_EMAIL","idToken":token}),
            )
            .await?;
            save_profile(&a, &id, &token, name, "", true, &email).await?;
        }
        (id, token)
    } else if register {
        (
            create(&a, &email, password, name, "USER").await?,
            String::new(),
        )
    } else {
        let (id, hash): (String, String) = a
            .db()?
            .query_row("SELECT id,hash FROM members WHERE email=?", [email], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?
            .ok_or(DENIED)?;
        let verified = tokio::task::spawn_blocking(move || {
            PasswordHash::new(&hash).is_ok_and(|hash| {
                Argon2::default()
                    .verify_password(password.as_bytes(), &hash)
                    .is_ok()
            })
        })
        .await
        .map_err(|_| DOWN)?;
        if !verified {
            return Err(DENIED);
        }
        (id, String::new())
    };
    let sid = uid();
    let mut sessions = a.sessions.lock().map_err(|_| DOWN)?;
    sessions.retain(|k, v| v.expires > now() && k != session_id(&h));
    if sessions.len() > 10000 {
        return Err(DOWN);
    }
    sessions.insert(
        sid.clone(),
        Session {
            id,
            token,
            expires: now() + 3300,
        },
    );
    let mut res = go("/profile");
    res.headers_mut().insert(
        "set-cookie",
        format!(
            "ck_session={sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=3300{}",
            if a.origin.starts_with("https:") {
                "; Secure"
            } else {
                ""
            }
        )
        .parse()
        .unwrap(),
    );
    Ok(res)
}
async fn save_profile(
    a: &App,
    id: &str,
    token: &str,
    name: &str,
    phone: &str,
    new: bool,
    email: &str,
) -> Res<()> {
    if a.firebase.is_none() {
        a.db()?.execute(
            "UPDATE members SET name=?,phone=? WHERE id=?",
            params![name, phone, id],
        )?;
        return Ok(());
    }
    let mut data = json!({"full_name":{"stringValue":name},"phone":{"stringValue":phone}});
    let suffix = if new {
        data["role"] = json!({"stringValue":"USER"});
        data["email"] = json!({"stringValue":email});
        data["id"] = json!({"stringValue":id});
        data["created_at"] = json!({"stringValue":stamp()});
        "?currentDocument.exists=false"
    } else {
        "?updateMask.fieldPaths=full_name&updateMask.fieldPaths=phone&currentDocument.exists=true"
    };
    let res = a
        .http
        .patch(format!("{}{suffix}", profile_url(a, id)))
        .bearer_auth(token)
        .json(&json!({"fields":data}))
        .send()
        .await?;
    catalog::json_body(res).await?;
    Ok(())
}
async fn profile(State(a): State<App>, h: HeaderMap) -> Web {
    if session_id(&h).is_empty() {
        return Ok(go("/login"));
    }
    let u = member(&a, &h).await?;
    Ok(page(
        "บัญชีของฉัน",
        html! {section.panel.narrow{
            h1{"บัญชีของฉัน"}p{(u.email)" · "(u.role)}
            form method="post" action="/profile"{(field("name","ชื่อ",&u.name))(field("phone","โทรศัพท์",&u.phone))button{"บันทึกข้อมูล"}}
            @if u.staff(){a.btn href="/admin"{"จัดการเว็บไซต์"}}
            form method="post" action="/logout"{button.outline{"ออกจากระบบ"}}
        }},
    ))
}
pub fn routes() -> Router<App> {
    let mut r = Router::new();
    for path in ["/login", "/register", "/forgot-password"] {
        r = r.route(path, get(account).post(sign))
    }
    r.route(
        "/logout",
        post(|State(a): State<App>, h: HeaderMap| async move {
            a.sessions.lock().map_err(|_| DOWN)?.remove(session_id(&h));
            let mut res = go("/");
            res.headers_mut().insert(
                "set-cookie",
                "ck_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
                    .parse()
                    .unwrap(),
            );
            Ok::<_, Failure>(res)
        }),
    )
    .route(
        "/profile",
        get(profile).post(
            |State(a): State<App>, h: HeaderMap, Form(f): Form<Fields>| async move {
                let user = member(&a, &h).await?;
                let name = required(val(&f, "name"), 120)?;
                let phone = val(&f, "phone");
                if phone.len() > 30 {
                    return Err(INVALID);
                }
                save_profile(&a, &user.id, &user.token, name, phone, false, &user.email).await?;
                Ok::<_, Failure>(go("/profile"))
            },
        ),
    )
    .route("/admin/profile", get(profile))
}
