import "server-only";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { attempts, documents, getDb, questions } from "@/lib/db";
import {
  computeTopicGapSummaries,
  type AttemptGapRow,
  type GapMapSummary,
  type TopicGapSummary,
} from "@/lib/gaps-utils";

export interface GapMapData {
  documents: Array<{ id: number; title: string }>;
  summary: GapMapSummary;
  topics: TopicGapSummary[];
}

/**
 * Loads graded attempts joined with question topics and document titles,
 * returning weakest-first topic mastery summaries.
 */
export async function getGapMapData(
  documentId?: number,
  userId?: number
): Promise<GapMapData> {
  const db = getDb();

  const docFilter =
    typeof userId === "number"
      ? and(eq(documents.status, "ready"), eq(documents.userId, userId))
      : eq(documents.status, "ready");

  const readyDocs = await db
    .select({
      id: documents.id,
      title: documents.title,
    })
    .from(documents)
    .where(docFilter)
    .orderBy(desc(documents.createdAt));

  const baseQuery = db
    .select({
      documentId: documents.id,
      documentTitle: documents.title,
      topic: questions.topic,
      score: attempts.score,
      verdict: attempts.verdict,
      missingConcepts: attempts.missingConcepts,
      misconception: attempts.misconception,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .innerJoin(questions, eq(attempts.questionId, questions.id))
    .innerJoin(documents, eq(questions.documentId, documents.id));

  const attemptConditions: SQL[] = [];
  if (typeof documentId === "number") {
    attemptConditions.push(eq(documents.id, documentId));
  }
  if (typeof userId === "number") {
    attemptConditions.push(eq(documents.userId, userId));
  }

  const rows =
    attemptConditions.length > 0
      ? await baseQuery
          .where(
            attemptConditions.length === 1
              ? attemptConditions[0]
              : and(...attemptConditions)
          )
          .orderBy(desc(attempts.createdAt))
      : await baseQuery.orderBy(desc(attempts.createdAt));

  const normalizedRows: AttemptGapRow[] = rows.map((row) => ({
    documentId: row.documentId,
    documentTitle: row.documentTitle,
    topic: row.topic,
    score: Number(row.score ?? 0),
    verdict: row.verdict,
    missingConcepts: Array.isArray(row.missingConcepts)
      ? row.missingConcepts
      : [],
    misconception: row.misconception,
    createdAt:
      row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
  }));

  const { summary, topics } = computeTopicGapSummaries(normalizedRows);

  return {
    documents: readyDocs,
    summary,
    topics,
  };
}
