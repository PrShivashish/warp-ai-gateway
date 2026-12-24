import { randomBytes } from "node:crypto";

const configured = process.env.JWT_SECRET?.trim();
if (process.env.NODE_ENV === "production" && (!configured || configured.length < 32)) {
  console.warn("Configure a strong JWT_SECRET for sessions that survive a restart.");
}
// Never issue tokens using a public default. A temporary key invalidates sessions at restart.
export const signingKey = configured && configured.length >= 32
  ? configured : randomBytes(48).toString("hex");

export function allowedOrigin(origin: string) {
  const configured = process.env.FRONTEND_ORIGIN;
  if (configured) return origin === configured;
  return process.env.NODE_ENV !== "production" &&
    ["http://localhost:3001", "http://localhost:3002"].includes(origin);
}
