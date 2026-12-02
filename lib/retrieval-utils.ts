export interface RankedChunkCandidate {
  id: number;
  documentId: number;
  content: string;
  page: number;
  topic: string;
  tokenCount: number;
  rawScore: number;
}

export interface RetrievedChunk {
  id: number;
  documentId: number;
  content: string;
  page: number;
  topic: string;
  tokenCount: number;
  /** Combined Reciprocal Rank Fusion score */
  score: number;
  vectorRank: number | null;
  vectorSimilarity: number | null;
  textRank: number | null;
  textScore: number | null;
}

/**
 * Extracts sanitized alphanumeric lexemes and joins them with OR (`|`) for Postgres `to_tsquery`.
 *
 * Why OR instead of `plainto_tsquery` (AND): student answers and natural-language questions
 * contain conversational words that don't all appear together in one textbook chunk.
 * Joining terms with `|` matches any relevant term and lets `ts_rank_cd` rank high-overlap chunks first.
 */
export function buildOrTsQuery(input: string): string {
  const tokens = input
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.filter((t) => t.length >= 2);

  if (!tokens || tokens.length === 0) return "";

  const unique = Array.from(new Set(tokens)).slice(0, 24);
  return unique.join(" | ");
}

/**
 * Merges vector top-K and full-text top-K candidates using Reciprocal Rank Fusion:
 *   RRF(d) = sum( 1 / (k + rank_i(d)) )
 * Uses standard k = 60 to avoid needing fragile score calibration between cosine and ts_rank.
 */
export function reciprocalRankFusion(
  vectorCandidates: RankedChunkCandidate[],
  textCandidates: RankedChunkCandidate[],
  k = 60,
  limit = 5
): RetrievedChunk[] {
  const merged = new Map<number, RetrievedChunk>();

  vectorCandidates.forEach((candidate, idx) => {
    const rank = idx + 1;
    const rrfContribution = 1 / (k + rank);
    merged.set(candidate.id, {
      id: candidate.id,
      documentId: candidate.documentId,
      content: candidate.content,
      page: candidate.page,
      topic: candidate.topic,
      tokenCount: candidate.tokenCount,
      score: rrfContribution,
      vectorRank: rank,
      vectorSimilarity: candidate.rawScore,
      textRank: null,
      textScore: null,
    });
  });

  textCandidates.forEach((candidate, idx) => {
    const rank = idx + 1;
    const rrfContribution = 1 / (k + rank);
    const existing = merged.get(candidate.id);

    if (existing) {
      existing.score += rrfContribution;
      existing.textRank = rank;
      existing.textScore = candidate.rawScore;
    } else {
      merged.set(candidate.id, {
        id: candidate.id,
        documentId: candidate.documentId,
        content: candidate.content,
        page: candidate.page,
        topic: candidate.topic,
        tokenCount: candidate.tokenCount,
        score: rrfContribution,
        vectorRank: null,
        vectorSimilarity: null,
        textRank: rank,
        textScore: candidate.rawScore,
      });
    }
  });

  return Array.from(merged.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Tie-break by vector rank then text rank so ordering is deterministic.
      return (a.vectorRank ?? 999) - (b.vectorRank ?? 999);
    })
    .slice(0, limit);
}
