import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

interface SamplePage {
  heading: string;
  paragraphs: string[];
}

const SAMPLE_TITLE = "Database Internals & Retrieval Systems — Study Guide";

const SAMPLE_PAGES: SamplePage[] = [
  {
    heading: "1. Storage Engines & B-Tree Indexing",
    paragraphs: [
      "Relational databases persist records inside fixed-size disk pages (typically 8 KB in PostgreSQL). A heap file stores tuples in insertion order without global sorting, which makes full-table scans linear O(N) in the number of pages. To accelerate selective point lookups and range queries, engines maintain B+Tree indexes.",
      "A B+Tree stores routing keys in internal nodes and places all record pointers (or tuple IDs) in leaf nodes linked together as a doubly linked list. Because each 8 KB internal page can hold hundreds of keys (high fanout B), a 4-level B+Tree can index billions of rows with only 3 to 4 disk page reads (O(log_B N)).",
      "Maintaining B+Trees incurs write amplification: inserting a single out-of-order key can dirty an entire 8 KB leaf page and trigger a page split when a node exceeds its fill factor (default 90% in PostgreSQL). By contrast, Log-Structured Merge-trees (LSM-trees) buffer writes in an in-memory MemTable and flush sequential SSTables to disk, trading higher read amplification and background compaction cost for faster write throughput.",
    ],
  },
  {
    heading: "2. Write-Ahead Logging & MVCC Isolation",
    paragraphs: [
      "Durability and atomicity rely on Write-Ahead Logging (WAL). Before any modified data page (dirty page) is written to disk, its corresponding log record describing the byte-level change must be flushed to the append-only WAL via fsync. During crash recovery, the ARIES protocol performs three passes: Analysis (identifying active transactions and dirty pages), Redo (replaying logged history forward to restore state), and Undo (rolling back uncommitted transactions).",
      "To prevent readers from blocking writers, modern databases implement Multi-Version Concurrency Control (MVCC). Instead of overwriting tuples in place, PostgreSQL appends a new row version tagged with transaction IDs xmin (creator) and xmax (deleter/updater). Each transaction inspects a visibility snapshot so readers observe a consistent point-in-time state without acquiring shared read locks.",
      "Snapshot Isolation prevents dirty reads, non-repeatable reads, and phantom reads, yet it remains vulnerable to write skew: two concurrent transactions read an overlapping set of rows, make disjoint updates based on what they read, and commit without conflicting on the same row. Serializable Snapshot Isolation (SSI) detects dangerous read-write dependency cycles (rw-antidependencies) and aborts one transaction to preserve true serializability.",
    ],
  },
  {
    heading: "3. Full-Text Search & Inverted Indexes",
    paragraphs: [
      "Keyword search systems rely on an inverted index that maps normalized terms (lexemes) to posting lists of document or chunk IDs where each term appears. Before indexing, text passes through an analysis pipeline: tokenization splits raw characters into tokens, lowercasing normalizes case, stop-word filtering removes ultra-common words like 'the' or 'is', and stemming reduces inflected words (e.g., 'indexing' and 'indexed') to a common root.",
      "In PostgreSQL, text is represented as a tsvector (a sorted list of distinct lexemes with optional positional offsets) and queries as a tsquery. A Generalized Inverted Index (GIN) stores each unique lexeme once in a B-Tree over keys, pointing to a posting list or posting tree of matching row TIDs. GIN lookups are fast for multi-word queries, though single-row updates can be slower unless buffered in a pending list.",
      "Lexical ranking algorithms such as BM25 score matches using two core signals: Term Frequency (TF), which saturates sub-linearly so repeating a word 50 times does not yield 50x the score, and Inverse Document Frequency (IDF), which upweights rare domain terms over common corpus words while normalizing for document length.",
    ],
  },
  {
    heading: "4. Vector Embeddings & HNSW Search",
    paragraphs: [
      "Dense retrieval represents text passages as fixed-length floating-point vectors (for example, 1536 dimensions in OpenAI text-embedding-3-small) trained so semantically related passages lie close together in vector space. Cosine similarity measures the angle between two normalized vectors, making it invariant to vector magnitude, whereas Euclidean (L2) distance measures straight-line spatial separation.",
      "Exact nearest-neighbor search computes distances against every vector in the table (O(N * d)), which becomes prohibitively slow beyond tens of thousands of chunks. Approximate Nearest Neighbor (ANN) indexes trade a small amount of recall for sub-linear query latency. Two common pgvector index families are IVFFlat (k-means Voronoi cells requiring a training step) and HNSW.",
      "Hierarchical Navigable Small World (HNSW) builds a multi-layer proximity graph. Upper layers contain sparse long-range links for rapid coarse navigation across the dataset, while Layer 0 contains all vectors with dense short-range connections. At query time, search greedily descends from the top entry point to Layer 0 and explores a candidate beam of width efSearch: higher efSearch improves recall at the cost of higher query latency and memory bandwidth.",
    ],
  },
  {
    heading: "5. Hybrid Retrieval & Reciprocal Rank Fusion",
    paragraphs: [
      "Pure vector search excels at paraphrases and conceptual similarity ('cardiac arrest' matching 'heart failure'), but it often underperforms on exact identifiers, acronyms, error codes, or rare proper nouns such as 'HNSW', 'xmin', or 'RFC-9110'. Conversely, pure lexical full-text search nails exact keyword matches but fails completely when the student uses different wording than the textbook.",
      "Hybrid retrieval combines both signals by running a top-K vector similarity search and a top-K full-text search in parallel, then merging the two ranked lists. Because raw cosine similarity (ranging roughly 0 to 1) and BM25/ts_rank scores sit on incompatible scales, naive weighted score averaging is brittle without per-corpus calibration.",
      "Reciprocal Rank Fusion (RRF) avoids score calibration altogether by combining only ordinal ranks: RRF(d) = sum over lists of 1 / (k + rank_i(d)), with standard smoothing constant k = 60. A passage appearing at rank 1 in vector search (1/61) and rank 2 in full-text search (1/62) outscores a passage ranked high in only one list, producing robust top-5 evidence without tuning fragile score thresholds.",
    ],
  },
  {
    heading: "6. RAG Grounding & Evaluation Metrics",
    paragraphs: [
      "Retrieval-Augmented Generation (RAG) grounds LLM outputs in retrieved source passages rather than parametric memory. For educational assessment and grading, strict grounding prevents hallucinated feedback: prompts instruct the model to rely exclusively on provided chunk excerpts, cite exact chunk IDs and page numbers, and return an insufficient-context refusal ('Not covered in your material') whenever the retrieved evidence does not support an answer.",
      "Evaluating a RAG study pipeline separates retrieval quality from generation/grading quality. Retrieval Hit-Rate@K (also called Context Recall@K) measures the fraction of benchmark questions whose gold supporting passage appears within the top-K retrieved chunks (e.g., Hit-Rate@5). If Hit-Rate@5 is low, the LLM cannot grade accurately regardless of prompt quality.",
      "Grading reliability can be audited via self-consistency: grading the same student answer multiple times (for instance, 3 independent runs at temperature 0) and measuring verdict agreement across runs. Combining deterministic retrieval checks with multi-run grading agreement reveals whether errors stem from chunking/retrieval misses or LLM judgment variance.",
    ],
  },
];

function wrapText(
  text: string,
  maxWidth: number,
  font: Awaited<ReturnType<PDFDocument["embedFont"]>>,
  fontSize: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function main() {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(SAMPLE_TITLE);
  pdfDoc.setAuthor("GapFinder AI Sample Curriculum");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612; // US Letter
  const pageHeight = 792;
  const marginX = 56;
  const contentWidth = pageWidth - marginX * 2;

  SAMPLE_PAGES.forEach((section, index) => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - 56;

    // Header bar
    page.drawText(SAMPLE_TITLE, {
      x: marginX,
      y,
      size: 9,
      font: fontRegular,
      color: rgb(0.42, 0.45, 0.5),
    });
    page.drawText(`Page ${index + 1} of ${SAMPLE_PAGES.length}`, {
      x: pageWidth - marginX - 65,
      y,
      size: 9,
      font: fontRegular,
      color: rgb(0.42, 0.45, 0.5),
    });

    y -= 28;

    // Section heading
    page.drawText(section.heading, {
      x: marginX,
      y,
      size: 16,
      font: fontBold,
      color: rgb(0.11, 0.14, 0.22),
    });

    y -= 24;

    // Body paragraphs
    const bodySize = 11;
    const lineHeight = 16.5;

    for (const para of section.paragraphs) {
      const lines = wrapText(para, contentWidth, fontRegular, bodySize);
      for (const line of lines) {
        page.drawText(line, {
          x: marginX,
          y,
          size: bodySize,
          font: fontRegular,
          color: rgb(0.16, 0.18, 0.24),
        });
        y -= lineHeight;
      }
      y -= 10;
    }
  });

  const outDir = path.join(process.cwd(), "public", "sample");
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, "study-guide.pdf");
  const bytes = await pdfDoc.save();
  await writeFile(outPath, bytes);
  console.log(`Generated ${outPath} (${bytes.length} bytes, ${SAMPLE_PAGES.length} pages)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
