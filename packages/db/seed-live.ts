// Add supported models without changing existing rates, identities or user data.
// Run only from a trusted operator environment with the intended DATABASE_URL.
import { prisma } from "./index";
export const catalog = [
  {company:"Google",website:"https://ai.google.dev",slug:"google/gemini-3.1-flash-lite",
   title:"Gemini 3.1 Flash Lite",input:0.25,output:1.50},
  {company:"Groq",website:"https://groq.com",slug:"groq/openai/gpt-oss-20b",
   title:"GPT OSS 20B via Groq",input:0.17,output:0.36},
];
export async function addModels() {
  return prisma.$transaction(async tx=>{
    const provider=await tx.provider.findFirst({where:{name:"Warp Native"}});
    if(!provider) throw new Error("Warp Native provider is required");
    const created:string[]=[];
    for(const item of catalog){
      const exists=await tx.model.findFirst({where:{slug:item.slug}});
      if(exists) continue;
      const company=await tx.company.findFirst({where:{name:item.company}})
        ?? await tx.company.create({data:{name:item.company,website:item.website}});
      await tx.model.create({data:{
        slug:item.slug,name:item.title,companyId:company.id,available:true,
        modelProviderMappings:{create:{providerId:provider.id,
          inputTokenCost:item.input/1_000_000,outputTokenCost:item.output/1_000_000}}
      }});
      created.push(item.slug);
    }
    return created;
  }, {isolationLevel:"Serializable",timeout:30000});
}
if(import.meta.main) {
  if(process.argv[2]!=="--apply") throw new Error("Use --apply to add models");
  try { console.log("Added", await addModels()); }
  finally { await prisma.$disconnect(); }
}
