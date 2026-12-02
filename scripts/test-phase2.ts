import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chunkPages, estimateTokenCount } from "../lib/chunking";
import {
  MAX_PDF_BYTES,
  PdfValidationError,
  extractPdfPages,
  validatePdfBytes,
} from "../lib/pdf";

async function run() {
  // 1. Verify PDF validation guards
  assert.throws(
    () => validatePdfBytes(new Uint8Array(0)),
    PdfValidationError,
    "Empty buffer should fail validation"
  );
  assert.throws(
    () => validatePdfBytes(new Uint8Array(MAX_PDF_BYTES + 1)),
    PdfValidationError,
    "Over-10MB buffer should fail validation"
  );
  assert.throws(
    () => validatePdfBytes(Buffer.from("not a pdf")),
    PdfValidationError,
    "Non-PDF bytes should fail validation"
  );

  // 2. Verify sample PDF extraction via unpdf
  const samplePath = path.join(
    process.cwd(),
    "public",
    "sample",
    "study-guide.pdf"
  );
  const sampleBytes = new Uint8Array(await readFile(samplePath));
  const extracted = await extractPdfPages(sampleBytes);

  assert.equal(extracted.totalPages, 6, "Sample PDF should have 6 pages");
  assert.equal(extracted.pages.length, 6, "All 6 pages should have text");
  assert.deepEqual(
    extracted.pages.map((p) => p.page),
    [1, 2, 3, 4, 5, 6],
    "Page numbers must be 1..6"
  );
  assert.ok(
    extracted.pages[0].text.includes("B+Tree"),
    "Page 1 should contain B+Tree content"
  );

  // 3. Verify page-scoped chunking and ~600 token / ~15% overlap behavior
  const longSentence =
    "Write-ahead logging guarantees durability before dirty pages flush to disk. ";
  const longPageText = Array.from({ length: 45 }, () => longSentence).join("");

  const multiPageChunks = chunkPages([
    { page: 1, text: longPageText },
    { page: 2, text: "Short second page paragraph about HNSW graphs." },
  ]);

  const page1Chunks = multiPageChunks.filter((c) => c.page === 1);
  const page2Chunks = multiPageChunks.filter((c) => c.page === 2);

  assert.ok(
    page1Chunks.length >= 2,
    `Expected >= 2 chunks for long page 1, got ${page1Chunks.length}`
  );
  assert.equal(page2Chunks.length, 1, "Page 2 should remain isolated on page 2");
  assert.ok(
    !page2Chunks[0].content.includes("Write-ahead logging"),
    "Chunks must never cross page boundaries"
  );

  for (const chunk of page1Chunks) {
    assert.ok(
      chunk.tokenCount <= 600,
      `Chunk exceeded 600 tokens: ${chunk.tokenCount}`
    );
    assert.equal(chunk.tokenCount, estimateTokenCount(chunk.content));
  }

  // Verify overlap between chunk 0 and chunk 1 on page 1
  const tailWords = page1Chunks[0].content.split(/\s+/).slice(-10).join(" ");
  assert.ok(
    page1Chunks[1].content.includes(tailWords),
    "Adjacent chunks on the same page should share trailing overlap"
  );

  // 4. Verify sample PDF chunks cleanly
  const sampleChunks = chunkPages(extracted.pages);
  assert.equal(
    sampleChunks.length,
    6,
    "Each compact sample page (~250-350 tokens) should produce 1 page-scoped chunk"
  );

  console.log(
    `Phase 2 unit checks passed: ${extracted.totalPages} pages extracted, ${page1Chunks.length} multi-chunk splits verified, ${sampleChunks.length} sample chunks created.`
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
