import assert from "node:assert/strict";

async function main() {
const target = new URL(process.env.DATABASE_URL!);
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.pathname, "/warp_test");
assert.equal(new URL(process.env.REDIS_URL!).hostname, "127.0.0.1");
assert.equal(process.env.GROQ_API_KEY, "fixture-only");
const { app } = await import("../src/index");
const { prisma, TELEMETRY_QUEUE_KEY } = await import("db");
const { redisQueue } = await import("cache");
const calls: string[] = [];
const usage = {prompt_tokens: 3, completion_tokens: 2};
const nativeFetch = globalThis.fetch;
// Intercept only the external HTTP boundary. Exercise the real Groq adapter.
globalThis.fetch = (async (url: string, init: RequestInit) => {
  assert.equal(url,"https://api.groq.com/openai/v1/chat/completions");
  const {model, stream} = JSON.parse(String(init.body));
  calls.push(model);
  if (model === "busy") return new Response("busy", {status:429});
  if (model === "invalid") return new Response("private upstream detail", {status:400});
  if (stream) {
    const data = JSON.stringify({choices:[{delta:{content:"hello"}}], x_groq:{usage}});
    return new Response("data: "+data+"\n\n"+(model==="broken"?"":"data: [DONE]\n\n"));
  }
  return Response.json({choices:[{message:{content:"hello"},finish_reason:"stop"}],usage});
}) as typeof fetch;
const key = crypto.randomUUID();
const request = (body?:object, token=key) => app.handle(new Request(
  "http://localhost/v1/"+(body?"chat/completions":"models"),
  {method:body?"POST":"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
  body:body?JSON.stringify(body):undefined}));
const chat = (id:string, extra={}) => ({model:"groq/"+id,messages:[{role:"user",content:"hi"}],...extra});
try {
  for(let i=0;i<60 && !redisQueue.isReady;i++) await Bun.sleep(50);
  assert(redisQueue.isReady);
  const user = await prisma.user.create({data:{email:"demo@example.invalid",password:"unused",walletBalance:10,
    apiKeys:{create:{apiKey:key,name:"test"}}}});
  const other = await prisma.user.create({data:{email:"other@example.invalid",password:"unused"}});
  const conv = await prisma.conversation.create({data:{userId:other.id}});
  const company = await prisma.company.create({data:{name:"lab",website:"https://example.invalid"}});
  const provider = await prisma.provider.create({data:{name:"lab",website:"https://example.invalid"}});
  let fallback:number|undefined;
  for(const name of ["ok","busy","invalid","broken","disabled","missing","unknown"]) {
    const model = await prisma.model.create({data:{name,slug:(name==="unknown"?"other/":"groq/")+name,
      available:name!=="disabled",companyId:company.id}});
    if(name==="missing")continue;
    const link = await prisma.modelProviderMapping.create({data:{modelId:model.id,providerId:provider.id,
      inputTokenCost:0.01,outputTokenCost:0.02,fallbackMappingId:fallback}});
    if(name==="ok")fallback=link.id;
  }
  assert.equal((await request(chat("ok"),"")).status,401);
  assert.equal((await request(chat("ok"),"bogus")).status,403);
  assert.equal((await request(chat("disabled"))).status,404);
  assert.equal((await request(chat("missing"))).status,503);
  assert.equal((await request({ ...chat("ok"),model:"other/unknown"})).status,503);
  assert.equal((await request(chat("ok",{messages:[]}))).status,400);
  assert.equal((await request(chat("ok",{conversation_id:conv.id}))).status,404);
  assert.equal(await prisma.message.count({where:{conversationId:conv.id}}),0);
  assert.deepEqual(calls,[]);
  const list:any=await (await request()).json();
  assert.deepEqual(list.data.map((m:any)=>m.id),["groq/broken","groq/busy","groq/invalid","groq/ok"]);
  const answer=await request(chat("busy"));
  assert.equal(answer.headers.get("x-warp-failover"),"true");
  assert.equal((await answer.json() as any).choices[0].message.content,"hello");
  assert.deepEqual(calls,["busy","ok"]);
  const bad=await request(chat("invalid"));
  assert.equal(bad.status,400);
  assert(!(await bad.text()).includes("private upstream"));
  assert.deepEqual(calls,["busy","ok","invalid"]);
  const id = answer.headers.get("x-warp-conversation-id");
  assert(id);
  const followUp = await request(chat("busy",{stream:true, conversation_id:id}));
  assert.equal(followUp.headers.get("x-warp-conversation-id"),id);
  const stream=await followUp.text();
  assert.equal(await prisma.message.count({where:{conversationId:id}}),4);
  assert.match(stream,/hello/);
  assert.match(stream,/\[DONE\]/);
  assert.match(stream,/"total_tokens":5/);
  assert.match(await (await request(chat("broken",{stream:true}))).text(),/Stream interrupted/);
  assert.equal((await request(chat("ok",{messages:[{role:"user",content:"a".repeat(160000)}]}))).status,429);
  const events=await prisma.usageMetric.findMany({where:{userId:user.id,success:true}});
  assert.equal(events.filter(e=>e.totalTokens===5).length,2);
  assert(events.every(e=>e.apiKey.startsWith("key:") && !e.apiKey.includes(key)));
  assert.equal(await prisma.walletTransaction.count({where:{userId:user.id}}),2);
  const {pushTelemetryEvent}=await import("db");
  await prisma.user.update({where:{id:user.id},data:{walletBalance:1}});
  const {id:ignored,createdAt:timestamp,...sample}=events[0]!;
  const charge={...sample,cost:0.8,deductWallet:true};
  const attempts=await Promise.allSettled([pushTelemetryEvent(charge),pushTelemetryEvent(charge)]);
  assert.equal(attempts.filter(e=>e.status==="fulfilled").length,1);
  assert.equal(await prisma.walletTransaction.count({where:{userId:user.id}}),3);
  assert.equal(await prisma.usageMetric.count({where:{userId:user.id,success:true}}),3);
  console.log("PASS: model discovery, ownership, auth, routing, fallback, streaming, usage and throttling");
} finally {
  globalThis.fetch=nativeFetch;
  redisQueue.client?.disconnect();
  await prisma.$disconnect();
}
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1) });
