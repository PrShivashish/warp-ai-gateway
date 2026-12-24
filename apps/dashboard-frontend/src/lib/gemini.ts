// Personal credentials are sent only to Google's fixed API origin, never to Warp.
const endpoint = "https://generativelanguage.googleapis.com/v1beta/models";
const chatModel = /^gemini-(?:[0-9.]+-)?(?:flash(?:-lite)?|pro)(?:-latest|-preview|-\d{3})?$/;
export function googleKey(key: string) {
  return /^(?:AIza|AQ\.)[A-Za-z0-9_.-]+$/.test(key);
}

async function google(key: string, suffix: string, signal: AbortSignal, body?: object) {
  if (!googleKey(key)) throw new Error("Select Warp for a Warp key or enter a Gemini API key.");
  const response = await fetch(endpoint + suffix, {
    method: body ? "POST" : "GET", redirect: "error", cache: "no-store",
    credentials: "omit", referrerPolicy: "strict-origin", signal,
    headers: {"x-goog-api-key": key, ...(body ? {"Content-Type":"application/json"} : {})},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("Google's quota or rate limit was reached. Check your Gemini plan or try again later.");
    if (response.status === 403) throw new Error("Google denied access. Check Gemini API permissions and website restrictions.");
    if (response.status === 404) throw new Error("Google no longer offers this model. Choose another one.");
    if (response.status === 401 || response.status === 400) throw new Error("Google rejected the request. Check your Gemini key and model access.");
    throw new Error("Google's model service is unavailable. Try again shortly.");
  }
  return response.json();
}

export async function googleModels(key: string, signal: AbortSignal) {
  const payload = await google(key, "?pageSize=1000", signal);
  const names: string[] = (payload.models ?? [])
    .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m: any) => String(m.name).replace(/^models\//, ""))
    .filter((name: string) => chatModel.test(name));
  if (!names.length) throw new Error("Google returned no compatible Gemini chat models.");
  const preferred = ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-pro-latest"];
  return [...new Set([...preferred.filter(name => names.includes(name)), ...names])]
    .map(slug => ({ slug, available: true }));
}

export async function googleReply(key: string, model: string, messages: {role:string;content:string}[], signal: AbortSignal) {
  if (!chatModel.test(model)) throw new Error("Choose a Gemini chat model.");
  const contents = messages.map(m => ({role:m.role === "assistant" ? "model" : "user", parts:[{text:m.content}]}));
  const data = await google(key, "/" + model + ":generateContent", signal, {contents});
  const result = data.candidates?.[0]?.content?.parts?.filter((p:any) => !p.thought).map((p:any) => p.text ?? "").join("");
  if (!result) throw new Error("Gemini returned no text. Try another prompt or model.");
  return result as string;
}
