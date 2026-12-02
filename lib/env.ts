import "server-only";
import { z } from "zod";

/**
 * Server-side environment schema.
 * Supports:
 * - Chat LLM: Groq (GROQ_API_KEY) or OpenAI (OPENAI_API_KEY)
 * - Embeddings (1536 dims): Google Gemini (GEMINI_API_KEY) or OpenAI (OPENAI_API_KEY)
 */
const serverEnvSchema = z
  .object({
    DATABASE_URL: z
      .string()
      .min(1, "DATABASE_URL is required")
      .refine(
        (val) =>
          val.startsWith("postgres://") || val.startsWith("postgresql://"),
        "DATABASE_URL must be a valid PostgreSQL connection string"
      ),
    GROQ_API_KEY: z.string().optional(),
    GROQ_CHAT_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_CHAT_MODEL: z.string().min(1).default("gpt-4o-mini"),
    OPENAI_EMBEDDING_MODEL: z.string().min(1).default("text-embedding-3-small"),
  })
  .refine(
    (data) => Boolean(data.GROQ_API_KEY?.trim() || data.OPENAI_API_KEY?.trim()),
    "Either GROQ_API_KEY or OPENAI_API_KEY is required for the chat LLM"
  )
  .refine(
    (data) =>
      Boolean(data.GEMINI_API_KEY?.trim() || data.OPENAI_API_KEY?.trim()),
    "Either GEMINI_API_KEY or OPENAI_API_KEY is required for 1536-dim embeddings"
  );

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export interface EnvStatus {
  configured: boolean;
  hasDatabaseUrl: boolean;
  hasOpenAiKey: boolean;
  hasGroqKey: boolean;
  hasGeminiKey: boolean;
  chatProvider: "groq" | "openai";
  chatModel: string;
  embeddingProvider: "gemini" | "openai";
  embeddingModel: string;
  missing: string[];
}

/**
 * Inspects environment configuration without throwing or exposing secret values.
 */
export function getEnvStatus(): EnvStatus {
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
  const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY?.trim());

  const missing: string[] = [];
  if (!hasDatabaseUrl) missing.push("DATABASE_URL");
  if (!hasGroqKey && !hasOpenAiKey) {
    missing.push("GROQ_API_KEY (or OPENAI_API_KEY)");
  }
  if (!hasGeminiKey && !hasOpenAiKey) {
    missing.push("GEMINI_API_KEY (or OPENAI_API_KEY)");
  }

  const chatProvider = hasGroqKey ? "groq" : "openai";
  const embeddingProvider = hasGeminiKey ? "gemini" : "openai";

  return {
    configured: missing.length === 0,
    hasDatabaseUrl,
    hasOpenAiKey,
    hasGroqKey,
    hasGeminiKey,
    chatProvider,
    chatModel:
      chatProvider === "groq"
        ? process.env.GROQ_CHAT_MODEL?.trim() || "openai/gpt-oss-120b"
        : process.env.OPENAI_CHAT_MODEL?.trim() || "gpt-4o-mini",
    embeddingProvider,
    embeddingModel:
      embeddingProvider === "gemini"
        ? process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001"
        : process.env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small",
    missing,
  };
}

let cachedEnv: ServerEnv | null = null;

/**
 * Returns validated server environment variables.
 */
export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;

  const parsed = serverEnvSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
    GROQ_API_KEY: process.env.GROQ_API_KEY?.trim() || undefined,
    GROQ_CHAT_MODEL: process.env.GROQ_CHAT_MODEL?.trim() || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || undefined,
    GEMINI_EMBEDDING_MODEL:
      process.env.GEMINI_EMBEDDING_MODEL?.trim() || undefined,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY?.trim() || undefined,
    OPENAI_CHAT_MODEL: process.env.OPENAI_CHAT_MODEL?.trim() || undefined,
    OPENAI_EMBEDDING_MODEL:
      process.env.OPENAI_EMBEDDING_MODEL?.trim() || undefined,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${details}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

/**
 * Returns DATABASE_URL after basic protocol check so DB health checks can run independently.
 */
export function getDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  if (!raw.startsWith("postgres://") && !raw.startsWith("postgresql://")) {
    return null;
  }
  return raw;
}
