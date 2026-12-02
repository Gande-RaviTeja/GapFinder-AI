import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getChatModel } from "@/lib/ai";
import { chunks, documents, getDb, questions } from "@/lib/db";
import { getGapMapData } from "@/lib/gaps";
import {
  QUIZ_GENERATION_SYSTEM_PROMPT,
  QUIZ_VERIFICATION_SYSTEM_PROMPT,
  buildQuizGenerationUserPrompt,
  buildQuizVerificationUserPrompt,
} from "@/lib/prompts";
import {
  allocateWeakTopicBudgets,
  validateQuestionStructure,
} from "@/lib/quiz-validation";
import { retrieveForQuestionGen } from "@/lib/retrieval";
import {
  questionVerificationOutputSchema,
  quizGenerationOutputSchema,
  type GeneratedQuestionCandidate,
  type PublicQuizQuestion,
} from "@/lib/schemas";
import { generateStructuredObject } from "@/lib/structured";

export interface GenerateQuizOptions {
  documentId: number;
  userId?: number;
  topics?: string[];
  count: number;
  mode?: "standard" | "weak_topics";
}

export interface GenerateQuizResult {
  questions: PublicQuizQuestion[];
  rejectedCount: number;
}

interface ContextChunk {
  id: number;
  page: number;
  content: string;
}

interface DraftedCandidate {
  topic: string;
  candidate: GeneratedQuestionCandidate;
  sourceChunkIds: number[];
  sourcePages: number[];
  citedChunks: ContextChunk[];
}

/**
 * Samples up to 4 chunks for a topic (hybrid top-4 plus random rotation)
 * to keep token usage lean while rotating coverage on repeat quizzes.
 */
async function sampleTopicContext(
  topic: string,
  documentId: number
): Promise<ContextChunk[]> {
  const retrieved = await retrieveForQuestionGen(topic, {
    documentId,
    limit: 4,
  });
  const db = getDb();

  const randomExtras = await db
    .select({
      id: chunks.id,
      page: chunks.page,
      content: chunks.content,
    })
    .from(chunks)
    .where(and(eq(chunks.documentId, documentId), eq(chunks.topic, topic)))
    .orderBy(sql`random()`)
    .limit(2);

  const byId = new Map<number, ContextChunk>();
  for (const c of retrieved) {
    byId.set(c.id, { id: c.id, page: c.page, content: c.content });
  }
  for (const extra of randomExtras) {
    if (!byId.has(extra.id)) {
      byId.set(extra.id, extra);
    }
  }

  return Array.from(byId.values()).slice(0, 4);
}

/**
 * Generates draft questions for one topic and runs structural grounding checks.
 */
async function draftTopicQuestions(
  topic: string,
  documentId: number,
  targetCount: number
): Promise<{ drafts: DraftedCandidate[]; rejectedCount: number }> {
  const contextChunks = await sampleTopicContext(topic, documentId);
  if (contextChunks.length === 0) {
    return { drafts: [], rejectedCount: 0 };
  }

  const chunkMap = new Map(contextChunks.map((c) => [c.id, c]));
  const model = getChatModel();
  const requestCount = Math.min(6, targetCount + 1);

  const generated = await generateStructuredObject({
    model,
    schema: quizGenerationOutputSchema,
    temperature: 0.2,
    system: QUIZ_GENERATION_SYSTEM_PROMPT,
    prompt: buildQuizGenerationUserPrompt(topic, contextChunks, requestCount),
  });

  let rejectedCount = 0;
  const drafts: DraftedCandidate[] = [];

  for (const candidate of generated.questions) {
    const check = validateQuestionStructure(candidate, contextChunks);
    if (!check.valid) {
      rejectedCount += 1;
      continue;
    }

    const citedChunks = check.filteredChunkIds
      .map((id) => chunkMap.get(id))
      .filter((c): c is ContextChunk => Boolean(c));

    const pages = Array.from(new Set(citedChunks.map((c) => c.page))).sort(
      (a, b) => a - b
    );

    drafts.push({
      topic,
      candidate,
      sourceChunkIds: check.filteredChunkIds,
      sourcePages: pages,
      citedChunks,
    });
  }

  return {
    drafts: drafts.slice(0, targetCount + 1),
    rejectedCount,
  };
}

/**
 * Runs one combined temperature-0 grounding verification audit across all drafted
 * questions, rejecting any item whose answerKey is not strictly supported by its chunks.
 * Batching verification into one call avoids rate-limit bursts and 1-item array edge cases.
 */
async function verifyDraftedQuestions(drafts: DraftedCandidate[]): Promise<{
  accepted: DraftedCandidate[];
  rejectedCount: number;
}> {
  if (drafts.length === 0) {
    return { accepted: [], rejectedCount: 0 };
  }

  const model = getChatModel();
  const verifyPayload = drafts.map((item, idx) => ({
    index: idx,
    type: item.candidate.type,
    prompt: item.candidate.prompt,
    options: item.candidate.options,
    answerKey: item.candidate.answerKey,
    citedChunks: item.citedChunks,
  }));

  const verification = await generateStructuredObject({
    model,
    schema: questionVerificationOutputSchema,
    temperature: 0,
    system: QUIZ_VERIFICATION_SYSTEM_PROMPT,
    prompt: buildQuizVerificationUserPrompt(verifyPayload),
  });

  const supportedSet = new Set(
    verification.results.filter((r) => r.supported).map((r) => r.index)
  );

  const accepted: DraftedCandidate[] = [];
  let rejectedCount = 0;

  drafts.forEach((item, idx) => {
    if (supportedSet.has(idx)) {
      accepted.push(item);
    } else {
      rejectedCount += 1;
    }
  });

  return { accepted, rejectedCount };
}

/**
 * Generates a verified quiz for a ready document, balancing across selected topics
 * and persisting accepted questions in Postgres.
 */
export async function generateQuizForDocument(
  options: GenerateQuizOptions
): Promise<GenerateQuizResult> {
  const db = getDb();

  const [doc] = await db
    .select()
    .from(documents)
    .where(
      typeof options.userId === "number"
        ? and(
            eq(documents.id, options.documentId),
            eq(documents.userId, options.userId)
          )
        : eq(documents.id, options.documentId)
    )
    .limit(1);

  if (!doc) {
    throw new Error("Document not found.");
  }
  if (doc.status !== "ready") {
    throw new Error("Document is not ready for quizzing yet.");
  }

  const topicRows = await db
    .select({ topic: chunks.topic })
    .from(chunks)
    .where(eq(chunks.documentId, options.documentId))
    .groupBy(chunks.topic);

  const availableTopics = topicRows.map((r) => r.topic).filter(Boolean);
  if (availableTopics.length === 0) {
    throw new Error("No indexed topics found in this document.");
  }

  const requestedTopics = options.topics?.length
    ? availableTopics.filter((t) => options.topics!.includes(t))
    : availableTopics.slice(0, Math.min(options.count, availableTopics.length));

  const selectedTopics =
    requestedTopics.length > 0 ? requestedTopics : availableTopics.slice(0, 1);

  let topicBudgets: Array<{ topic: string; count: number }>;

  if (options.mode === "weak_topics") {
    const gapData = await getGapMapData(options.documentId, options.userId);
    const masteryByTopic = new Map(
      gapData.topics.map((t) => [t.topic, t.masteryPct])
    );
    const pool =
      options.topics?.length && requestedTopics.length > 0
        ? requestedTopics
        : availableTopics;
    topicBudgets = allocateWeakTopicBudgets(pool, masteryByTopic, options.count);
  } else {
    const basePerTopic = Math.floor(options.count / selectedTopics.length);
    const remainder = options.count % selectedTopics.length;

    topicBudgets = selectedTopics
      .map((topic, idx) => ({
        topic,
        count: basePerTopic + (idx < remainder ? 1 : 0),
      }))
      .filter((entry) => entry.count > 0);
  }

  // Generate sequentially per topic to stay smoothly within provider TPM limits.
  const allDrafts: DraftedCandidate[] = [];
  let totalRejected = 0;

  for (const entry of topicBudgets) {

    const { drafts, rejectedCount } = await draftTopicQuestions(
      entry.topic,
      options.documentId,
      entry.count
    );
    allDrafts.push(...drafts.slice(0, entry.count));
    totalRejected += rejectedCount;
  }

  const verified = await verifyDraftedQuestions(allDrafts);
  const allAccepted = verified.accepted.slice(0, options.count);
  totalRejected += verified.rejectedCount;

  if (allAccepted.length === 0) {
    throw new Error(
      "Could not generate sufficiently grounded questions from the selected topics."
    );
  }

  const inserted = await db
    .insert(questions)
    .values(
      allAccepted.map((item) => ({
        documentId: options.documentId,
        topic: item.topic,
        type: item.candidate.type,
        prompt: item.candidate.prompt,
        options:
          item.candidate.type === "mcq" ? item.candidate.options : null,
        answerKey: item.candidate.answerKey,
        sourceChunkIds: item.sourceChunkIds,
      }))
    )
    .returning();

  const publicQuestions: PublicQuizQuestion[] = inserted.map((row, idx) => ({
    id: row.id,
    documentId: row.documentId,
    topic: row.topic,
    type: row.type,
    prompt: row.prompt,
    options: row.options,
    sourcePages: allAccepted[idx]?.sourcePages ?? [],
  }));

  return {
    questions: publicQuestions,
    rejectedCount: totalRejected,
  };
}
