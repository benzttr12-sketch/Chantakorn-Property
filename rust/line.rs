use super::*;
use base64::{Engine,engine::general_purpose::STANDARD};
use hmac::{Hmac,Mac};
use sha2::{Digest,Sha256};
use axum::body::Bytes;
const OA:&str="@930xzcyi";
pub fn caption(a:&App,p:&V)->String{
    format!("{}\n{}\n{}\n{} บาท{}\n{}{}\nนัดชมทรัพย์ 081-604-0097 · LINE {OA}",s(p,"title"),catalog::location(p),
        area::label(catalog::amount(p,"land_size")),catalog::money(catalog::amount(p,"price")),if p["status"]=="rent"{"/เดือน"}else{""},a.origin,catalog::link(p))
}
fn status(a:&App)->V{
    let configured=!a.line_token.is_empty()&&!a.line_secret.is_empty();
    json!({"service":"Chantakorn Property","status":if configured{"configured"}else{"configuration_required"},"configured":configured,"buildRevision":setting("APP_BUILD_SHA"),
        "credentialValidation":"presence_only","lineId":OA,"officialLineOaUrl":screens::LINE,"webhookEndpoint":format!("{}/api/line/webhook",a.origin),
        "isChannelAccessTokenConfigured":!a.line_token.is_empty(),"isChannelSecretConfigured":!a.line_secret.is_empty()})
}
async fn account(a:&App)->Res<()>{
    if a.line_token.is_empty(){return Err(DOWN)}
    let data=catalog::json_body(a.http.get("https://api.line.me/v2/bot/info").bearer_auth(&a.line_token).send().await?).await?;
    if data["basicId"]!=OA && data["premiumId"]!=OA{return Err(DENIED)}
    Ok(())
}
async fn send(a:&App,kind:&str,payload:V,key:Option<&str>)->Res<()>{
    if a.line_token.is_empty(){return Err(DOWN)}
    let mut req=a.http.post(format!("https://api.line.me/v2/bot/message/{kind}")).bearer_auth(&a.line_token).json(&payload);
    if let Some(key)=key{req=req.header("x-line-retry-key",key)}
    let r=req.send().await?;
    if r.status().is_success() || (r.status().as_u16()==409&&key.is_some()&&r.headers().contains_key("x-line-accepted-request-id")){Ok(())}else{Err(DOWN)}
}
async fn private(a:&App,text:String,key:&str)->Res<()>{
    if a.line_admin.is_empty(){return Err(DOWN)}
    account(a).await?;
    send(a,"push",json!({"to":a.line_admin,"messages":[{"type":"text","text":text}]}),Some(key)).await
}
pub async fn notify_lead(a:&App,id:&str){
    if !a.line_admin.is_empty()&&!a.line_token.is_empty(){
        let message=format!("มีคำขอใหม่ กรุณาตรวจสอบที่ {}/admin/inquiries",a.origin);
        if private(a,message,id).await.is_err(){eprintln!("LINE inquiry notification unavailable")}
    }
}
async fn webhook(State(a):State<App>,h:HeaderMap,bytes:Bytes)->Web{
    if a.line_secret.is_empty(){return Err(DOWN)}
    let sig=STANDARD.decode(h.get("x-line-signature").ok_or(DENIED)?.as_bytes()).map_err(|_|DENIED)?;
    let mut mac=Hmac::<Sha256>::new_from_slice(a.line_secret.as_bytes()).map_err(|_|DOWN)?;
    mac.update(&bytes);mac.verify_slice(&sig).map_err(|_|DENIED)?;
    let v:V=serde_json::from_slice(&bytes).map_err(|_|INVALID)?;
    for e in v["events"].as_array().filter(|l|l.len()<=100).ok_or(INVALID)?{
        if e["type"]!="follow" && !(e["type"]=="message" && e["message"]["type"]=="text"){continue}
        let id=required(s(e,"webhookEventId"),120)?;
        let reply=required(s(e,"replyToken"),256)?;
        let text=s(&e["message"],"text").trim();
        let msg=if text=="ดูทรัพย์" || text=="ค้นหาทรัพย์"{
            let items=catalog::list(&a,&Fields::new(),3).await?.items;
            let mut msg=format!("ทรัพย์ล่าสุด\n{}/properties",a.origin);
            for p in items{msg.push_str("\n\n");msg.push_str(&caption(&a,&p));}msg
        }else if text.starts_with("CK-")&&safe_id(text){
            match catalog::one(&a,text).await {Ok(p)=>caption(&a,&p),Err(Failure(404,_))=>"ไม่พบรหัสทรัพย์นี้".into(),Err(e)=>return Err(e)}
        }else{format!("Chantakorn Property\nดูทรัพย์ {}/properties\nฝากขาย {}/sell\nประเมินที่ดิน {}/land-valuation\nโทร 081-604-0097",a.origin,a.origin,a.origin)};
        if a.db()?.execute("INSERT OR IGNORE INTO events VALUES(?,?)",params![id,now()])?==0{continue}
        if let Err(e)=send(&a,"reply",json!({"replyToken":reply,"messages":[{"type":"text","text":msg}]}),None).await{
            a.db()?.execute("DELETE FROM events WHERE id=?",[id])?;return Err(e)
        }
    }
    Ok(Json(json!({"success":true})).into_response())
}
async fn preview(a:&App,id:&str)->Res<(V,String,String)>{
    let p=catalog::one(a,id).await?;let msg=caption(a,&p);
    let rev=format!("{:x}",Sha256::digest(msg.as_bytes()));
    account(a).await?;Ok((p,msg,rev))
}
async fn broadcast(State(a):State<App>,h:HeaderMap,Json(body):Json<V>)->Web{
    auth::staff(&a,&h,true).await?;
    if setting("ALLOW_LINE_BROADCAST")!="1" {return Err(DENIED)}
    let key=s(&body,"retryKey");if key.len()!=36||Uuid::parse_str(key).is_err(){return Err(INVALID)}
    let (_,msg,rev)=preview(&a,s(&body,"propertyId")).await?;
    if body["previewRevision"]!=rev{return Err(CONFLICT)}
    send(&a,"broadcast",json!({"messages":[{"type":"text","text":msg}]}),Some(key)).await?;
    Ok(Json(json!({"success":true,"deliveryStatus":"accepted"})).into_response())
}
async fn recovery(State(a):State<App>,h:HeaderMap,Json(v):Json<V>)->Web{
    auth::staff(&a,&h,true).await?;
    if v!=json!({"confirmation":OA}){return Err(INVALID)}
    // Never repeat one-shot production operations using an independent SQLite marker.
    Ok((StatusCode::SERVICE_UNAVAILABLE,Json(json!({"success":false,"code":"NOT_READY"}))).into_response())
}
async fn health(State(a):State<App>)->Json<V>{Json(status(&a))}
pub fn routes()->Router<App>{
    Router::new().route("/api/line/webhook",get(health).post(webhook))
        .route("/api/line/diagnostics",get(|State(a):State<App>,h:HeaderMap|async move{
            auth::staff(&a,&h,false).await?;let mut result=status(&a);result["accountVerified"]=json!(account(&a).await.is_ok());Ok::<_,Failure>(Json(result))
        }))
        .route("/api/line/notify",get(health).post(|State(a):State<App>,h:HeaderMap,Json(v):Json<V>|async move{
            auth::staff(&a,&h,false).await?;private(&a,required(s(&v,"message"),4000)?.into(),&uid()).await?;
            Ok::<_,Failure>(Json(json!({"success":true})))
        }))
        .route("/api/line/broadcast",get(|State(a):State<App>,h:HeaderMap,Query(q):Query<Fields>|async move{
            auth::staff(&a,&h,true).await?;let (p,msg,rev)=preview(&a,val(&q,"propertyId")).await?;
            Ok::<_,Failure>(Json(json!({"success":true,"property":p,"text":msg,"previewRevision":rev,"audience":"all_followers","oa":OA})))
        }).post(broadcast))
        .route("/api/line/restore-rich-menu",post(recovery)).route("/api/line/transition-rich-menu",post(recovery))
        .layer(DefaultBodyLimit::max(512*1024))
}
