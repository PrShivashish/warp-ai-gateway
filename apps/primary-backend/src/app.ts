import { allowedOrigin } from "./session";
import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { app as authApp } from "./modules/auth";
import { app as apiKeyApp } from "./modules/apiKeys";
import { app as modelsApp } from "./modules/models";
import { app as paymentsApp } from "./modules/payments";
import { app as metricsApp } from "./modules/metrics";
import { app as providerHealthApp } from "./modules/provider-health";
import { conversationApp } from "./modules/conversations";

export const app = new Elysia()
  .use(cors({
    origin: (request) => allowedOrigin(request.headers.get("origin") ?? ""),
    credentials: true
  }))

  .onRequest(({ request, status, set }) => {
    set.headers["Cache-Control"] = "no-store";
    const origin = request.headers.get("origin");
    if (origin && !allowedOrigin(origin) && !["GET","HEAD","OPTIONS"].includes(request.method)) {
      return status(403, {message:"Origin not permitted"});
    }
  })
  .get("/health", () => ({ status: "ok" }))
  .get("/", () => ({
    status: "Warp Primary Backend is running",
    version: "1.0.0",
    health: "ok"
  }))
  .use(authApp)
  .use(apiKeyApp)
  .use(modelsApp)
  .use(paymentsApp)
  .use(metricsApp)
  .use(providerHealthApp)
  .use(conversationApp);

export type App = typeof app
