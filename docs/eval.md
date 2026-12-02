# GapFinder AI — RAG Evaluation Report

- **Timestamp:** 2026-12-02T10:51:10.653Z
- **Mode:** Live Hybrid Retrieval (pgvector HNSW + Postgres GIN RRF) + `generateObject` (3× runs @ temp 0)
- **Models:** Chat `openai/gpt-oss-120b` · Embeddings `gemini-embedding-001`
- **Dataset:** 15 hand-written Q&A pairs on `public/sample/study-guide.pdf` + 3 out-of-scope refusal tests

## Summary Metrics

| Metric | Result |
| --- | --- |
| **Retrieval Hit-Rate@5** | **15/15 (100.0%)** |
| **3× Grading Consistency (Agreement)** | **100.0%** |
| **Verdict Match vs Expected** | **13/15 (86.7%)** |
| **Out-of-Scope Refusal Pass Rate** | **3/3** |

## Per-Question Results

| ID | Topic | Gold p. | Hit@5 | Top-5 Pages | Expected | 3x Verdicts | Agreement |
| --- | --- | :---: | :---: | --- | :---: | --- | :---: |
| Q01 | Storage Engines & B-Tree Indexing | p.1 | PASS | p.1, p.2, p.3, p.4, p.6 | correct | correct, correct, correct | 100% |
| Q02 | Storage Engines & B-Tree Indexing | p.1 | PASS | p.1, p.2, p.3, p.4, p.6 | partial | partial, partial, partial | 100% |
| Q03 | Storage Engines & B-Tree Indexing | p.1 | PASS | p.1, p.2, p.3, p.4, p.6 | wrong | wrong, wrong, wrong | 100% |
| Q04 | Write-Ahead Logging & MVCC | p.2 | PASS | p.2, p.1, p.3, p.6, p.4 | correct | correct, correct, correct | 100% |
| Q05 | Write-Ahead Logging & MVCC | p.2 | PASS | p.2, p.1, p.3, p.6, p.4 | partial | partial, partial, partial | 100% |
| Q06 | Write-Ahead Logging & MVCC | p.2 | PASS | p.2, p.1, p.6, p.3, p.4 | wrong | wrong, wrong, wrong | 100% |
| Q07 | Full-Text Search & Inverted Indexes | p.3 | PASS | p.3, p.4, p.1, p.5, p.2 | correct | correct, correct, correct | 100% |
| Q08 | Full-Text Search & Inverted Indexes | p.3 | PASS | p.3, p.5, p.4, p.2, p.6 | partial | correct, correct, correct | 100% |
| Q09 | Vector Embeddings & HNSW Search | p.4 | PASS | p.4, p.5, p.6, p.3, p.1 | correct | correct, correct, correct | 100% |
| Q10 | Vector Embeddings & HNSW Search | p.4 | PASS | p.4, p.5, p.3, p.2, p.6 | partial | partial, partial, partial | 100% |
| Q11 | Vector Embeddings & HNSW Search | p.4 | PASS | p.4, p.5, p.6, p.1, p.3 | wrong | wrong, wrong, wrong | 100% |
| Q12 | Hybrid Retrieval & RRF | p.5 | PASS | p.5, p.3, p.4, p.6, p.1 | correct | correct, correct, correct | 100% |
| Q13 | Hybrid Retrieval & RRF | p.5 | PASS | p.5, p.3, p.6, p.2, p.4 | partial | correct, correct, correct | 100% |
| Q14 | RAG Grounding & Evaluation | p.6 | PASS | p.6, p.5, p.4, p.3, p.1 | correct | correct, correct, correct | 100% |
| Q15 | RAG Grounding & Evaluation | p.6 | PASS | p.6, p.4, p.3, p.5, p.1 | wrong | wrong, wrong, wrong | 100% |

## Out-of-Scope Refusal Verification

| Case | Out-of-Scope Question | insufficient_context | Refusal Message |
| --- | --- | :---: | --- |
| OOS-1 | What is the exact boiling point of liquid nitrogen at 1 atmosphere? | true | Not covered in your material. |
| OOS-2 | In which year was the Treaty of Westphalia signed to end the Thirty Years' War? | true | Not covered in your material. |
| OOS-3 | How does CRISPR-Cas9 recognize PAM sequences during bacterial genome editing? | true | Not covered in your material. |
