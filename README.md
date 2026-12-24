---
title: Warp Gateway
emoji: 🚀
colorFrom: purple
colorTo: blue
sdk: docker
pinned: false
---
# ⚡ Warp — The Multi-Provider LLM Gateway Platform

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![Tech Stack: Bun](https://img.shields.io/badge/Runtime-Bun-black?logo=bun)](https://bun.sh/)
[![Framework: Elysia](https://img.shields.io/badge/Framework-Elysia-violet)](https://elysiajs.com/)
[![Database: Prisma](https://img.shields.io/badge/Database-Prisma_&_Postgres-blue?logo=prisma)](https://www.prisma.io/)
[![Caching: Redis](https://img.shields.io/badge/Cache-Redis-red?logo=redis)](https://redis.io/)

[**Sign up**](https://warp-gateway.vercel.app/signup) · [**Sign in**](https://warp-gateway.vercel.app/signin) · [**Open Chat**](https://warp-gateway.vercel.app/chat)

Warp offers two ways to use chat. Sign in and connect a key. The dashboard recognises the format and keeps the supplied key in memory until you disconnect or leave Chat.

| Connection | Model discovery and messages | Usage |
|---|---|---|
| Personal Gemini key | Browser to Google directly. The chat stays out of Warp history. | Your Google project quota |
| Warp key | Warp validates the key and routes requests through its gateway. | Operator-funded balance. New accounts start at zero. |

<details>
<summary>Follow a request through the code</summary>

- [Account routes](apps/primary-backend/src/modules/auth) issue an HTTP-only session cookie. The production dashboard uses a first-party proxy.
- [Chat](apps/dashboard-frontend/src/pages/Chat.tsx) dispatches Gemini keys to the [Google adapter](apps/dashboard-frontend/src/lib/gemini.ts). The hosted app ships no operator Gemini key to the browser.
- [Gateway](apps/api-backend/src/index.ts) handles Warp model discovery, usage limits, streaming and provider routing.
- [Browser tests](scripts/browser/chat.spec.cjs) cover both paths with synthetic credentials.

</details>

## Model discovery and conversations

The dashboard reads `GET /v1/models` with an active Warp key. A model needs an enabled catalogue entry, a provider mapping and the matching server credential. This checks configuration only. Provider availability is established by an actual request. Use the `X-Warp-Conversation-Id` response header as `conversation_id` for subsequent turns, and include the relevant message history in each request. Set `FRONTEND_ORIGIN` to the exact dashboard origin.

Install Bun dependencies from the repository root with `bun install --frozen-lockfile --ignore-scripts`, then run `python scripts/check_gateway.py` with Docker running. The runner starts disposable loopback PostgreSQL and Redis containers. It invokes the Elysia application with a simulated Groq response, including HTTP 429, split streaming frames and interrupted replies. It checks authentication, conversation isolation, two turns in one conversation, token throttling and transactional wallet settlement. No paid inference is required.

**Before a wider release**

New signups have zero spendable balance. Only pre-funded accounts can send requests. API keys are displayed once. Store them securely and enter them in Chat only for the session. Rotate legacy keys before broader use.

Use `python scripts/check_gateway.py --live` only with operator-provided GROQ_API_KEY and GOOGLE_API_KEY. This sends four small, potentially billable requests through the local HTTP services using disposable data. Run the default offline check separately. Use REDIS_URL for shared limits when operating multiple replicas. No third-party service quota or guaranteed uptime is implied.

### Browser check

From the repository root in PowerShell, run the following with Bun and Node installed. The test intercepts browser requests and uses fictional service addresses. Build again with your own public endpoints before deploying. Configure the backend services with the exact dashboard origin in `FRONTEND_ORIGIN`.

```powershell
$env:VITE_PRIMARY_API_URL = "https://primary.test"
$env:VITE_GATEWAY_API_URL = "https://gateway.test"
$env:WARP_BUILD = "dist-browser-test"
Push-Location apps/dashboard-frontend
bun run build.ts --outdir=dist-browser-test
Pop-Location
Push-Location scripts/browser
npm ci
npx playwright install chromium
npm test
Pop-Location
```

The browser checks model discovery, an empty catalogue and two messages in one conversation. The gateway integration runner checks the API and database separately.

## 🎨 Visual Tour (Application Interface)

### 1. Landing Page
A dark-themed, premium entry point built with custom CSS animations and glassmorphism.
![Landing Page](./Screenshots/landing%20page.png)
*Home Page featuring direct API request code snippets.*

---

### 2. Secure Console Access
Multi-tenant registration and authentication routing with direct validation.
![Console Login](./Screenshots/login.png)
*Authentication Console with secure JWT validation.*

---

### 3. Neural Hub (Main Dashboard)
A comprehensive control panel showcasing API key volumes, spent funds, and model status at a glance.
![Main Dashboard](./Screenshots/dashboard.png)
*Neural Hub landing displaying keys status, funds consumed, and active systems.*

---

### 4. Developer API Key Manager
Create, rotate, enable/disable, and track token consumption limits per key.
![API Keys](./Screenshots/access%20key.png)
*Sleek list view of developer keys and cumulative credit usage.*

---

### 5. Telemetry & Latency Analytics
Dynamic charting and statistical breakdown of request counts, response latency, and cost telemetry.
![Telemetry Analytics](./Screenshots/analytics.png)
*Token throughput, costs, and P95 latency tracking dashboard.*

---

### 6. Interactive Chat Playground
Test different models live with streaming Server-Sent Events (SSE) directly inside the console.
![Chat Playground](./Screenshots/chat.png)
*Chat playground interface displaying real-time streaming output from Llama models.*

---

## 🏗 Core Architecture

```mermaid
graph TD
    Client[Client App] -->|POST /v1/chat/completions| Gateway[Warp Gateway / Elysia]
    Gateway --> Auth[API Key Auth & Rate Limiter]
    Auth -->|Valid Key| WalletCheck[Wallet Balance Check]
    WalletCheck -->|Balance > $0.00| Router[Cheapest-Cheapest Provider Router]
    Router -->|Try Primary| Upstream[Upstream Provider: OpenAI/Gemini/Groq]
    Upstream -->|Failover 429/50x| CircuitBreaker[Circuit Breaker / Fallback Route]
    CircuitBreaker -->|Try Fallback| UpstreamFallback[Cheapest Alternative Provider]
    UpstreamFallback --> Response[SSE / JSON Response]
    Upstream --> Response
    Response --> Telemetry[Telemetry Logging & Ledger Debit]
    Telemetry --> DB[(Neon PostgreSQL)]
    Telemetry --> Cache[(Redis Cache)]
```

---

## 🧩 Monorepo Structure

```
warp/
├── apps/
│   ├── api-backend/          # OpenAI-compatible API gateway (Elysia, Node/Bun)
│   ├── primary-backend/      # Core Auth, User Management, and Wallet Gateway
│   ├── dashboard-frontend/   # Admin Dashboard & Chat Playground (React + Tailwind)
│   └── docs/                 # Developer Documentation & Playground (Next.js + Nextra)
├── packages/
│   ├── db/                   # Prisma schema, migrations, and shared client
│   ├── cache/                # Redis configuration and Lua caching utilities
│   ├── sdk-ts/               # Official Warp TypeScript SDK
│   ├── ui/                   # Shared UI component library
│   ├── eslint-config/        # Monorepo linting specs
│   └── typescript-config/    # Monorepo tsconfigs
```

---

## 🛠 Tech Stack

| Layer | Technologies | Description |
|---|---|---|
| **Runtime** | `Bun` | Ultra-fast Javascript runtime & package manager |
| **API Gateway** | `Elysia` | High-performance, Type-safe framework for Bun |
| **ORM** | `Prisma 7` | Database schema definition & client generation |
| **Database** | `PostgreSQL (Neon)` | Serverless SQL database with float precision costs |
| **Caching / Queues** | `Redis (Upstash)` | Lua-scripted rate limiter and telemetry cache |
| **Frontend UI** | `React 19` | Modern dashboard UI with custom glassmorphism components |
| **Docs Engine** | `Next.js 15` | Nextra-powered developer docs & playground |

---

## ⚡ Performance Features

- **Float Cost Precision**: Replaced raw integer credit tracking with true micro-cent float cost calculations (no scale limits).
- **Deterministic Routing**: Request routing is evaluated cheaper-first, sorting mappings dynamically by `inputTokenCost` and `outputTokenCost`.
- **Smart Failovers**: Automatic circuit breaker failovers strictly for transient failures (`429 Rate Limits`, `5xx Errors`), letting client errors (`400 Bad Request`) fail-fast.
- **Server-Sent Events (SSE)**: Streaming tokens directly from providers to clients with full OpenAI compatibility.

---

## 🚀 Running Locally

### 1. Prerequisite Containers
Ensure you have Docker running to mount the PostgreSQL database and Redis services:
```bash
# Start pre-configured database and cache containers
docker start warp-postgres warp-redis
```

### 2. Setup Environment Configuration
Configure database and server environments inside the respective packages:
- Copy packages/db/.env:
```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/warp?schema=public"
```

- Copy apps/api-backend/.env:
```env
PORT=4000
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/warp?schema=public"
REDIS_URL="redis://localhost:6380"
```

### 3. Sync Database Schema
Run the Prisma schema sync and generation commands:
```bash
# Push schema changes to the local/production instance
bun --env-file=packages/db/.env run --bun packages/db/node_modules/prisma/build/index.js db push --schema=packages/db/prisma/schema.prisma --config=packages/db/prisma.config.ts

# Regenerate Prisma Client
bun --env-file=packages/db/.env run --bun packages/db/node_modules/prisma/build/index.js generate --schema=packages/db/prisma/schema.prisma --config=packages/db/prisma.config.ts
```

### 4. Launch the Dev Servers
From the root folder, launch the monorepo dev stack:
```bash
# Install dependencies
bun install

# Run all microservices in parallel
bun run dev
```

---

## 🔌 SDK Integration

Get started with the TypeScript SDK in seconds:

```ts
import { Warp } from "warp-sdk";

const client = new Warp({ 
  apiKey: "sk-or-v1-dBZ...Wfx2",
  baseURL: "http://localhost:4000/v1" 
});

// Stream completions
const stream = await client.chat.completions.create({
  model: "google/gemini-2.0-flash",
  messages: [{ role: "user", content: "Explain quantum mechanics in one sentence." }],
  stream: true,
});

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content || "");
}
```

---

## 🛡 License
Warp is licensed under the Apache 2.0 License.
