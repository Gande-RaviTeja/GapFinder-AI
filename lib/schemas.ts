import { z } from "zod";

export const INGEST_STAGES = [
  "parsing",
  "chunking",
  "embedding",
  "tagging",
  "saving",
  "ready",
  "error",
] as const;

export type IngestStage = (typeof INGEST_STAGES)[number];

export const topicAssignmentItemSchema = z.object({
  chunkIndex: z
    .number()
    .int()
    .nonnegative()
    .describe("0-based chunk index within the provided batch"),
  topic: z
    .string()
    .min(2)
    .max(60)
    .describe("Concise 2-4 word Title Case study topic label"),
});

export const topicTaggingBatchSchema = z.object({
  assignments: z.array(topicAssignmentItemSchema),
});

export const topicMergeItemSchema = z.object({
  rawTopic: z.string().min(1),
  canonicalTopic: z
    .string()
    .min(2)
    .max(60)
    .describe("Canonical 2-4 word Title Case topic name"),
});

export const topicNormalizationSchema = z.object({
  merges: z.array(topicMergeItemSchema),
});

export interface IngestProgressEvent {
  stage: IngestStage;
  message: string;
  progress?: number;
  documentId?: number;
  documentTitle?: string;
  pages?: number;
  chunkCount?: number;
  topics?: string[];
  error?: string;
}

export interface DocumentSummary {
  id: number;
  title: string;
  pages: number;
  status: "pending" | "processing" | "ready" | "error";
  createdAt: string;
  chunkCount: number;
  topics: string[];
}

export const generatedQuestionSchema = z.object({
  type: z.enum(["mcq", "short"]),
  prompt: z
    .string()
    .min(10)
    .describe("Clear, self-contained question answerable from the chunks"),
  options: z
    .array(z.string().min(1))
    .nullable()
    .describe("Exactly 4 answer choices for mcq, or null for short-answer"),
  answerKey: z
    .string()
    .min(1)
    .describe(
      "Exact matching option text for mcq, or concise ground-truth answer for short"
    ),
  sourceChunkIds: z
    .array(z.number().int().positive())
    .min(1)
    .describe("IDs of the provided chunks that directly support the answerKey"),
  supportingQuote: z
    .string()
    .min(4)
    .describe("Short verbatim excerpt from one of the sourceChunkIds"),
});

export type GeneratedQuestionCandidate = z.infer<typeof generatedQuestionSchema>;

export const quizGenerationOutputSchema = z.object({
  questions: z.array(generatedQuestionSchema),
});

export const questionVerificationItemSchema = z.object({
  index: z.number().int().nonnegative(),
  supported: z
    .boolean()
    .describe(
      "True ONLY if the cited chunks explicitly contain and support the answerKey"
    ),
  reason: z.string().min(1),
});

export const questionVerificationOutputSchema = z.object({
  results: z.array(questionVerificationItemSchema),
});

export const generateQuizRequestSchema = z.object({
  documentId: z.number().int().positive(),
  topics: z.array(z.string().min(1)).optional(),
  count: z.number().int().min(1).max(12).default(6),
  mode: z.enum(["standard", "weak_topics"]).default("standard"),
});

export interface PublicQuizQuestion {
  id: number;
  documentId: number;
  topic: string;
  type: "mcq" | "short";
  prompt: string;
  options: string[] | null;
  sourcePages: number[];
}

export const gradingCitationSchema = z.object({
  chunkId: z.number().int().positive(),
  page: z.number().int().positive(),
  quote: z
    .string()
    .min(1)
    .describe("Short verbatim quote from the cited chunk (<= 20 words)"),
});

export const gradingOutputSchema = z.object({
  verdict: z.enum(["correct", "partial", "wrong"]),
  score: z
    .number()
    .min(0)
    .max(1)
    .describe("Numeric score between 0.0 and 1.0"),
  missing_concepts: z
    .array(z.string().min(1))
    .describe("Key concepts from the source passages missing from the student answer"),
  misconception: z
    .string()
    .nullable()
    .describe("Specific factual misconception in the student answer, or null if none"),
  explanation: z
    .string()
    .min(1)
    .describe(
      "Concise grounded explanation, or 'Not covered in your material.' when insufficient_context is true"
    ),
  citations: z.array(gradingCitationSchema),
  insufficient_context: z
    .boolean()
    .describe(
      "True if the provided source chunks do not contain enough evidence to judge the answer"
    ),
});

export type GradingOutput = z.infer<typeof gradingOutputSchema>;

export const gradeRequestSchema = z.object({
  questionId: z.number().int().positive(),
  studentAnswer: z.string().trim().min(1).max(4000),
});

export interface CitedChunkDetail {
  id: number;
  page: number;
  topic: string;
  content: string;
}

export interface GradeResponsePayload extends GradingOutput {
  attemptId: number;
  questionId: number;
  answerKey: string;
  citedChunks: CitedChunkDetail[];
}

export const tutorMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

export const tutorChatRequestSchema = z.object({
  topic: z.string().trim().min(1).max(120),
  documentId: z.number().int().positive().optional(),
  missingConcepts: z.array(z.string().min(1)).max(12).default([]),
  misconception: z.string().nullable().optional(),
  action: z
    .enum(["initial_gap", "simpler", "example", "followup"])
    .default("followup"),
  messages: z.array(tutorMessageSchema).max(20).default([]),
});



