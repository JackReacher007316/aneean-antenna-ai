import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

let cachedDb: NodePgDatabase | null = null;
let cachedPool: Pool | null = null;

export function getDb(): NodePgDatabase | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!cachedDb) {
    cachedPool = new Pool({ connectionString: url });
    cachedDb = drizzle(cachedPool);
  }
  return cachedDb;
}

export function getPool(): Pool | null {
  getDb();
  return cachedPool;
}

// Lazy proxy: importing this module never throws when DATABASE_URL is unset
// (static export / preview builds). The first real query initializes the pool;
// without DATABASE_URL it throws a clear error that routes already convert
// into graceful JSON responses (and the Pages browser shim serves data instead).
export const db: NodePgDatabase = new Proxy({} as NodePgDatabase, {
  get(_target, prop) {
    if (typeof prop === "symbol") return undefined;
    const real = getDb();
    if (!real) throw new Error("DATABASE_URL is not configured");
    const value = Reflect.get(real as object, prop, real);
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});
