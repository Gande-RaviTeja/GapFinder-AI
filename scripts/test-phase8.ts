import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chunkPages } from "../lib/chunking";
import { OUT_OF_SCOPE_CASES, SAMPLE_EVAL_DATASET } from "../lib/eval-dataset";
import { checkHitAt5, computeGradingConsistency } from "../lib/eval-utils";
import { extractPdfPages } from "../lib/pdf";

async function run() {
  assert.equal(
    SAMPLE_EVAL_DATASET.length,
    15,
    "Eval dataset must contain 15 Q&A pairs"
  );
  assert.ok(
    OUT_OF_SCOPE_CASES.length >= 3,
    "Must include out-of-scope refusal test cases"
  );

  // Verify every goldPhrase actually appears on its goldPage in the sample PDF.
  const samplePath = path.join(
    process.cwd(),
    "public",
    "sample",
    "study-guide.pdf"
  );
  const bytes = new Uint8Array(await readFile(samplePath));
  const { pages } = await extractPdfPages(bytes);
  const chunks = chunkPages(pages, { targetTokens: 600, overlapRatio: 0.15 }).map(
    (c, idx) => ({ id: idx + 1, page: c.page, content: c.content })
  );

  for (const pair of SAMPLE_EVAL_DATASET) {
    const pageChunks = chunks.filter((c) => c.page === pair.goldPage);
    assert.ok(
      checkHitAt5(pageChunks, pair.goldPage, pair.goldPhrase),
      `Gold phrase for ${pair.id} not found on page ${pair.goldPage}: "${pair.goldPhrase}"`
    );
  }

  // Verify 3x consistency math
  const unanimous = computeGradingConsistency(["correct", "correct", "correct"]);
  assert.equal(unanimous.agreement, 1);
  assert.equal(unanimous.majorityVerdict, "correct");

  const split = computeGradingConsistency(["partial", "wrong", "partial"]);
  assert.equal(split.agreement, 0.67);
  assert.equal(split.majorityVerdict, "partial");

  console.log(
    "Phase 8 unit checks passed: all 15 gold passages verified against study-guide.pdf and consistency metrics verified."
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
