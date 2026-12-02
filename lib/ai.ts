import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { getServerEnv } from "@/lib/env";

export const EMBEDDING_DIMENSIONS = 1536;

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const GEMINI_OPENAI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai";

/**
 * Returns the configured chat/reasoning model:
 * - Uses Groq Chat Completions when GROQ_API_KEY is set (default: openai/gpt-oss-20b)
 * - Falls back to OpenAI when only OPENAI_API_KEY is configured (default: gpt-4o-mini)
 */
export function getChatModel() {
  const env = getServerEnv();
  if (env.GROQ_API_KEY) {
    const groq = createOpenAI({
      apiKey: env.GROQ_API_KEY,
      baseURL: GROQ_BASE_URL,
    });
    // Use `.chat()` so requests target `/chat/completions` rather than OpenAI's `/responses` endpoint.
    return groq.chat(env.GROQ_CHAT_MODEL);
  }

  const openai = createOpenAI({
    apiKey: env.OPENAI_API_KEY,
  });
  return openai(env.OPENAI_CHAT_MODEL);
}

/**
 * Returns an ordered list of chat models (primary + fallback) so callers can
 * fail over cleanly when a free-tier Groq model hits its daily TPD cap.
 */
export function getChatModelCandidates() {
  const env = getServerEnv();
  if (env.GROQ_API_KEY) {
    const groq = createOpenAI({
      apiKey: env.GROQ_API_KEY,
      baseURL: GROQ_BASE_URL,
    });
    const orderedIds = Array.from(
      new Set([
        env.GROQ_CHAT_MODEL,
        "openai/gpt-oss-20b",
        "openai/gpt-oss-120b",
      ])
    );
    return orderedIds.map((id) => groq.chat(id));
  }

  return [getChatModel()];
}

/**
 * Returns the configured 1536-dim embedding model and whether custom dimensions should be passed:
 * - Uses Google Gemini's OpenAI-compatible embeddings endpoint when GEMINI_API_KEY is set
 * - Falls back to OpenAI `text-embedding-3-small` when OPENAI_API_KEY is configured
 */
export function getEmbeddingConfig() {
  const env = getServerEnv();
  if (env.GEMINI_API_KEY) {
    const gemini = createOpenAI({
      apiKey: env.GEMINI_API_KEY,
      baseURL: GEMINI_OPENAI_BASE_URL,
    });
    return {
      provider: "gemini" as const,
      model: gemini.embedding(env.GEMINI_EMBEDDING_MODEL),
    };
  }

  const openai = createOpenAI({
    apiKey: env.OPENAI_API_KEY,
  });
  return {
    provider: "openai" as const,
    model: openai.embedding(env.OPENAI_EMBEDDING_MODEL),
  };
}

/**
 * Convenience accessor matching the original helper signature.
 */
export function getEmbeddingModel() {
  return getEmbeddingConfig().model;
}
