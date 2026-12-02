import "server-only";
import { embed, embedMany } from "ai";
import { EMBEDDING_DIMENSIONS, getEmbeddingConfig } from "@/lib/ai";

const OPENAI_BATCH_SIZE = 64;
const GEMINI_BATCH_SIZE = 20;

/**
 * Generates 1536-dim embeddings in batches using Vercel AI SDK `embedMany`.
 * Uses smaller batches when targeting Gemini's free tier to avoid payload/rate throttling.
 */
export async function embedChunks(
  texts: string[],
  onBatchProgress?: (completed: number, total: number) => void
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const { provider, model } = getEmbeddingConfig();
  const batchSize =
    provider === "gemini" ? GEMINI_BATCH_SIZE : OPENAI_BATCH_SIZE;
  const providerOptions =
    provider === "gemini"
      ? { openai: { dimensions: EMBEDDING_DIMENSIONS } }
      : undefined;

  const vectors: number[][] = [];

  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = texts.slice(start, start + batchSize);
    const { embeddings } = await embedMany({
      model,
      values: batch,
      providerOptions,
      maxRetries: 2,
    });

    for (const vec of embeddings) {
      if (vec.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Expected ${EMBEDDING_DIMENSIONS}-dim embedding, received ${vec.length}`
        );
      }
      vectors.push(vec);
    }

    onBatchProgress?.(Math.min(start + batch.length, texts.length), texts.length);
  }

  return vectors;
}

/**
 * Generates a single 1536-dim embedding for retrieval queries.
 */
export async function embedQueryText(query: string): Promise<number[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error("Cannot embed an empty query");
  }

  const { provider, model } = getEmbeddingConfig();
  const providerOptions =
    provider === "gemini"
      ? { openai: { dimensions: EMBEDDING_DIMENSIONS } }
      : undefined;

  const { embedding } = await embed({
    model,
    value: trimmed,
    providerOptions,
    maxRetries: 2,
  });

  if (embedding.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected ${EMBEDDING_DIMENSIONS}-dim query embedding, received ${embedding.length}`
    );
  }

  return embedding;
}
