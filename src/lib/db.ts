import { PrismaClient } from "@prisma/client";

/** At runtime prefer a pooled connection when the host provides one (Prisma Postgres sets DATABASE_URL_POOLED).
 *  Prepared statements are turned off for it, since transaction-mode poolers don't keep them per client. */
function runtimeUrl() {
  const pooled = process.env.DATABASE_URL_POOLED;
  if (!pooled) return undefined; // falls back to DATABASE_URL from the schema
  return pooled + (pooled.includes("?") ? "&" : "?") + "pgbouncer=true";
}

const g = globalThis as unknown as { prisma?: PrismaClient };
const url = runtimeUrl();
export const prisma = g.prisma ?? new PrismaClient(url ? { datasourceUrl: url } : undefined);
if (process.env.NODE_ENV !== "production") g.prisma = prisma;
