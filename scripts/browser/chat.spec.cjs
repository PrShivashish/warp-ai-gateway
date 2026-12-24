const path = require("node:path");
const {test, expect} = require("@playwright/test");

const root = path.resolve(__dirname, "../../apps/dashboard-frontend", process.env.WARP_BUILD || "dist");
const site = "https://dashboard.test";
const backend = "https://primary.test";
const api = "https://gateway.test";

async function setup(page, models, key = "sk-or-v1-" + "a".repeat(48)) {
  const sent = [];
  await page.route("**/*", async route => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (origin === site) {
      if (pathname === "/chat") return route.fulfill({path:path.join(root,"index.html")});
      if (/^\/[\w.-]+\.(css|js|svg)$/.test(pathname))
        return route.fulfill({path:path.join(root,pathname.slice(1))});
      return route.abort();
    }
    if (origin === "https://generativelanguage.googleapis.com") {
      const headers = {"access-control-allow-origin":site,"access-control-allow-headers":"x-goog-api-key, content-type", "access-control-allow-methods":"POST, GET, OPTIONS"};
      if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
      expect(req.headers()["x-goog-api-key"]).toBe(key);
      expect(req.url()).not.toContain(key);
      if (pathname === "/v1beta/models") return route.fulfill({headers,json:{models}});
      sent.push(req.postDataJSON());
      return route.fulfill({headers,json:{candidates:[{content:{parts:[{text:"Gemini reply"}]}}]}});
    }
    if (![backend,api].includes(origin)) return route.abort();
    const headers = {
      "access-control-allow-origin": site,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "POST, GET, OPTIONS",
      "access-control-expose-headers": "X-Warp-Conversation-Id",
    };
    if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
    if (origin === backend) {
      const json = pathname === "/auth/profile" ? {walletBalance:0} : pathname === "/api-keys" ? {apiKeys:[{apiKey:"fixture"}]} : [];
      return route.fulfill({headers,json});
    }
    if (req.headers().authorization !== "Bearer sk-or-v1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") return route.abort();
    if (pathname === "/v1/models") return route.fulfill({headers,json:{data:models}});
    if (pathname !== "/v1/chat/completions") return route.abort();
    sent.push(req.postDataJSON());
    const delta = {choices:[{delta:{content:"Answer " + sent.length}}]};
    return route.fulfill({
      headers:{...headers,"X-Warp-Conversation-Id":"demo-123"},
      contentType:"text/event-stream",
      body:"data: " + JSON.stringify(delta) + "\n\ndata: [DONE]\n\n",
    });
  });
  await page.goto(site + "/chat");
  await page.getByLabel("Gemini or Warp API key").fill(key);
  await page.getByRole("button", {name:"Connect",exact:true}).click();
  return sent;
}

test("uses the configured model and continues a conversation", async ({page}) => {
  const sent = await setup(page,[{id:"groq/fixture"}]);
  await expect(page.getByText("groq/fixture").first()).toBeVisible();
  for (const i of [1,2]) {
    await page.locator("textarea").fill("Question " + i);
    await page.locator("textarea").press("Enter");
    await expect(page.getByText("Answer " + i,{exact:true})).toBeVisible();
  }
  expect(sent[0].model).toBe("groq/fixture");
  expect(sent[1].conversation_id).toBe("demo-123");
  expect(sent[1].messages.map(m=>m.role)).toEqual(["user","assistant","user"]);
});

test("has an explicit empty catalogue state", async ({page}) => {
  await setup(page,[]);
  await expect(page.getByText(/No models configured/)).toBeVisible();
});

test("Gemini discovery, private routing, chat and disconnect", async ({page}) => {
  const key = "AIza" + "f".repeat(35);
  const sent = await setup(page, ["gemini-flash-lite-latest","gemini-2.5-flash-preview-tts"].map(
    id => ({name:"models/"+id,supportedGenerationMethods:["generateContent"]})), key);
  await expect(page.getByText("gemini-flash-lite-latest").first()).toBeVisible();
  await page.locator("textarea").fill("Example");
  await page.locator("textarea").press("Enter");
  await expect(page.getByText("Gemini reply",{exact:true})).toBeVisible();
  expect(sent[0].contents).toEqual([{role:"user",parts:[{text:"Example"}]}]);
  await page.getByRole("button",{name:"Disconnect"}).click();
  await expect(page.getByLabel("Gemini or Warp API key")).toHaveValue("");
  await expect(page.getByText("Gemini reply",{exact:true})).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toContain(key);
});
