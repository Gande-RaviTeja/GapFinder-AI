import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { getDatabaseUrl, getEnvStatus } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Health check endpoint verifying server environment readiness,
 * PostgreSQL connectivity, and pgvector extension installation.
 */
export async function GET() {
  const envStatus = getEnvStatus();
  const databaseUrl = getDatabaseUrl();

  let dbConnected = false;
  let pgvectorEnabled = false;
  let dbError: string | null = null;

  if (databaseUrl) {
    try {
      const db = getDb();
      await db.execute(sql`SELECT 1`);
      dbConnected = true;

      const extResult = await db.execute(
        sql`SELECT extname FROM pg_extension WHERE extname = 'vector'`
      );
      pgvectorEnabled = extResult.rows.length > 0;
    } catch (error) {
      dbError =
        error instanceof Error
          ? error.message
          : "Unable to connect to PostgreSQL";
    }
  } else {
    dbError = "DATABASE_URL is not configured";
  }

  const ok = envStatus.configured && dbConnected && pgvectorEnabled;

  return NextResponse.json(
    {
      ok,
      status: ok ? "healthy" : "degraded",
      timestamp: new Date().toISOString(),
      env: {
        configured: envStatus.configured,
        hasDatabaseUrl: envStatus.hasDatabaseUrl,
        hasGroqKey: envStatus.hasGroqKey,
        hasGeminiKey: envStatus.hasGeminiKey,
        hasOpenAiKey: envStatus.hasOpenAiKey,
        chatProvider: envStatus.chatProvider,
        chatModel: envStatus.chatModel,
        embeddingProvider: envStatus.embeddingProvider,
        embeddingModel: envStatus.embeddingModel,
        missing: envStatus.missing,
      },
      database: {
        connected: dbConnected,
        pgvectorEnabled,
        error: dbError,
      },
    },
    { status: ok ? 200 : 503 }
  );
}
