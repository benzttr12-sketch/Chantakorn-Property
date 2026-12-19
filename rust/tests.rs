use super::*;
use axum::body::{Body,to_bytes};
use tower::ServiceExt;
const HOST:&str="http://localhost:3000";
fn local()->App{Context::new(":memory:",HOST.into(),"local".into())}
async fn call(a:&App,method:&str,url:&str,body:&str,cookie:&str)->(u16,String,HeaderMap){
    let request=Request::builder().uri(url).method(method).header("origin",HOST)
        .header("cookie",cookie).header("content-type",if url.starts_with("/api/"){"application/json"}else{"application/x-www-form-urlencoded"})
        .body(Body::from(body.to_owned())).unwrap();
    let out=app(a.clone()).oneshot(request).await.unwrap();
    let status=out.status().as_u16();
    let headers=out.headers().clone();
    let body=to_bytes(out.into_body(),2_000_000).await.unwrap();
    (status,String::from_utf8_lossy(&body).into_owned(),headers)
}
fn listing()->Fields{
    [("title","ขายที่ดิน <script>"),("district","หาดใหญ่"),("province","สงขลา"),("price","8.5 ล้าน"),
        ("status","sale"),("property_type","land"),("slug","airport"),("rai","9"),("ngan","2"),("wah","10"),
        ("published","on"),("internal_notes","private-note")].into_iter().map(|(k,v)|(k.into(),v.into())).collect()
}
fn admin_session(a:&App)->String{
    let uid=uid();
    a.db().unwrap().execute("INSERT INTO members(id,email,hash,name,role) VALUES(?,'staff@example.invalid','','Staff','ADMIN')",[&uid]).unwrap();
    a.sessions.lock().unwrap().insert("test".into(),auth::Session{id:uid,token:String::new(),expires:now()+30});
    "ck_session=test".into()
}
#[tokio::test]
async fn public_routes_and_metadata(){
    let a=local();let id=editor::local_save(&a,&listing(),vec![]).unwrap();
    let p=a.doc("properties",&id).unwrap();
    for url in ["/","/properties","/rent","/buy","/sell","/contact","/about","/services","/portfolio","/favorites","/compare","/login","/register","/forgot-password","/land-valuation","/valuation","/api/properties","/api/portfolio","/api/ai/faq","/sitemap.xml","/health"]{
        let (status,text,_)=call(&a,"GET",url,"","").await;
        assert_eq!(status,200,"{url} {text}");assert!(!text.contains("private-note"));
    }
    for url in [catalog::link(&p),format!("/properties/{id}"),"/properties/airport".into(),"/properties/detail?slug=airport".into()]{
        let (status,text,_)=call(&a,"GET",&url,"","").await;
        assert_eq!(status,200);assert!(text.contains("9 ไร่ 2 งาน 10 ตร.ว."));assert!(text.contains("8,500,000"));assert!(text.contains("og:url"));
        assert!(!text.contains("<script>"));assert!(!text.contains("private-note"));
    }
    let (_,body,_)=call(&a,"GET","/api/properties?maxPrice=10000","","").await;
    assert_eq!(serde_json::from_str::<V>(&body).unwrap()["properties"],json!([]));
}
#[tokio::test]
async fn hidden_listings_and_concurrent_edits(){
    let a=local();let mut f=listing();f.remove("published");
    let id=editor::local_save(&a,&f,vec![vec![1,2]]).unwrap();
    let p=a.doc("properties",&id).unwrap();
    let img=s(&p,"cover_image");
    assert_eq!(call(&a,"GET",img,"","").await.0,404);
    assert_eq!(call(&a,"GET","/properties/airport","","").await.0,404);
    f.insert("revision".into(),s(&p,"updated_at").into());f.insert("id".into(),id);f.insert("published".into(),"on".into());
    editor::local_save(&a,&f,vec![]).unwrap();
    assert_eq!(editor::local_save(&a,&f,vec![]).unwrap_err().0,409);
    assert_eq!(call(&a,"GET",img,"","").await.0,200);
    assert_eq!(call(&a,"GET","/properties/airport","","").await.0,200);
}
#[tokio::test]
async fn roles_forms_and_csrf(){
    let a=local();
    let admin=admin_session(&a);
    for url in ["/admin","/admin/properties","/admin/properties/new","/admin/agents","/admin/reviews","/admin/settings","/admin/work-phases","/admin/automation","/admin/users","/admin/inquiries","/admin/portfolio"]{
        assert_eq!(call(&a,"GET",url,"","").await.0,403,"{url}");
        assert_eq!(call(&a,"GET",url,"",&admin).await.0,200,"{url}");
    }
    let req=Request::builder().method("POST").uri("/admin/settings").header("origin","https://other.invalid").header("cookie",admin).body(Body::empty()).unwrap();
    assert_eq!(app(a.clone()).oneshot(req).await.unwrap().status(),403);
    let (status,_,h)=call(&a,"POST","/register","email=abc%40example.invalid&name=test&role=ADMIN&password=fixture-pass-123","").await;
    assert_eq!(status,303);
    let cookie=h["set-cookie"].to_str().unwrap().split(';').next().unwrap();
    assert_eq!(call(&a,"GET","/admin","","").await.0,403);
    assert_eq!(call(&a,"GET","/admin","",cookie).await.0,403);
    assert_eq!(call(&a,"GET","/profile","",cookie).await.0,200);
    assert_eq!(call(&a,"POST","/logout","",cookie).await.0,303);
    assert_ne!(call(&a,"GET","/profile","",cookie).await.0,200);
}
#[tokio::test]
async fn inquiries_are_idempotent_and_private(){
    let a=local();
    let mut v=json!({"id":uid(),"name":"Test","phone":"๐๘๑๒๓๔๕๖๗๘","inquiry_type":"consignment_sell","message":"test",
        "consignment_details":{"expected_price":2000000,"property_type":"land","province":"สงขลา","district":"นาทวี","land_size":795,"land_size_unit":"sq_wah"}});
    for _ in 0..2{
        let (status,body,_)=call(&a,"POST","/api/inquiries",&v.to_string(),"").await;
        assert_eq!(status,201,"{body}");assert!(body.contains("0812345678"));assert!(!body.contains("_hash"));
    }
    assert_eq!(a.docs("inquiries").unwrap().len(),1);
    v["name"]=json!("Changed");
    assert_eq!(call(&a,"POST","/api/inquiries",&v.to_string(),"").await.0,409);
    v["consignment_details"]["photos"]=json!([uid()]);v["id"]=json!(uid());
    assert_eq!(call(&a,"POST","/api/inquiries",&v.to_string(),"").await.0,400);
    assert_eq!(call(&a,"GET","/admin/media/test","","").await.0,403);
}
#[tokio::test]
async fn land_evidence(){
    let a=local();
    let (status,html,_)=call(&a,"GET","/land-valuation?map1=5021&map2=4&map3=4266&landNo=78&rai=1","","").await;
    assert_eq!(status,200);assert!(html.contains("180000.00"));
    assert_eq!(call(&a,"POST","/api/landsmaps",r#"{"landSizeSqWah":400,"appraisalPricePerSqWah":450}"#,"").await.0,400);
    assert_eq!(call(&a,"POST","/api/resolve-maps",r#"{"url":"https://example.invalid/@7,100"}"#,"").await.0,400);
}
#[tokio::test]
async fn line_verification_and_portfolio(){
    let mut a=local();
    Arc::get_mut(&mut a).unwrap().line_secret="test".into();
    assert_eq!(call(&a,"POST","/api/line/webhook",r#"{"events":[]}"#,"").await.0,403);
    let admin=admin_session(&a);
    let state=a.doc("portfolio","v1").unwrap().to_string();
    assert_eq!(call(&a,"PUT","/api/portfolio",&state,"").await.0,403);
    assert_eq!(call(&a,"PUT","/api/portfolio",&state,&admin).await.0,200);
    assert_eq!(call(&a,"PUT","/api/portfolio",&state,&admin).await.0,409);
    assert_eq!(call(&a,"POST","/api/line/broadcast","{}",&admin).await.0,403);
}
