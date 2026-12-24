import assert from "node:assert/strict";
import { account, failure } from "./account";

async function run(){
  const {api, headers, prisma, revoke} = await account();
  const {addModels,catalog}=await import("../../../packages/db/seed-live");
  await prisma.provider.create({data:{name:"Warp Native",website:"https://example.invalid"}});
  assert.equal((await addModels()).length,2);
  assert.equal((await addModels()).length,0);
  let passed=0;
  for(const {slug} of catalog){
    for (const stream of [false,true]) {
      const res=await fetch(api+"/v1/chat/completions",{method:"POST",headers,signal:AbortSignal.timeout(60000),
        body:JSON.stringify({model:slug,stream,messages:[{role:"user",content:"Reply with just OK"}]})});
      const raw=await res.text();
      const id=res.headers.get("x-warp-conversation-id");
      const rows=id?await prisma.message.findMany({where:{conversationId:id,role:"assistant"}}):[];
      const valid=res.ok && rows.length===1 && rows[0]!.content.trim().length>0 &&
        (stream ? raw.includes("[DONE]") && !raw.includes('"error":') : !!JSON.parse(raw).choices?.[0]?.message?.content);
      console.log("CHECK",slug,stream?"stream":"json",res.status,"stored",rows.length,valid?"PASS":"FAIL");
      if(valid)passed++;
    }
  }
  assert.equal(await prisma.walletTransaction.count(),4,"expected four usage debits");
  await revoke();
  assert.equal(passed,4,"Expected 4 live completions");
  console.log("PASS account, live generation, storage and key revocation");
}
run().then(()=>process.exit(0)).catch(failure);
