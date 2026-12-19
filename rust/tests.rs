use super::*;
#[test]
fn router_builds(){
    let state=Context::new(":memory:","http://localhost:3000".into(),"local".into());
    let _=app(state);
}
