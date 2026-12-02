import "server-only";
import { generateObject, generateText, type LanguageModel } from "ai";
import type { z } from "zod";
import { getChatModelCandidates } from "@/lib/ai";

const ARRAY_WRAPPER_KEYS = [
  "results",
  "questions",
  "assignments",
  "merges",
  "citations",
  "missing_concepts",
  "sourceChunkIds",
] as const;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(message: string): number {
  const msMatch = message.match(/try again in\s+(\d+(?:\.\d+)?)ms/i);
  if (msMatch) {
    return Math.min(5000, Math.max(600, Math.ceil(Number(msMatch[1])) + 250));
  }
  const secMatch = message.match(/try again in\s+(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    return Math.min(6000, Math.max(800, Math.ceil(Number(secMatch[1]) * 1000) + 250));
  }
  return 2000;
}

function isDailyQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.toLowerCase().includes("tokens per day") ||
    msg.includes("(TPD)")
  );
}

function isRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes("Rate limit reached") ||
    msg.includes("429") ||
    msg.toLowerCase().includes("tokens per minute")
  );
}

function isJsonSchemaFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes("jsonschema:") ||
    msg.includes("does not validate") ||
    msg.includes("Generated JSON does not match") ||
    msg.includes("NoObjectGeneratedError") ||
    msg.includes("failed_generation")
  );
}

/**
 * Normalizes common single-item JSON slips (e.g. `{ results: { ... } }` -> `{ results: [{ ... }] }`)
 * observed on OpenAI-compatible inference providers for 1-element batches.
 */
function repairSingleObjectArrays(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const copy: Record<string, unknown> = { ...(raw as Record<string, unknown>) };

  for (const key of ARRAY_WRAPPER_KEYS) {
    const val = copy[key];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      copy[key] = [val];
    }
  }

  // Also normalize nested question arrays when present.
  if (Array.isArray(copy.questions)) {
    copy.questions = copy.questions.map((q) => repairSingleObjectArrays(q));
  }

  return copy;
}

function extractJsonObjectFromText(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Model did not return valid JSON.");
  }
}

/**
 * Wrapper around `generateObject` with daily quota fallback across configured models,
 * per-minute rate-limit backoff, and non-strict JSON fallback + single-object array repair.
 */
export async function generateStructuredObject<T extends z.ZodTypeAny>(params: {
  model?: LanguageModel;
  schema: T;
  system: string;
  prompt: string;
  temperature?: number;
}): Promise<z.infer<T>> {
  const candidates = params.model
    ? [params.model, ...getChatModelCandidates().slice(1)]
    : getChatModelCandidates();

  let lastError: unknown;

  for (const activeModel of candidates) {
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const { object } = await generateObject({
          model: activeModel,
          schema: params.schema,
          system: params.system,
          prompt: params.prompt,
          temperature: params.temperature ?? 0,
          maxRetries: 1,
        });
        return object as z.infer<T>;
      } catch (error) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error);

        // Daily TPD quota won't reset in seconds; immediately try next fallback model.
        if (isDailyQuotaError(error)) {
          break;
        }

        if (isRateLimitError(error) && attempt < maxAttempts) {
          await sleep(parseRetryDelayMs(msg));
          continue;
        }

        if (isJsonSchemaFailure(error)) {
          // Fallback: ask for plain JSON and repair/validate with Zod locally.
          const fallbackPrompt = `${params.prompt}\n\nIMPORTANT: Respond with ONLY a valid JSON object matching the required fields. Ensure array fields (such as "results", "questions", "assignments", "citations", "missing_concepts", "sourceChunkIds") are ALWAYS JSON arrays [...] even when containing 1 element.`;

          const { text } = await generateText({
            model: activeModel,
            system: `${params.system}\nOutput valid JSON only — no markdown fences or extra commentary.`,
            prompt: fallbackPrompt,
            temperature: params.temperature ?? 0,
            maxRetries: 1,
          });

          const parsed = repairSingleObjectArrays(
            extractJsonObjectFromText(text)
          );
          return params.schema.parse(parsed) as z.infer<T>;
        }

        throw error;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Structured generation failed across available models.");
}
