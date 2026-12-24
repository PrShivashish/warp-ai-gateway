import assert from "node:assert/strict";

export async function account(){
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.pathname, "/warp_test");
  assert.equal(new URL(process.env.REDIS_URL!).hostname, "127.0.0.1");
  assert.equal(process.env.NODE_ENV,"test");
  const {app} = await import("../../primary-backend/src/app");
  const {prisma} = await import("db");
  const {app:gateway} = await import("../src/index");
  const primary = app.listen({hostname:"127.0.0.1",port:0});
  const service = gateway.listen({hostname:"127.0.0.1",port:0});
  const base = "http://127.0.0.1:" + primary.server!.port;
  const api = "http://127.0.0.1:" + service.server!.port;
  const call = (path:string,body?:object,cookie="",method=body?"POST":"GET",origin="https://dashboard.test") =>
    fetch(base+path,{method,headers:{origin,cookie,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
  const data={email:"gateway@example.invalid",password:crypto.randomUUID()};
  assert.equal((await call("/auth/sign-up",data,"","POST","https://unrelated.invalid")).status,403);
  assert.equal((await call("/auth/sign-up",data)).status,200,"sign-up");
  const login=await call("/auth/sign-in",data);
  assert.equal(login.status,200,"sign-in");
  const value=login.headers.get("set-cookie") ?? "";
  assert.match(value,/HttpOnly/i);
  assert.match(value,/Secure/i);
  const cookie=value.split(";")[0]!;
  assert.equal((await call("/auth/profile",undefined,cookie)).status,200,"account");
  assert.equal((await call("/payments/onramp",{},cookie)).status,403,"demo credit guard");
  const create=await call("/api-keys",{name:"demo"},cookie);
  assert.equal(create.status,200,"create key");
  const {apiKey,id}=await create.json() as any;
  assert(apiKey);
  const list=await call("/api-keys",undefined,cookie);
  assert.equal(list.status,200);
  assert(!(await list.text()).includes(apiKey),"key disclosed after creation");
  const saved=await prisma.apiKey.findUniqueOrThrow({where:{id:Number(id)}});
  assert(saved.apiKey.startsWith("sha256:"));
  const headers={authorization:"Bearer "+apiKey,"content-type":"application/json"};
  assert.equal((await fetch(api+"/v1/models",{headers})).status,200,"key accepted");
  async function revoke(){
    assert.equal((await call("/api-keys",{id,disabled:true},cookie,"PUT")).status,200);
    assert.equal((await fetch(api+"/v1/models",{headers})).status,401);
  }
  return {api,headers,prisma,revoke};
}
export function failure(e:any) {
  console.error("FAIL",e?.name, e?.code ?? "",e?.message?.split("\n")[0]?.slice(0,80), e?.stack?.split("\n").find((s:string)=>s.includes("scripts/")||s.includes("scripts\\"))?.slice(-90));
  process.exit(1);
}
if(import.meta.main) account().then(async ({revoke})=>{await revoke();console.log("PASS account lifecycle over HTTP");process.exit(0)}).catch(failure);
