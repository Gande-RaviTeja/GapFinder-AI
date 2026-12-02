# GapFinder AI

A source-grounded, RAG-powered study studio built with **Next.js 15**, **PostgreSQL + pgvector (Neon)**, **Drizzle ORM**, and the **Vercel AI SDK** that helps students pinpoint and close knowledge gaps directly from their own PDFs.

---

## Problem & Target User

**User:** A student studying from their own lecture notes, slide decks, or textbook PDFs.

**Problem:** Generic AI chatbots and flashcard apps often hallucinate facts outside the syllabus, fail to identify *which specific concepts* a student missed or misunderstood, and provide explanations without pointing back to where the concept lives in the student's actual course material.

**GapFinder AI's Closed-Loop Workflow:**
1. **Upload Material (`/`)** — Upload text-based PDFs (up to 10 MB / 150 pages) or load the bundled sample study guide.
2. **Source-Grounded Quiz (`/quiz`)** — Generate MCQs and short-answer questions strictly from retrieved topic chunks (rejecting unsupported drafts).
3. **Cited Grading (`/api/quiz/grade`)** — Grade answers at `temperature: 0` against retrieved source passages, returning missing concepts, misconceptions, clickable page citations, or `"Not covered in your material."` when evidence is absent.
4. **Knowledge Gap Map (`/gaps`)** — Visualize topic mastery ranked weakest-first using recency-weighted quiz attempts.
5. **Remediation Tutor (`/tutor`) & Re-Quiz** — Stream targeted explanations with inline `[p.X]` citations, quick study actions, and mastery-weighted re-quizzes.

---

## Architecture Diagram

```mermaid
flowchart TD
    User["Student Browser (Library / Quiz / Gap Map / Tutor)"]

    subgraph Ingestion["1. Ingestion Pipeline (/api/ingest)"]
        PDF["unpdf (per-page text extraction)"]
        Chunk["Recursive Page-Scoped Chunker (~600 tokens, 15% overlap)"]
        Embed["OpenAI text-embedding-3-small (embedMany)"]
        Topic["Topic Tagging + Merge (generateObject)"]
        PDF --> Chunk --> Embed --> Topic
    end

    subgraph Storage["2. Neon Postgres + pgvector"]
        Docs[(documents)]
        Chunks["chunks: vector(1536) HNSW + tsvector GIN"]
        Questions[(questions)]
        Attempts[(attempts)]
    end

    subgraph Retrieval["3. Hybrid Retrieval (/lib/retrieval.ts)"]
        Vec["Vector Search Top-20 (cosine <=>)"]
        FTS["Full-Text Search Top-20 (GIN ts_rank_cd)"]
        RRF["Reciprocal Rank Fusion (k = 60) -> Top-5"]
        Vec --> RRF
        FTS --> RRF
    end

    subgraph Learning["4. Grounded Learning Loop"]
        QuizGen["Quiz Gen + Grounding Audit (/api/quiz/generate)"]
        Grader["Temp-0 RAG Grader (/api/quiz/grade)"]
        GapMap["Recency-Decay Gap Map (/api/gaps)"]
        Tutor["Streaming Tutor (/api/tutor)"]
    end

    User --> Ingestion --> Chunks
    User --> QuizGen
    RRF --> QuizGen --> Questions
    User --> Grader
    RRF --> Grader --> Attempts
    Attempts --> GapMap --> User
    GapMap --> Tutor
    RRF --> Tutor --> User
```

---

## RAG Pipeline & Design Rationale

| Stage | Implementation | Why This Choice |
| --- | --- | --- |
| **PDF Parsing** | `unpdf` (`mergePages: false`) in [lib/pdf.ts](lib/pdf.ts) | Extracts text page-by-page while enforcing the 10 MB / 150-page limits and cleanly rejecting scanned image-only PDFs without pulling heavy native binaries onto Vercel. |
| **Chunking** | Recursive paragraph → line → sentence → word splitter in [lib/chunking.ts](lib/chunking.ts) (`~600` tokens, `~15%` overlap) | Keeps semantic paragraphs intact and **never crosses page boundaries**, guaranteeing that every retrieved chunk maps deterministically to an exact PDF page number for `[p.X]` citations. |
| **Embeddings** | OpenAI `text-embedding-3-small` (`1536` dims) via `embedMany` in [lib/embeddings.ts](lib/embeddings.ts) | Fast, low-cost 1536-dim dense vectors matching pgvector's HNSW cosine index (`chunks_embedding_hnsw_idx`), configurable via `OPENAI_EMBEDDING_MODEL`. |
| **Hybrid Retrieval** | Parallel pgvector top-20 + PostgreSQL GIN `tsvector` top-20 merged via Reciprocal Rank Fusion ($k = 60$) in [lib/retrieval.ts](lib/retrieval.ts) | Pure dense vectors miss exact identifiers/acronyms (e.g., `HNSW`, `xmin`), while strict `plainto_tsquery` AND-matching drops conversational student answers. Using an OR-joined `tsquery` + RRF combines both signals without fragile score-scale calibration. |
| **Quiz Grounding** | `generateObject` + structural + `temperature: 0` verification in [lib/quiz.ts](lib/quiz.ts) | Draft questions with invalid `sourceChunkIds`, non-matching MCQ keys, or unsupported claims are rejected before saving to Postgres. |
| **Grading Prompt** | `generateObject` (`temperature: 0`) with Zod schema in [lib/grading.ts](lib/grading.ts) & [lib/prompts.ts](lib/prompts.ts) | Enforces structured `{ verdict, score, missing_concepts, misconception, explanation, citations, insufficient_context }`. Post-processing removes hallucinated chunk IDs, enforces DB page numbers, caps quotes at `<= 20` words, and forces `"Not covered in your material."` when context is insufficient. |
| **Gap Mastery** | Exponential recency decay ($0.75^i \cdot 0.5^{\Delta\text{days}/14}$) in [lib/gaps-utils.ts](lib/gaps-utils.ts) | Rewards immediate improvement within a study session after remediation while discounting stale weeks-old attempts. |

---

## Evaluation Results

The benchmark harness in [scripts/eval.ts](scripts/eval.ts) evaluates **15 hand-written Q&A pairs** spanning all 6 pages of [public/sample/study-guide.pdf](public/sample/study-guide.pdf) plus **3 out-of-scope refusal tests** (`OOS-1`–`OOS-3`). Full per-question results are saved in [docs/eval.md](docs/eval.md).

- **Live End-to-End Run (`npm run eval`, Neon pgvector + `gemini-embedding-001` + Groq `openai/gpt-oss-120b`):**
  - **Retrieval Hit-Rate@5:** `15/15 (100.0%)` (gold page ranked `#1` across `Q01`–`Q15`).
  - **3× Grading Consistency (Agreement @ temp 0):** `100.0%` across all 15 items (`45/45` deterministic verdicts).
  - **Verdict Match vs Expected:** `13/15 (86.7%)`.
  - **Out-of-Scope Refusal Pass Rate (`OOS-1`–`OOS-3`):** `3/3` (`insufficient_context: true`, `"Not covered in your material."`).

---

## Trade-offs & Limitations

- **No OCR:** `unpdf` reads embedded PDF text layers only; scanned image-only PDFs are rejected upfront rather than running slow/expensive vision OCR.
- **LLM-as-Judge Variance:** Even at `temperature: 0`, open-ended short-answer grading can exhibit minor boundary variance between `partial` and `correct`. Mitigation: strict Zod rubric, `temperature: 0`, citation verification, and 3× consistency auditing in `scripts/eval.ts`.
- **No Cross-Encoder Reranker:** Hybrid RRF over top-20 vector + top-20 full-text keeps retrieval fast and single-hop within Postgres, trading off the extra precision a dedicated neural reranker (e.g., Cohere Rerank) would add on massive 150-page textbooks.
- **Single-User Scope:** Built as a focused personal study studio with in-memory rate limiting (`lib/rate-limit.ts`) and no user authentication or multi-tenant row-level isolation yet.

---

## Next Steps

- Add optional OCR fallback (e.g., vision model or Tesseract worker) for scanned slide decks.
- Add an optional cross-encoder reranking step between RRF top-20 candidates and final top-5 context.
- Add user authentication, multi-document cross-topic quizzes, and spaced-repetition scheduling.
- Swap the in-memory rate limiter for Upstash Redis in multi-region production.

---

## Local Setup

### Prerequisites
- Node.js `>= 22`
- A [Neon](https://neon.tech) PostgreSQL database (with `pgvector` supported)
- An OpenAI API key

### Steps

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   Fill in `.env.local` (zero-cost default or OpenAI fallback):
   - `DATABASE_URL` — Neon Postgres connection string (`?sslmode=require`)
   - `AUTH_SECRET` — random 32+ byte hex secret for signing HTTP-only session cookies
   - `GROQ_API_KEY` + `GROQ_CHAT_MODEL` (defaults to `openai/gpt-oss-20b`)
   - `GEMINI_API_KEY` + `GEMINI_EMBEDDING_MODEL` (defaults to `gemini-embedding-001`, 1536 dims)
   - *(Optional fallback)* `OPENAI_API_KEY` (`gpt-4o-mini` + `text-embedding-3-small`)

3. **Run database migrations (enables `pgvector`, HNSW cosine index, and GIN `tsvector` index):**
   ```bash
   node --env-file=.env.local ./node_modules/drizzle-kit/bin.cjs migrate
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and click **Try sample document** (or upload your own PDF).

5. **Run quality checks & evaluation:**
   ```bash
   npm run typecheck
   npm run lint
   npm run eval
   ```

---

## Vercel Deployment Instructions

1. **Create a Neon Database:**
   - Provision a Neon Postgres project and copy its pooled connection string (`DATABASE_URL`).
   - Run `DATABASE_URL="..." npm run db:migrate` from your local terminal (or CI step) so `CREATE EXTENSION IF NOT EXISTS vector;` and all tables/indexes are applied.

2. **Deploy to Vercel:**
   - Push this repository to GitHub/GitLab/Bitbucket and import it in [Vercel](https://vercel.com/new).
   - Keep the default Next.js build settings (`npm run build`).
   - Add the following **Environment Variables** in Vercel Project Settings (Production & Preview):
     - `DATABASE_URL`
     - `AUTH_SECRET` (random hex secret for session cookies)
     - `GROQ_API_KEY` & `GROQ_CHAT_MODEL` (`openai/gpt-oss-20b`)
     - `GEMINI_API_KEY` & `GEMINI_EMBEDDING_MODEL` (`gemini-embedding-001`)

3. **Verify Production Deployment:**
   - Visit `/api/health` on your deployed URL — verify it returns HTTP `200` with `"ok": true` and `"pgvectorEnabled": true`.
   - Note: `/api/ingest`, `/api/quiz/generate`, and `/api/tutor` set `maxDuration = 60` (`30` for `/api/quiz/grade`); ensure your Vercel plan supports 60s serverless execution for large 150-page PDFs (or keep PDFs compact on Hobby plans).
