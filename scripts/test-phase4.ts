import assert from "node:assert/strict";
import { validateQuestionStructure } from "../lib/quiz-validation";

const CONTEXT_CHUNKS = [
  {
    id: 101,
    page: 4,
    content:
      "Hierarchical Navigable Small World (HNSW) builds a multi-layer proximity graph. At query time, search explores a candidate beam of width efSearch: higher efSearch improves recall at the cost of higher query latency.",
  },
  {
    id: 102,
    page: 5,
    content:
      "Reciprocal Rank Fusion (RRF) combines ordinal ranks using RRF(d) = sum of 1 / (k + rank_i(d)) with smoothing constant k = 60.",
  },
];

function run() {
  // 1. Valid MCQ passes
  const validMcq = validateQuestionStructure(
    {
      type: "mcq",
      prompt: "What is the tradeoff of increasing efSearch in HNSW?",
      options: [
        "Higher recall at the cost of higher query latency",
        "Lower memory usage with exact brute-force search",
        "Eliminates Layer 0 connections completely",
        "Requires k-means Voronoi cell training",
      ],
      answerKey: "Higher recall at the cost of higher query latency",
      sourceChunkIds: [101],
      supportingQuote: "higher efSearch improves recall at the cost of higher query latency",
    },
    CONTEXT_CHUNKS
  );
  assert.equal(validMcq.valid, true);
  assert.deepEqual(validMcq.filteredChunkIds, [101]);

  // 2. Valid short-answer passes
  const validShort = validateQuestionStructure(
    {
      type: "short",
      prompt: "What smoothing constant k is standard in Reciprocal Rank Fusion?",
      options: null,
      answerKey: "The standard smoothing constant is k = 60.",
      sourceChunkIds: [102],
      supportingQuote: "smoothing constant k = 60",
    },
    CONTEXT_CHUNKS
  );
  assert.equal(validShort.valid, true);

  // 3. Rejects nonexistent chunk ID
  const badChunk = validateQuestionStructure(
    {
      type: "short",
      prompt: "What is the smoothing constant?",
      options: null,
      answerKey: "k = 60",
      sourceChunkIds: [999],
      supportingQuote: "smoothing constant k = 60",
    },
    CONTEXT_CHUNKS
  );
  assert.equal(badChunk.valid, false);

  // 4. Rejects MCQ whose answerKey is not in options
  const badAnswerKey = validateQuestionStructure(
    {
      type: "mcq",
      prompt: "What does HNSW build?",
      options: ["A B+Tree", "A hash table", "A binary heap", "A trie"],
      answerKey: "A multi-layer proximity graph",
      sourceChunkIds: [101],
      supportingQuote: "builds a multi-layer proximity graph",
    },
    CONTEXT_CHUNKS
  );
  assert.equal(badAnswerKey.valid, false);

  // 5. Rejects ungrounded / hallucinated supporting quote
  const hallucinated = validateQuestionStructure(
    {
      type: "short",
      prompt: "How many GPUs does HNSW require?",
      options: null,
      answerKey: "Eight NVIDIA H100 GPUs.",
      sourceChunkIds: [101],
      supportingQuote: "HNSW requires eight NVIDIA H100 GPUs to train clusters",
    },
    CONTEXT_CHUNKS
  );
  assert.equal(hallucinated.valid, false);

  console.log(
    "Phase 4 unit checks passed: verified valid MCQ/short acceptance and rejection of invalid chunks, mismatched options, and ungrounded quotes."
  );
}

run();
