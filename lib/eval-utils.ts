import { buildOrTsQuery } from "@/lib/retrieval-utils";

export type EvalVerdict = "correct" | "partial" | "wrong";

export interface EvalChunkCandidate {
  id: number;
  page: number;
  content: string;
}

export interface ConsistencySummary {
  agreement: number;
  majorityVerdict: EvalVerdict;
  unanimous: boolean;
}

export interface EvalRowResult {
  id: string;
  topic: string;
  goldPage: number;
  hitAt5: boolean;
  retrievedPages: number[];
  verdicts: EvalVerdict[];
  agreement: number;
  expectedVerdict: EvalVerdict;
  majorityVerdict: EvalVerdict;
  matchedExpected: boolean;
}

export interface RefusalRowResult {
  id: string;
  question: string;
  insufficientContext: boolean;
  refusalTextMatched: boolean;
  explanation: string;
}

/**
 * Checks whether any top-5 retrieved chunk matches the gold page and contains
 * the gold supporting phrase (normalized whitespace and case-insensitive).
 */
export function checkHitAt5(
  top5Chunks: EvalChunkCandidate[],
  goldPage: number,
  goldPhrase: string
): boolean {
  const normalize = (s: string) =>
    s.toLowerCase().replace(/\s+/g, " ").trim();
  const needle = normalize(goldPhrase);

  return top5Chunks
    .slice(0, 5)
    .some(
      (chunk) =>
        chunk.page === goldPage && normalize(chunk.content).includes(needle)
    );
}

/**
 * Computes verdict agreement across multiple grading runs (e.g., 3x at temp 0).
 * Agreement = max_count / total_runs (1.00 = 3/3, 0.67 = 2/3, 0.33 = 1/3).
 */
export function computeGradingConsistency(
  verdicts: EvalVerdict[]
): ConsistencySummary {
  if (verdicts.length === 0) {
    return { agreement: 0, majorityVerdict: "wrong", unanimous: false };
  }

  const counts = new Map<EvalVerdict, number>();
  for (const v of verdicts) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }

  let bestVerdict: EvalVerdict = verdicts[0];
  let bestCount = 0;

  for (const [verdict, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestVerdict = verdict;
    }
  }

  return {
    agreement: Number((bestCount / verdicts.length).toFixed(2)),
    majorityVerdict: bestVerdict,
    unanimous: bestCount === verdicts.length,
  };
}

/**
 * Lightweight deterministic lexical ranker used ONLY in `--offline` mode
 * when Postgres/OpenAI keys are absent, to verify dataset + gold passage alignment.
 */
export function rankChunksLexicallyTop5(
  query: string,
  chunks: EvalChunkCandidate[]
): EvalChunkCandidate[] {
  const terms = buildOrTsQuery(query)
    .split("|")
    .map((t) => t.trim())
    .filter(Boolean);

  return [...chunks]
    .map((chunk) => {
      const lower = chunk.content.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (lower.includes(term)) score += 1;
      }
      return { chunk, score };
    })
    .sort((a, b) => b.score - a.score || a.chunk.page - b.chunk.page)
    .slice(0, 5)
    .map((entry) => entry.chunk);
}

/**
 * Renders a Markdown evaluation report saved to `/docs/eval.md`.
 */
export function formatEvalMarkdownReport(params: {
  mode: "live" | "offline";
  timestamp: string;
  chatModel: string;
  embeddingModel: string;
  rows: EvalRowResult[];
  refusals: RefusalRowResult[];
}): string {
  const hitCount = params.rows.filter((r) => r.hitAt5).length;
  const hitRatePct =
    params.rows.length > 0
      ? ((hitCount / params.rows.length) * 100).toFixed(1)
      : "0.0";

  const avgAgreementPct =
    params.rows.length > 0
      ? (
          (params.rows.reduce((sum, r) => sum + r.agreement, 0) /
            params.rows.length) *
          100
        ).toFixed(1)
      : "N/A";

  const expectedMatches = params.rows.filter((r) => r.matchedExpected).length;
  const expectedAccPct =
    params.rows.length > 0
      ? ((expectedMatches / params.rows.length) * 100).toFixed(1)
      : "N/A";

  const refusalPasses = params.refusals.filter(
    (r) => r.insufficientContext && r.refusalTextMatched
  ).length;

  const modeBanner =
    params.mode === "live"
      ? "Live Hybrid Retrieval (pgvector HNSW + Postgres GIN RRF) + `generateObject` (3× runs @ temp 0)"
      : "Offline Verification Mode (no `DATABASE_URL` / `OPENAI_API_KEY` configured — lexical chunk verification + refusal sanitizer check; run `npm run eval` with `.env.local` for live pgvector + LLM metrics)";

  const tableLines = [
    "| ID | Topic | Gold p. | Hit@5 | Top-5 Pages | Expected | 3x Verdicts | Agreement |",
    "| --- | --- | :---: | :---: | --- | :---: | --- | :---: |",
    ...params.rows.map((row) => {
      const verdictsCell =
        row.verdicts.length > 0 ? row.verdicts.join(", ") : "offline-skip";
      const agreeCell =
        row.verdicts.length > 0
          ? `${Math.round(row.agreement * 100)}%`
          : "N/A";
      return `| ${row.id} | ${row.topic} | p.${row.goldPage} | ${row.hitAt5 ? "PASS" : "MISS"} | ${row.retrievedPages.map((p) => `p.${p}`).join(", ")} | ${row.expectedVerdict} | ${verdictsCell} | ${agreeCell} |`;
    }),
  ].join("\n");

  const refusalLines = [
    "| Case | Out-of-Scope Question | insufficient_context | Refusal Message |",
    "| --- | --- | :---: | --- |",
    ...params.refusals.map(
      (r) =>
        `| ${r.id} | ${r.question} | ${r.insufficientContext ? "true" : "false"} | ${r.explanation} |`
    ),
  ].join("\n");

  return `# GapFinder AI — RAG Evaluation Report

- **Timestamp:** ${params.timestamp}
- **Mode:** ${modeBanner}
- **Models:** Chat \`${params.chatModel}\` · Embeddings \`${params.embeddingModel}\`
- **Dataset:** 15 hand-written Q&A pairs on \`public/sample/study-guide.pdf\` + ${params.refusals.length} out-of-scope refusal tests

## Summary Metrics

| Metric | Result |
| --- | --- |
| **Retrieval Hit-Rate@5** | **${hitCount}/${params.rows.length} (${hitRatePct}%)** |
| **3× Grading Consistency (Agreement)** | **${params.mode === "live" ? `${avgAgreementPct}%` : "Skipped in offline mode"}** |
| **Verdict Match vs Expected** | **${params.mode === "live" ? `${expectedMatches}/${params.rows.length} (${expectedAccPct}%)` : "Skipped in offline mode"}** |
| **Out-of-Scope Refusal Pass Rate** | **${refusalPasses}/${params.refusals.length}** |

## Per-Question Results

${tableLines}

## Out-of-Scope Refusal Verification

${refusalLines}
`;
}
