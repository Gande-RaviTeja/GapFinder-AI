import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { getDatabaseUrl } from "@/lib/env";
import * as schema from "./schema";

export type Database = NeonHttpDatabase<typeof schema>;

let dbInstance: Database | null = null;

/**
 * Lazily creates a Drizzle client backed by Neon's serverless HTTP driver.
 * Using HTTP transport avoids idle TCP socket exhaustion in Vercel serverless functions.
 */
export function getDb(): Database {
  if (dbInstance) return dbInstance;

  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is missing or invalid. Copy .env.example to .env.local and configure your Neon connection string."
    );
  }

  const sql = neon(databaseUrl);
  dbInstance = drizzle(sql, { schema });
  return dbInstance;
}

export * from "./schema";
