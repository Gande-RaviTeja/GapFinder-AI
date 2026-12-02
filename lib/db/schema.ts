import { sql, type SQL } from "drizzle-orm";
import {
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  vector,
} from "drizzle-orm/pg-core";

/**
 * Custom Drizzle type for PostgreSQL `tsvector` used for full-text search
 * alongside pgvector cosine similarity in hybrid retrieval.
 */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const documentStatusEnum = pgEnum("document_status", [
  "pending",
  "processing",
  "ready",
  "error",
]);

export const questionTypeEnum = pgEnum("question_type", ["mcq", "short"]);

export const attemptVerdictEnum = pgEnum("attempt_verdict", [
  "correct",
  "partial",
  "wrong",
]);

export interface AttemptCitation {
  chunkId: number;
  page: number;
  quote: string;
}

/**
 * Uploaded study materials (notes, slides, textbook PDFs).
 */
export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  pages: integer("pages").notNull().default(0),
  status: documentStatusEnum("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Page-scoped text chunks with 1536-dim OpenAI embeddings and stored tsvector.
 * Both an HNSW cosine index and a GIN full-text index power hybrid RRF retrieval.
 */
export const chunks = pgTable(
  "chunks",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    page: integer("page").notNull(),
    topic: text("topic").notNull().default("General"),
    tokenCount: integer("token_count").notNull().default(0),
    embedding: vector("embedding", { dimensions: 1536 }),
    // Generated column keeps full-text index automatically synchronized with chunk text.
    tsv: tsvector("tsv").generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english', content)`
    ),
  },
  (table) => [
    index("chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops")
    ),
    index("chunks_tsv_gin_idx").using("gin", table.tsv),
    index("chunks_document_topic_idx").on(table.documentId, table.topic),
  ]
);

/**
 * Generated quiz items strictly grounded in `sourceChunkIds`.
 */
export const questions = pgTable(
  "questions",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    topic: text("topic").notNull(),
    type: questionTypeEnum("type").notNull(),
    prompt: text("prompt").notNull(),
    options: jsonb("options").$type<string[] | null>().default(null),
    answerKey: text("answer_key").notNull(),
    sourceChunkIds: integer("source_chunk_ids").array().notNull(),
  },
  (table) => [
    index("questions_document_topic_idx").on(table.documentId, table.topic),
  ]
);

/**
 * Student answers graded against retrieved source chunks, storing gaps & citations.
 */
export const attempts = pgTable(
  "attempts",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    studentAnswer: text("student_answer").notNull(),
    verdict: attemptVerdictEnum("verdict").notNull(),
    missingConcepts: jsonb("missing_concepts")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    misconception: text("misconception"),
    citations: jsonb("citations")
      .$type<AttemptCitation[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    score: real("score").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("attempts_question_created_idx").on(
      table.questionId,
      table.createdAt
    ),
  ]
);

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type Chunk = typeof chunks.$inferSelect;
export type NewChunk = typeof chunks.$inferInsert;
export type Question = typeof questions.$inferSelect;
export type NewQuestion = typeof questions.$inferInsert;
export type Attempt = typeof attempts.$inferSelect;
export type NewAttempt = typeof attempts.$inferInsert;
