import { NextResponse } from "next/server";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth";
import { chunks, documents, getDb } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";
import type { DocumentSummary } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/**
 * Lists uploaded documents owned by the authenticated user.
 */
export async function GET() {
  if (!getDatabaseUrl()) {
    return NextResponse.json({
      dbConfigured: false,
      documents: [] satisfies DocumentSummary[],
    });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();
    const docs = await db
      .select()
      .from(documents)
      .where(eq(documents.userId, user.id))
      .orderBy(desc(documents.createdAt));

    if (docs.length === 0) {
      return NextResponse.json({
        dbConfigured: true,
        documents: [] satisfies DocumentSummary[],
      });
    }

    const statsRows = await db
      .select({
        documentId: chunks.documentId,
        chunkCount: sql<number>`count(*)::int`,
        topics: sql<string[]>`array_agg(DISTINCT ${chunks.topic})`,
      })
      .from(chunks)
      .where(
        inArray(
          chunks.documentId,
          docs.map((d) => d.id)
        )
      )
      .groupBy(chunks.documentId);

    const statsByDoc = new Map(
      statsRows.map((row) => [
        row.documentId,
        {
          chunkCount: Number(row.chunkCount ?? 0),
          topics: Array.isArray(row.topics)
            ? row.topics.filter(Boolean).sort()
            : [],
        },
      ])
    );

    const summaries: DocumentSummary[] = docs.map((doc) => {
      const stats = statsByDoc.get(doc.id);
      return {
        id: doc.id,
        title: doc.title,
        pages: doc.pages,
        status: doc.status,
        createdAt: doc.createdAt.toISOString(),
        chunkCount: stats?.chunkCount ?? 0,
        topics: stats?.topics ?? [],
      };
    });

    return NextResponse.json({
      dbConfigured: true,
      documents: summaries,
    });
  } catch (error) {
    return NextResponse.json(
      {
        dbConfigured: true,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load documents from database.",
        documents: [],
      },
      { status: 500 }
    );
  }
}
