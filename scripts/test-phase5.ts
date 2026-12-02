import assert from "node:assert/strict";
import {
  sanitizeGradingResult,
  truncateQuoteTo20Words,
} from "../lib/grading-utils";
import type { CitedChunkDetail } from "../lib/schemas";

const CHUNKS: CitedChunkDetail[] = [
  {
    id: 42,
    page: 5,
    topic: "Hybrid Retrieval",
    content:
      "Reciprocal Rank Fusion combines ordinal ranks with smoothing constant k = 60 without needing score calibration.",
  },
];

function run() {
  // 1. Quote truncation <= 20 words
  const longQuote =
    "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo";
  const truncated = truncateQuoteTo20Words(longQuote);
  const words = truncated.replace(/\.\.\.$/, "").trim().split(/\s+/);
  assert.equal(words.length, 20, "Quote must be truncated to <= 20 words");

  // 2. Drops hallucinated chunkId, corrects page from DB, clamps score
  const sanitized = sanitizeGradingResult(
    {
      verdict: "partial",
      score: 0.654,
      missing_concepts: ["smoothing constant k = 60"],
      misconception: "Confused RRF with weighted cosine averaging",
      explanation: "RRF merges ranks instead of raw scores.",
      citations: [
        { chunkId: 42, page: 99, quote: longQuote }, // wrong page -> corrected to 5
        { chunkId: 999, page: 1, quote: "hallucinated chunk" }, // dropped
      ],
      insufficient_context: false,
    },
    CHUNKS
  );

  assert.equal(sanitized.score, 0.65);
  assert.equal(sanitized.citations.length, 1);
  assert.equal(sanitized.citations[0].chunkId, 42);
  assert.equal(sanitized.citations[0].page, 5);

  // 3. Normalizes insufficient_context refusal
  const insufficient = sanitizeGradingResult(
    {
      verdict: "partial",
      score: 0.5,
      missing_concepts: [],
      misconception: null,
      explanation: "Maybe it uses quantum annealing.",
      citations: [],
      insufficient_context: true,
    },
    CHUNKS
  );
  assert.equal(insufficient.insufficient_context, true);
  assert.equal(insufficient.verdict, "wrong");
  assert.equal(insufficient.score, 0);
  assert.equal(insufficient.explanation, "Not covered in your material.");

  console.log(
    "Phase 5 unit checks passed: quote <= 20 words, hallucinated citation filtering, DB page correction, and insufficient-context abstention verified."
  );
}

run();
