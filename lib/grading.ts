import "server-only";
import { and, eq } from "drizzle-orm";
import { getChatModel } from "@/lib/ai";
import { attempts, documents, getDb, questions } from "@/lib/db";
import { sanitizeGradingResult } from "@/lib/grading-utils";
import { GRADING_SYSTEM_PROMPT, buildGradingUserPrompt } from "@/lib/prompts";
import { retrieveForGrading } from "@/lib/retrieval";
import {
  gradingOutputSchema,
  type CitedChunkDetail,
  type GradeResponsePayload,
  type GradingOutput,
} from "@/lib/schemas";
import { generateStructuredObject } from "@/lib/structured";

export interface GradeWithRagInput {
  questionPrompt: string;
  studentAnswer: string;
  documentId?: number;
  answerKey?: string;
}

/**
 * Retrieves top-5 chunks for (question + studentAnswer) and grades strictly
 * at temperature 0 against those chunks only. Shared by /api/quiz/grade and eval.ts.
 */
export async function gradeAnswerWithRag(
  input: GradeWithRagInput
): Promise<{
  result: GradingOutput;
  retrievedChunks: CitedChunkDetail[];
}> {
  const retrieved = await retrieveForGrading(
    input.questionPrompt,
    input.studentAnswer,
    { documentId: input.documentId }
  );

  const chunkDetails: CitedChunkDetail[] = retrieved.map((c) => ({
    id: c.id,
    page: c.page,
    topic: c.topic,
    content: c.content,
  }));

  if (chunkDetails.length === 0) {
    return {
      result: {
        verdict: "wrong",
        score: 0,
        missing_concepts: [],
        misconception: null,
        explanation: "Not covered in your material.",
        citations: [],
        insufficient_context: true,
      },
      retrievedChunks: [],
    };
  }

  const object = await generateStructuredObject({
    model: getChatModel(),
    schema: gradingOutputSchema,
    temperature: 0,
    system: GRADING_SYSTEM_PROMPT,
    prompt: buildGradingUserPrompt({
      questionPrompt: input.questionPrompt,
      studentAnswer: input.studentAnswer,
      chunks: chunkDetails,
      answerKey: input.answerKey,
    }),
  });

  const sanitized = sanitizeGradingResult(object, chunkDetails);

  return {
    result: sanitized,
    retrievedChunks: chunkDetails,
  };
}

/**
 * Loads a stored quiz question, grades the student's answer via RAG,
 * persists the attempt row, and returns feedback + cited source chunks.
 */
export async function gradeQuestionAttempt(params: {
  questionId: number;
  studentAnswer: string;
  userId?: number;
}): Promise<GradeResponsePayload> {
  const db = getDb();

  const [question] = await db
    .select({
      id: questions.id,
      documentId: questions.documentId,
      prompt: questions.prompt,
      answerKey: questions.answerKey,
    })
    .from(questions)
    .innerJoin(documents, eq(questions.documentId, documents.id))
    .where(
      typeof params.userId === "number"
        ? and(
            eq(questions.id, params.questionId),
            eq(documents.userId, params.userId)
          )
        : eq(questions.id, params.questionId)
    )
    .limit(1);

  if (!question) {
    throw new Error("Question not found.");
  }

  const { result, retrievedChunks } = await gradeAnswerWithRag({
    questionPrompt: question.prompt,
    studentAnswer: params.studentAnswer,
    documentId: question.documentId,
    answerKey: question.answerKey,
  });

  const [insertedAttempt] = await db
    .insert(attempts)
    .values({
      questionId: question.id,
      studentAnswer: params.studentAnswer,
      verdict: result.verdict,
      missingConcepts: result.missing_concepts,
      misconception: result.misconception,
      citations: result.citations,
      score: result.score,
    })
    .returning({ id: attempts.id });

  const citedIdSet = new Set(result.citations.map((c) => c.chunkId));
  const citedChunks = retrievedChunks.filter((c) => citedIdSet.has(c.id));

  return {
    ...result,
    attemptId: insertedAttempt.id,
    questionId: question.id,
    answerKey: question.answerKey,
    citedChunks,
  };
}
