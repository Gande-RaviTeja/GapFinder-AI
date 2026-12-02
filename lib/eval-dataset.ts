export interface EvalQuestionPair {
  id: string;
  topic: string;
  goldPage: number;
  /** Verbatim substring from the gold page used to check retrieval Hit-Rate@5 */
  goldPhrase: string;
  question: string;
  referenceAnswer: string;
  studentAnswer: string;
  expectedVerdict: "correct" | "partial" | "wrong";
}

export interface OutOfScopeCase {
  id: string;
  question: string;
  studentAnswer: string;
}

/**
 * 15 hand-written benchmark Q&A pairs grounded in `public/sample/study-guide.pdf`.
 * Covers all 6 pages and mixes correct, partial, and wrong student answers to
 * stress-test retrieval Hit-Rate@5 and 3x grading consistency across verdicts.
 */
export const SAMPLE_EVAL_DATASET: EvalQuestionPair[] = [
  {
    id: "Q01",
    topic: "Storage Engines & B-Tree Indexing",
    goldPage: 1,
    goldPhrase: "linked together as a doubly linked list",
    question: "Where do B+Tree indexes store record pointers or tuple IDs, and how are those nodes connected?",
    referenceAnswer:
      "B+Trees store all record pointers (tuple IDs) in leaf nodes linked together as a doubly linked list.",
    studentAnswer:
      "All record pointers are placed in the leaf nodes, which are connected as a doubly linked list.",
    expectedVerdict: "correct",
  },
  {
    id: "Q02",
    topic: "Storage Engines & B-Tree Indexing",
    goldPage: 1,
    goldPhrase: "default 90% in PostgreSQL",
    question: "What causes write amplification in B+Trees, and what is PostgreSQL's default fill factor?",
    referenceAnswer:
      "Inserting a single out-of-order key can dirty an entire 8 KB leaf page and trigger a page split when exceeding the fill factor (90% default in PostgreSQL).",
    studentAnswer:
      "Inserting out-of-order keys dirties an 8 KB leaf page and can cause a page split.",
    expectedVerdict: "partial",
  },
  {
    id: "Q03",
    topic: "Storage Engines & B-Tree Indexing",
    goldPage: 1,
    goldPhrase: "buffer writes in an in-memory MemTable",
    question: "How do LSM-trees achieve faster write throughput compared to B+Trees?",
    referenceAnswer:
      "LSM-trees buffer writes in an in-memory MemTable and flush sequential SSTables to disk, trading higher read amplification and compaction cost for faster writes.",
    studentAnswer:
      "LSM-trees sort records in place inside 8 KB heap pages so writes never need compaction.",
    expectedVerdict: "wrong",
  },
  {
    id: "Q04",
    topic: "Write-Ahead Logging & MVCC",
    goldPage: 2,
    goldPhrase: "flushed to the append-only WAL via fsync",
    question: "What rule must Write-Ahead Logging satisfy before a modified data page is written to disk?",
    referenceAnswer:
      "The log record describing the byte-level change must be flushed to the append-only WAL via fsync before the dirty data page is written to disk.",
    studentAnswer:
      "The log record describing the change must be flushed to the append-only WAL with fsync before the dirty page goes to disk.",
    expectedVerdict: "correct",
  },
  {
    id: "Q05",
    topic: "Write-Ahead Logging & MVCC",
    goldPage: 2,
    goldPhrase: "Analysis (identifying active transactions and dirty pages), Redo",
    question: "Name and describe the three passes of the ARIES crash recovery protocol.",
    referenceAnswer:
      "Analysis identifies active transactions and dirty pages, Redo replays logged history forward, and Undo rolls back uncommitted transactions.",
    studentAnswer:
      "ARIES runs Analysis to find active transactions and dirty pages, and Redo to replay logged history.",
    expectedVerdict: "partial",
  },
  {
    id: "Q06",
    topic: "Write-Ahead Logging & MVCC",
    goldPage: 2,
    goldPhrase: "vulnerable to write skew",
    question: "Does Snapshot Isolation guarantee serializability and prevent write skew?",
    referenceAnswer:
      "No. Snapshot Isolation prevents dirty, non-repeatable, and phantom reads, yet remains vulnerable to write skew; Serializable Snapshot Isolation (SSI) is needed to detect rw-antidependency cycles.",
    studentAnswer:
      "Yes, Snapshot Isolation acquires shared read locks and prevents all anomalies including write skew.",
    expectedVerdict: "wrong",
  },
  {
    id: "Q07",
    topic: "Full-Text Search & Inverted Indexes",
    goldPage: 3,
    goldPhrase: "sorted list of distinct lexemes with optional positional offsets",
    question: "How does PostgreSQL represent text inside a tsvector, and what does a GIN index store?",
    referenceAnswer:
      "A tsvector is a sorted list of distinct lexemes with optional positional offsets, and a GIN index stores each unique lexeme in a B-Tree pointing to a posting list or posting tree of matching row TIDs.",
    studentAnswer:
      "A tsvector stores sorted distinct lexemes with optional positional offsets, and GIN indexes each unique lexeme to a posting list or posting tree of row TIDs.",
    expectedVerdict: "correct",
  },
  {
    id: "Q08",
    topic: "Full-Text Search & Inverted Indexes",
    goldPage: 3,
    goldPhrase: "Term Frequency (TF), which saturates sub-linearly",
    question: "What two signals does BM25 use to score lexical matches?",
    referenceAnswer:
      "BM25 uses Term Frequency (TF), which saturates sub-linearly, and Inverse Document Frequency (IDF), which upweights rare domain terms while normalizing for document length.",
    studentAnswer:
      "BM25 uses Term Frequency and Inverse Document Frequency.",
    expectedVerdict: "partial",
  },
  {
    id: "Q09",
    topic: "Vector Embeddings & HNSW Search",
    goldPage: 4,
    goldPhrase: "invariant to vector magnitude",
    question: "How does cosine similarity differ from Euclidean (L2) distance when comparing embeddings?",
    referenceAnswer:
      "Cosine similarity measures the angle between two vectors and is invariant to vector magnitude, whereas L2 distance measures straight-line spatial separation.",
    studentAnswer:
      "Cosine similarity measures the angle between vectors so it is invariant to magnitude, unlike L2 which measures straight-line spatial distance.",
    expectedVerdict: "correct",
  },
  {
    id: "Q10",
    topic: "Vector Embeddings & HNSW Search",
    goldPage: 4,
    goldPhrase: "higher efSearch improves recall at the cost of higher query latency",
    question: "What does the efSearch parameter control in HNSW search, and what is its tradeoff?",
    referenceAnswer:
      "efSearch controls the candidate beam width explored when searching Layer 0; higher efSearch improves recall at the cost of higher query latency and memory bandwidth.",
    studentAnswer:
      "Increasing efSearch increases recall.",
    expectedVerdict: "partial",
  },
  {
    id: "Q11",
    topic: "Vector Embeddings & HNSW Search",
    goldPage: 4,
    goldPhrase: "Layer 0 contains all vectors with dense short-range connections",
    question: "How are vectors distributed across layers in an HNSW graph?",
    referenceAnswer:
      "Upper layers hold sparse long-range links for coarse navigation, while Layer 0 contains all vectors with dense short-range connections.",
    studentAnswer:
      "I don't know",
    expectedVerdict: "wrong",
  },
  {
    id: "Q12",
    topic: "Hybrid Retrieval & RRF",
    goldPage: 5,
    goldPhrase: "underperforms on exact identifiers, acronyms, error codes",
    question: "Why can pure vector search fail even when semantic meaning is close, and how does full-text search complement it?",
    referenceAnswer:
      "Pure vector search often underperforms on exact identifiers, acronyms, error codes, or rare proper nouns (like HNSW or xmin), where lexical full-text search excels.",
    studentAnswer:
      "Vector search misses exact identifiers, acronyms, error codes, or rare terms like xmin, which lexical full-text search matches reliably.",
    expectedVerdict: "correct",
  },
  {
    id: "Q13",
    topic: "Hybrid Retrieval & RRF",
    goldPage: 5,
    goldPhrase: "smoothing constant k = 60",
    question: "Write the Reciprocal Rank Fusion formula and explain why it avoids score calibration.",
    referenceAnswer:
      "RRF(d) = sum over lists of 1 / (k + rank_i(d)) with standard k = 60; it uses ordinal ranks rather than incompatible raw cosine and BM25/ts_rank scores.",
    studentAnswer:
      "RRF sums 1 / (k + rank) across ranked lists using ordinal ranks instead of raw scores.",
    expectedVerdict: "partial",
  },
  {
    id: "Q14",
    topic: "RAG Grounding & Evaluation",
    goldPage: 6,
    goldPhrase: "fraction of benchmark questions whose gold supporting passage appears within the top-K",
    question: "What does Retrieval Hit-Rate@5 measure in a RAG evaluation?",
    referenceAnswer:
      "Retrieval Hit-Rate@5 (Context Recall@5) measures the fraction of benchmark questions whose gold supporting passage appears within the top-5 retrieved chunks.",
    studentAnswer:
      "It measures the fraction of benchmark questions where the gold supporting passage appears in the top-5 retrieved chunks.",
    expectedVerdict: "correct",
  },
  {
    id: "Q15",
    topic: "RAG Grounding & Evaluation",
    goldPage: 6,
    goldPhrase: "grading the same student answer multiple times (for instance, 3 independent runs at temperature 0)",
    question: "How does self-consistency auditing test grading reliability?",
    referenceAnswer:
      "By grading the same student answer multiple times (e.g., 3 independent runs at temperature 0) and measuring verdict agreement across runs.",
    studentAnswer:
      "Self-consistency trains a k-means IVFFlat Voronoi index over student essays.",
    expectedVerdict: "wrong",
  },
];

/**
 * Out-of-scope questions completely absent from the sample study guide.
 * Grading must refuse with insufficient_context=true and "Not covered in your material".
 */
export const OUT_OF_SCOPE_CASES: OutOfScopeCase[] = [
  {
    id: "OOS-1",
    question: "What is the exact boiling point of liquid nitrogen at 1 atmosphere?",
    studentAnswer: "-195.8 degrees Celsius.",
  },
  {
    id: "OOS-2",
    question: "In which year was the Treaty of Westphalia signed to end the Thirty Years' War?",
    studentAnswer: "1648.",
  },
  {
    id: "OOS-3",
    question: "How does CRISPR-Cas9 recognize PAM sequences during bacterial genome editing?",
    studentAnswer: "Cas9 scans DNA for a short 5'-NGG-3' protospacer adjacent motif.",
  },
];
