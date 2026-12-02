import assert from "node:assert/strict";
import {
  buildOrTsQuery,
  reciprocalRankFusion,
  type RankedChunkCandidate,
} from "../lib/retrieval-utils";

function makeCandidate(
  id: number,
  page: number,
  rawScore: number
): RankedChunkCandidate {
  return {
    id,
    documentId: 1,
    content: `Chunk ${id} content on page ${page}`,
    page,
    topic: "Hybrid Retrieval",
    tokenCount: 120,
    rawScore,
  };
}

function run() {
  // 1. Verify OR tsquery sanitization
  const q1 = buildOrTsQuery("How does efSearch affect HNSW recall & latency?");
  assert.equal(q1, "how | does | efsearch | affect | hnsw | recall | latency");
  assert.equal(buildOrTsQuery("? ! ."), "");

  // 2. Verify RRF fusion math (k = 60, top-5)
  const vectorTop = [
    makeCandidate(10, 4, 0.91), // vec rank 1 -> 1/61
    makeCandidate(11, 5, 0.85), // vec rank 2 -> 1/62
    makeCandidate(12, 1, 0.81), // vec rank 3 -> 1/63
    makeCandidate(13, 2, 0.77), // vec rank 4
    makeCandidate(14, 3, 0.74), // vec rank 5
    makeCandidate(15, 6, 0.7), // vec rank 6
  ];

  const textTop = [
    makeCandidate(12, 1, 0.42), // fts rank 1 -> 1/61 (+ vec 1/63 => top!)
    makeCandidate(20, 5, 0.39), // fts rank 2 -> 1/62
    makeCandidate(11, 5, 0.31), // fts rank 3 -> 1/63 (+ vec 1/62)
  ];

  const fused = reciprocalRankFusion(vectorTop, textTop, 60, 5);
  assert.equal(fused.length, 5, "Should return top-5 fused chunks");

  // Chunk 11 has vec#2 (1/62) + fts#3 (1/63) = 0.032002...
  // Chunk 12 has vec#3 (1/63) + fts#1 (1/61) = 0.032266... -> highest!
  assert.equal(fused[0].id, 12, "Chunk 12 (vec #3 + fts #1) must rank #1");
  assert.equal(fused[1].id, 11, "Chunk 11 (vec #2 + fts #3) must rank #2");

  const expectedTopScore = 1 / 63 + 1 / 61;
  assert.ok(
    Math.abs(fused[0].score - expectedTopScore) < 1e-12,
    "RRF score formula mismatch"
  );
  assert.equal(fused[0].page, 1);
  assert.equal(fused[0].vectorRank, 3);
  assert.equal(fused[0].textRank, 1);

  console.log(
    `Phase 3 unit checks passed: RRF top-1=${fused[0].id} (score=${fused[0].score.toFixed(5)}), returned ${fused.length} chunks.`
  );
}

run();
