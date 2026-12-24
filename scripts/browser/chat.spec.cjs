const path = require("node:path");
const {test, expect} = require("@playwright/test");

const root = path.resolve(__dirname, "../../apps/dashboard-frontend", process.env.WARP_BUILD || "dist");
const site = "https://dashboard.test";
const backend = "https://primary.test";
const api = "https://gateway.test";

async function setup(page, models) {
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
      const json = pathname === "/api-keys" ? {apiKeys:[{apiKey:"fixture"}]} : [];
      return route.fulfill({headers,json});
    }
    if (req.headers().authorization !== "Bearer fixture") return route.abort();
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
  await page.getByLabel("Warp API key").fill("fixture");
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
