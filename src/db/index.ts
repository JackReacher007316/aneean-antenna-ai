import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * Lazy, optional database connection.
 *
 * DATABASE_URL is OPTIONAL: the studio runs fully (designer, analyzer,
 * MATLAB/Anaconda exports, AI club) in built-in simulation mode without a
 * database. When DATABASE_URL is set, projects/analyses are additionally
 * persisted. Never throw at import time — a missing env var must not break
 * `next build` page-data collection or take the whole site down.
 */
const globalForDb = globalThis as typeof globalThis & {
  __aneeanPostgresPool?: Pool;
  __aneeanDb?: NodePgDatabase;
};

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getDb(): NodePgDatabase | null {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) return null;
  if (!globalForDb.__aneeanDb) {
    const pool =
      globalForDb.__aneeanPostgresPool ??
      new Pool({
        connectionString: databaseUrl,
        max: 10,
        connectionTimeoutMillis: 5000,
      });
    if (process.env.NODE_ENV !== "production") {
      globalForDb.__aneeanPostgresPool = pool;
    }
    globalForDb.__aneeanDb = drizzle(pool);
  }
  return globalForDb.__aneeanDb;
}
