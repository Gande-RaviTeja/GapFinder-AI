import { NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth";
import { chunks, documents, getDb } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

export interface QuizDocumentTopics {
  id: number;
  title: string;
  pages: number;
  topics: Array<{ topic: string; chunkCount: number }>;
}

/**
 * Lists ready documents and their topic chunk counts for quiz setup.
 */
export async function GET() {
  if (!getDatabaseUrl()) {
    return NextResponse.json({
      dbConfigured: false,
      documents: [] satisfies QuizDocumentTopics[],
    });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();
    const readyDocs = await db
      .select()
      .from(documents)
      .where(
        and(eq(documents.status, "ready"), eq(documents.userId, user.id))
      )
      .orderBy(desc(documents.createdAt));

    if (readyDocs.length === 0) {
      return NextResponse.json({
        dbConfigured: true,
        documents: [] satisfies QuizDocumentTopics[],
      });
    }

    const topicRows = await db
      .select({
        documentId: chunks.documentId,
        topic: chunks.topic,
        chunkCount: sql<number>`count(*)::int`,
      })
      .from(chunks)
      .where(
        inArray(
          chunks.documentId,
          readyDocs.map((d) => d.id)
        )
      )
      .groupBy(chunks.documentId, chunks.topic)
      .orderBy(chunks.topic);

    const topicsByDoc = new Map<
      number,
      Array<{ topic: string; chunkCount: number }>
    >();
    for (const row of topicRows) {
      const list = topicsByDoc.get(row.documentId) ?? [];
      list.push({
        topic: row.topic,
        chunkCount: Number(row.chunkCount ?? 0),
      });
      topicsByDoc.set(row.documentId, list);
    }

    const payload: QuizDocumentTopics[] = readyDocs.map((doc) => ({
      id: doc.id,
      title: doc.title,
      pages: doc.pages,
      topics: topicsByDoc.get(doc.id) ?? [],
    }));

    return NextResponse.json({
      dbConfigured: true,
      documents: payload,
    });
  } catch (error) {
    return NextResponse.json(
      {
        dbConfigured: true,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load quiz topics.",
        documents: [],
      },
      { status: 500 }
    );
  }
}
