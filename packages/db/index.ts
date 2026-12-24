import { PrismaClient } from "./generated/prisma/client";
import type { Prisma } from "./generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";


import { PrismaNeon } from "@prisma/adapter-neon";

const connectionString = process.env.DATABASE_URL;
const neon = connectionString && new URL(connectionString).hostname.endsWith(".neon.tech");
// Neon uses secure WebSockets on 443. Local PostgreSQL still uses the native driver.
const adapter = neon ? new PrismaNeon({ connectionString }) : new PrismaPg({ connectionString });

export const prisma = new PrismaClient({ adapter });

/**
 * Fire-and-forget usage metric insertion.
 * Wraps prisma.usageMetric.create in try/catch — logs errors but never throws.
 * Safe for background invocation from any request handler.
 */
export async function insertUsageMetric(
  data: Omit<Prisma.UsageMetricUncheckedCreateInput, "id" | "createdAt">
): Promise<void> {
  try {
    await prisma.usageMetric.create({ data });
  } catch (err) {
    console.error("[metrics] Failed to insert usage metric:", err);
  }
}

/**
 * Fire-and-forget wallet transaction insertion.
 * Wraps prisma.walletTransaction.create in try/catch — logs errors but never throws.
 */
export async function insertWalletTransaction(
  data: Omit<Prisma.WalletTransactionUncheckedCreateInput, "id" | "createdAt">
): Promise<void> {
  try {
    await prisma.walletTransaction.create({ data });
  } catch (err) {
    console.error("[wallet] Failed to insert wallet transaction:", err);
  }
}

// ── Async Telemetry Queue ────────────────────────────────────────────────────

/** Redis list key that the telemetry worker drains every 10 seconds. */
export const TELEMETRY_QUEUE_KEY = "warp:telemetry:queue";

/**
 * Unified telemetry event envelope.
 *
 * A single record captures everything needed for both a UsageMetric row AND
 * an optional WalletTransaction + balance deduction.  Keeping one envelope per
 * event avoids synchronisation issues between separate queues.
 */
export interface TelemetryEvent {
  /** ID of the user who made the request. */
  userId: number;
  /** Opaque key record ID. Never log raw bearer credentials. */
  apiKey: string;
  /** Full model slug e.g. "groq/llama-3.3-70b-versatile". */
  model: string;
  /** Provider name e.g. "groq", "google". */
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Calculated monetary cost of this request. */
  cost: number;
  /** End-to-end latency in milliseconds. */
  latencyMs: number;
  /** Whether the LLM call succeeded (false for auth/wallet/model errors). */
  success: boolean;
  /**
   * When true the transaction deducts cost from the user
   * wallet and record a DEBIT WalletTransaction.  Set to false for error-path
   * events where no charge should be applied.
   */
  deductWallet: boolean;
}

// Commit the usage record and balance movement together. Redis availability
// must not determine whether a successful request is accounted for.
export async function pushTelemetryEvent(event: TelemetryEvent): Promise<void> {
  const { deductWallet, ...metric } = event;
  if (!Number.isFinite(metric.cost) || metric.cost < 0) throw new Error("Invalid model rate");
  await prisma.$transaction(async tx => {
    if (deductWallet && metric.cost > 0) {
      const debit = await tx.user.updateMany({
        where: { id: metric.userId, walletBalance: { gte: metric.cost } },
        data: { walletBalance: { decrement: metric.cost } },
      });
      if (debit.count !== 1) throw new Error("Insufficient wallet funds");
      await tx.walletTransaction.create({ data: {
        userId: metric.userId, amount: metric.cost, type: "DEBIT",
        description: "LLM usage: " + metric.model,
      }});
    }
    await tx.apiKey.update({
      where: { id: Number(metric.apiKey.slice(4)), userId: metric.userId },
      data: { lastUsed: new Date(), creditsConsumed: { increment: Math.round(metric.cost) } },
    });
    await tx.usageMetric.create({ data: metric });
  });
}
