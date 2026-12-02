import type { GeneratedQuestionCandidate } from "@/lib/schemas";

export interface GroundingChunkRef {
  id: number;
  page: number;
  content: string;
}

export interface StructuralValidationResult {
  valid: boolean;
  reason?: string;
  filteredChunkIds: number[];
}

/**
 * Normalizes text for resilient substring / token overlap verification
 * against PDF extraction whitespace and punctuation differences.
 */
function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Validates structural grounding invariants before running the LLM verifier:
 * 1. Every referenced `sourceChunkIds` entry must exist in the retrieved context.
 * 2. MCQs must have 4 unique options and `answerKey` must match one option.
 * 3. `supportingQuote` must share meaningful overlap with at least one cited chunk.
 */
export function validateQuestionStructure(
  candidate: GeneratedQuestionCandidate,
  contextChunks: GroundingChunkRef[]
): StructuralValidationResult {
  const chunkMap = new Map(contextChunks.map((c) => [c.id, c]));

  const validChunkIds = Array.from(
    new Set(candidate.sourceChunkIds.filter((id) => chunkMap.has(id)))
  );

  if (validChunkIds.length === 0) {
    return {
      valid: false,
      reason: "None of the cited sourceChunkIds exist in retrieved context.",
      filteredChunkIds: [],
    };
  }

  if (candidate.type === "mcq") {
    if (!candidate.options || candidate.options.length !== 4) {
      return {
        valid: false,
        reason: "MCQ must have exactly 4 answer options.",
        filteredChunkIds: validChunkIds,
      };
    }

    const normalizedOptions = candidate.options.map((o) => o.trim());
    if (new Set(normalizedOptions.map((o) => o.toLowerCase())).size !== 4) {
      return {
        valid: false,
        reason: "MCQ options must be distinct.",
        filteredChunkIds: validChunkIds,
      };
    }

    const answerMatch = normalizedOptions.some(
      (opt) => opt.toLowerCase() === candidate.answerKey.trim().toLowerCase()
    );
    if (!answerMatch) {
      return {
        valid: false,
        reason: "MCQ answerKey does not match any provided option.",
        filteredChunkIds: validChunkIds,
      };
    }
  } else if (candidate.options !== null) {
    return {
      valid: false,
      reason: "Short-answer question must not include MCQ options.",
      filteredChunkIds: validChunkIds,
    };
  }

  // Verify supportingQuote actually overlaps the cited chunks' text.
  const combinedCitedText = normalizeForQuoteMatch(
    validChunkIds.map((id) => chunkMap.get(id)?.content ?? "").join(" ")
  );
  const quoteTokens = normalizeForQuoteMatch(candidate.supportingQuote)
    .split(" ")
    .filter((t) => t.length >= 3);

  if (quoteTokens.length > 0) {
    const matchedTokens = quoteTokens.filter((t) =>
      combinedCitedText.includes(t)
    );
    const overlapRatio = matchedTokens.length / quoteTokens.length;
    if (overlapRatio < 0.6) {
      return {
        valid: false,
        reason: "Supporting quote is not grounded in the cited chunks.",
        filteredChunkIds: validChunkIds,
      };
    }
  }

  return {
    valid: true,
    filteredChunkIds: validChunkIds,
  };
}

export interface TopicBudget {
  topic: string;
  count: number;
}

/**
 * Allocates quiz question counts weighted toward low-mastery topics.
 * Weight = max(10, 100 - masteryPct) so weaker topics receive proportionally
 * more questions while never starving completely if multiple weak topics exist.
 */
export function allocateWeakTopicBudgets(
  availableTopics: string[],
  masteryByTopic: Map<string, number>,
  totalCount: number
): TopicBudget[] {
  if (availableTopics.length === 0 || totalCount <= 0) return [];

  const scored = availableTopics.map((topic) => {
    const mastery = masteryByTopic.get(topic);
    // Unattempted topics default to neutral 50% mastery priority if no attempts exist yet.
    const effectiveMastery = typeof mastery === "number" ? mastery : 50;
    const weight = Math.max(10, 100 - effectiveMastery);
    return { topic, effectiveMastery, weight };
  });

  // Sort weakest-first and cap candidate pool to at most `totalCount` topics.
  scored.sort((a, b) => {
    if (a.effectiveMastery !== b.effectiveMastery) {
      return a.effectiveMastery - b.effectiveMastery;
    }
    return a.topic.localeCompare(b.topic);
  });

  const pool = scored.slice(0, Math.min(totalCount, scored.length));
  const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);

  // Give each topic in the weakest pool at least 1 question, then distribute remaining slots by weight.
  const allocations = pool.map((item) => ({
    topic: item.topic,
    weight: item.weight,
    count: 1,
  }));

  let remaining = totalCount - allocations.length;
  while (remaining > 0) {
    // Pick topic with largest deficit relative to its proportional target share.
    let bestIdx = 0;
    let bestDeficit = -Infinity;

    allocations.forEach((entry, idx) => {
      const targetShare = (entry.weight / totalWeight) * totalCount;
      const deficit = targetShare - entry.count;
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        bestIdx = idx;
      }
    });

    allocations[bestIdx].count += 1;
    remaining -= 1;
  }

  return allocations.map(({ topic, count }) => ({ topic, count }));
}

