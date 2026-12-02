import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { chunks, documents, getDb } from "@/lib/db";
import { getDatabaseUrl, getEnvStatus } from "@/lib/env";
import { getGapMapData } from "@/lib/gaps";
import { retrieveForTopic } from "@/lib/retrieval";
import type { CitedChunkDetail } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const docIdSchema = z.coerce.number().int().positive();

/**
 * Provides gap metadata, selectable topics, and retrieved source chunks
 * for the Remediation Tutor UI and clickable [p.X] citations.
 */
export async function GET(request: Request) {
  if (!getDatabaseUrl()) {
    return NextResponse.json({
      dbConfigured: false,
      gapTopics: [],
      availableTopics: [],
      selectedGap: null,
      sourceChunks: [] satisfies CitedChunkDetail[],
    });
  }

  const { searchParams } = new URL(request.url);
  const topic = searchParams.get("topic")?.trim() || "";
  const rawDocId = searchParams.get("documentId");

  let documentId: number | undefined;
  if (rawDocId) {
    const parsed = docIdSchema.safeParse(rawDocId);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid documentId query parameter." },
        { status: 400 }
      );
    }
    documentId = parsed.data;
  }

  try {
    const db = getDb();
    const gapData = await getGapMapData(documentId);

    const readyDocs = await db
      .select({ id: documents.id, title: documents.title })
      .from(documents)
      .where(eq(documents.status, "ready"))
      .orderBy(desc(documents.createdAt));

    const docTopicRows = await db
      .select({
        documentId: chunks.documentId,
        topic: chunks.topic,
        chunkCount: sql<number>`count(*)::int`,
      })
      .from(chunks)
      .groupBy(chunks.documentId, chunks.topic)
      .orderBy(chunks.topic);

    const docTitleMap = new Map(readyDocs.map((d) => [d.id, d.title]));
    const availableTopics = docTopicRows
      .filter((row) => docTitleMap.has(row.documentId))
      .map((row) => ({
        documentId: row.documentId,
        documentTitle: docTitleMap.get(row.documentId) ?? "Document",
        topic: row.topic,
        chunkCount: Number(row.chunkCount ?? 0),
      }));

    const selectedGap = topic
      ? gapData.topics.find(
          (t) =>
            t.topic.toLowerCase() === topic.toLowerCase() &&
            (documentId === undefined || t.documentId === documentId)
        ) ?? null
      : null;

    let sourceChunks: CitedChunkDetail[] = [];
    if (topic && getEnvStatus().configured) {
      const retrieved = await retrieveForTopic(
        topic,
        selectedGap?.topMissingConcepts ?? [],
        { documentId }
      );
      sourceChunks = retrieved.map((c) => ({
        id: c.id,
        page: c.page,
        topic: c.topic,
        content: c.content,
      }));
    }

    return NextResponse.json({
      dbConfigured: true,
      gapTopics: gapData.topics,
      availableTopics,
      selectedGap,
      sourceChunks,
    });
  } catch (error) {
    return NextResponse.json(
      {
        dbConfigured: true,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load tutor context.",
      },
      { status: 500 }
    );
  }
}
