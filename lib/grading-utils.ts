import type { CitedChunkDetail, GradingOutput } from "@/lib/schemas";

const MAX_QUOTE_WORDS = 20;

/**
 * Enforces the <= 20 words citation quote budget cleanly at word boundaries.
 */
export function truncateQuoteTo20Words(quote: string): string {
  const words = quote.trim().split(/\s+/).filter(Boolean);
  if (words.length <= MAX_QUOTE_WORDS) {
    return words.join(" ");
  }
  return `${words.slice(0, MAX_QUOTE_WORDS).join(" ")}...`;
}

/**
 * Post-processes LLM grading output against authoritative retrieved chunks:
 * - Drops hallucinated chunkIds not present in retrieved context
 * - Replaces page numbers with the true page stored in Postgres
 * - Enforces quote <= 20 words
 * - Clamps score to [0, 1] and aligns insufficient_context refusal wording
 */
export function sanitizeGradingResult(
  raw: GradingOutput,
  retrievedChunks: CitedChunkDetail[]
): GradingOutput {
  const chunkById = new Map(retrievedChunks.map((c) => [c.id, c]));

  const seenChunkIds = new Set<number>();
  const sanitizedCitations = raw.citations
    .map((citation) => {
      const match = chunkById.get(citation.chunkId);
      if (!match || seenChunkIds.has(match.id)) return null;
      seenChunkIds.add(match.id);
      return {
        chunkId: match.id,
        page: match.page,
        quote: truncateQuoteTo20Words(citation.quote),
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  if (raw.insufficient_context || retrievedChunks.length === 0) {
    return {
      verdict: "wrong",
      score: 0,
      missing_concepts: raw.missing_concepts,
      misconception: null,
      explanation: raw.explanation.toLowerCase().includes("not covered in your material")
        ? raw.explanation
        : "Not covered in your material.",
      citations: sanitizedCitations,
      insufficient_context: true,
    };
  }

  const clampedScore = Math.max(0, Math.min(1, Number(raw.score.toFixed(2))));

  return {
    verdict: raw.verdict,
    score: clampedScore,
    missing_concepts: raw.missing_concepts
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 6),
    misconception: raw.misconception?.trim() || null,
    explanation: raw.explanation.trim(),
    citations: sanitizedCitations,
    insufficient_context: false,
  };
}
