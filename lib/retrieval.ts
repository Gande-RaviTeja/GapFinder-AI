import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { chunks, getDb } from "@/lib/db";
import { embedQueryText } from "@/lib/embeddings";
import {
  buildOrTsQuery,
  reciprocalRankFusion,
  type RankedChunkCandidate,
  type RetrievedChunk,
} from "@/lib/retrieval-utils";

export {
  buildOrTsQuery,
  reciprocalRankFusion,
  type RankedChunkCandidate,
  type RetrievedChunk,
};

const CANDIDATE_K = 20;
const FINAL_TOP_K = 5;
const RRF_K = 60;

export interface RetrievalOptions {
  documentId?: number;
  topic?: string;
  limit?: number;
}

function buildFilterClause(options: RetrievalOptions): SQL | undefined {
  const conditions: SQL[] = [];
  if (typeof options.documentId === "number") {
    conditions.push(eq(chunks.documentId, options.documentId));
  }
  if (options.topic?.trim()) {
    conditions.push(eq(chunks.topic, options.topic.trim()));
  }
  if (conditions.length === 0) return undefined;
  return conditions.length === 1 ? conditions[0] : and(...conditions);
}

/**
 * Retrieves top-20 chunks by pgvector cosine similarity (`1 - cosine_distance`).
 */
async function searchVectorTopK(
  query: string,
  options: RetrievalOptions,
  topK = CANDIDATE_K
): Promise<RankedChunkCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const queryEmbedding = await embedQueryText(trimmed);
  const vectorLiteral = `[${queryEmbedding.join(",")}]`;
  const filterClause = buildFilterClause(options);
  const db = getDb();

  const whereCondition = filterClause
    ? and(sql`${chunks.embedding} IS NOT NULL`, filterClause)
    : sql`${chunks.embedding} IS NOT NULL`;

  const rows = await db
    .select({
      id: chunks.id,
      documentId: chunks.documentId,
      content: chunks.content,
      page: chunks.page,
      topic: chunks.topic,
      tokenCount: chunks.tokenCount,
      rawScore: sql<number>`1 - (${chunks.embedding} <=> ${vectorLiteral}::vector)`,
    })
    .from(chunks)
    .where(whereCondition)
    .orderBy(sql`${chunks.embedding} <=> ${vectorLiteral}::vector ASC`)
    .limit(topK);

  return rows.map((r) => ({
    id: r.id,
    documentId: r.documentId,
    content: r.content,
    page: r.page,
    topic: r.topic,
    tokenCount: r.tokenCount,
    rawScore: Number(r.rawScore ?? 0),
  }));
}

/**
 * Retrieves top-20 chunks via PostgreSQL GIN full-text search using `ts_rank_cd`.
 */
async function searchFullTextTopK(
  query: string,
  options: RetrievalOptions,
  topK = CANDIDATE_K
): Promise<RankedChunkCandidate[]> {
  const orQuery = buildOrTsQuery(query);
  if (!orQuery) return [];

  const filterClause = buildFilterClause(options);
  const db = getDb();
  const tsQueryExpr = sql`to_tsquery('english', ${orQuery})`;
  const matchExpr = sql`${chunks.tsv} @@ ${tsQueryExpr}`;

  const whereCondition = filterClause ? and(matchExpr, filterClause) : matchExpr;

  const rows = await db
    .select({
      id: chunks.id,
      documentId: chunks.documentId,
      content: chunks.content,
      page: chunks.page,
      topic: chunks.topic,
      tokenCount: chunks.tokenCount,
      rawScore: sql<number>`ts_rank_cd(${chunks.tsv}, ${tsQueryExpr})`,
    })
    .from(chunks)
    .where(whereCondition)
    .orderBy(sql`ts_rank_cd(${chunks.tsv}, ${tsQueryExpr}) DESC`)
    .limit(topK);

  return rows.map((r) => ({
    id: r.id,
    documentId: r.documentId,
    content: r.content,
    page: r.page,
    topic: r.topic,
    tokenCount: r.tokenCount,
    rawScore: Number(r.rawScore ?? 0),
  }));
}

/**
 * Executes hybrid search (vector top-20 + Postgres full-text top-20)
 * merged with Reciprocal Rank Fusion (k = 60) and returns top-5 chunks.
 */
export async function hybridSearch(
  query: string,
  options: RetrievalOptions = {}
): Promise<RetrievedChunk[]> {
  const limit = options.limit ?? FINAL_TOP_K;
  const [vectorCandidates, textCandidates] = await Promise.all([
    searchVectorTopK(query, options, CANDIDATE_K),
    searchFullTextTopK(query, options, CANDIDATE_K),
  ]);

  return reciprocalRankFusion(vectorCandidates, textCandidates, RRF_K, limit);
}

/**
 * Retrieves top-5 topic-grounded chunks for generating quiz questions.
 */
export async function retrieveForQuestionGen(
  topic: string,
  options: Omit<RetrievalOptions, "topic"> = {}
): Promise<RetrievedChunk[]> {
  const cleanTopic = topic.trim();
  if (!cleanTopic) return [];

  return hybridSearch(cleanTopic, {
    ...options,
    topic: cleanTopic,
    limit: options.limit ?? FINAL_TOP_K,
  });
}

/**
 * Retrieves top-5 source chunks for grading a student's answer against the material.
 * Combines the question and non-trivial student answer so both target concepts
 * and student-mentioned terms/misconceptions are surfaced.
 */
export async function retrieveForGrading(
  question: string,
  answer: string,
  options: RetrievalOptions = {}
): Promise<RetrievedChunk[]> {
  const normalizedAnswer = answer.trim();
  const isUnknownPlaceholder =
    !normalizedAnswer ||
    /^i\s*don['’]?t\s*know\.?$/i.test(normalizedAnswer);

  const combinedQuery = isUnknownPlaceholder
    ? question.trim()
    : `${question.trim()} ${normalizedAnswer}`;

  return hybridSearch(combinedQuery, {
    documentId: options.documentId,
    limit: options.limit ?? FINAL_TOP_K,
  });
}

/**
 * Retrieves top-5 chunks for targeted remediation on a topic and its missed concepts.
 * Starts scoped to the topic; if fewer than 3 chunks match, widens across the document
 * so prerequisite or cross-section explanations are still included.
 */
export async function retrieveForTopic(
  topic: string,
  missingConcepts: string[] = [],
  options: Omit<RetrievalOptions, "topic"> = {}
): Promise<RetrievedChunk[]> {
  const query = [topic.trim(), ...missingConcepts.map((c) => c.trim())]
    .filter(Boolean)
    .join(" ");

  if (!query) return [];

  const limit = options.limit ?? FINAL_TOP_K;
  const topicResults = await hybridSearch(query, {
    documentId: options.documentId,
    topic: topic.trim(),
    limit,
  });

  if (topicResults.length >= Math.min(3, limit)) {
    return topicResults;
  }

  const documentWideResults = await hybridSearch(query, {
    documentId: options.documentId,
    limit,
  });

  // Merge keeping topic-scoped matches first without duplicate chunk IDs.
  const seen = new Set(topicResults.map((c) => c.id));
  const combined = [...topicResults];
  for (const item of documentWideResults) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      combined.push(item);
    }
    if (combined.length >= limit) break;
  }

  return combined;
}
