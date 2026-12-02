"use client";

import * as React from "react";
import { Bug, Loader2, Search } from "lucide-react";
import type { RetrievedChunk } from "@/lib/retrieval-utils";
import type { DocumentSummary } from "@/lib/schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

type RetrievalMode = "question_gen" | "grading" | "topic";

export function RetrievalDebugPanel() {
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<RetrievalMode>("question_gen");
  const [documentId, setDocumentId] = React.useState<string>("");
  const [documents, setDocuments] = React.useState<DocumentSummary[]>([]);

  const [topic, setTopic] = React.useState("HNSW");
  const [question, setQuestion] = React.useState(
    "How does efSearch affect HNSW recall and query latency?"
  );
  const [answer, setAnswer] = React.useState(
    "Higher efSearch increases recall at the cost of higher latency."
  );
  const [missingConceptsText, setMissingConceptsText] = React.useState(
    "beam width, layer 0"
  );

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [chunks, setChunks] = React.useState<RetrievedChunk[]>([]);
  const [durationMs, setDurationMs] = React.useState<number | null>(null);
  const [hasSearched, setHasSearched] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    fetch("/api/documents", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { documents?: DocumentSummary[] }) => {
        setDocuments(data.documents ?? []);
      })
      .catch(() => undefined);
  }, [open]);

  const handleRunQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setHasSearched(true);

    const parsedDocId = documentId ? Number(documentId) : undefined;

    const payload =
      mode === "question_gen"
        ? { mode, topic, documentId: parsedDocId }
        : mode === "grading"
          ? { mode, question, answer, documentId: parsedDocId }
          : {
              mode,
              topic,
              missingConcepts: missingConceptsText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              documentId: parsedDocId,
            };

    try {
      const res = await fetch("/api/retrieval/debug", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        chunks?: RetrievedChunk[];
        durationMs?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setChunks(data.chunks ?? []);
      setDurationMs(data.durationMs ?? null);
    } catch (err) {
      setChunks([]);
      setDurationMs(null);
      setError(
        err instanceof Error ? err.message : "Failed to run retrieval query."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          aria-label="Open retrieval debug panel"
        >
          <Bug className="size-3.5 text-primary" />
          <span className="hidden lg:inline">Retrieval Debug</span>
          <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
            Dev
          </Badge>
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="w-full sm:max-w-lg overflow-y-auto p-0"
      >
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle className="flex items-center gap-2 text-base">
            <Bug className="size-4 text-primary" />
            Hybrid Retrieval Inspector (Dev Only)
          </SheetTitle>
          <SheetDescription className="text-xs">
            Tests pgvector top-20 + GIN full-text top-20 merged via Reciprocal
            Rank Fusion (k=60) returning top-5 chunks.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-5 p-6">
          <form onSubmit={handleRunQuery} className="space-y-4">
            {/* Mode selector */}
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-muted p-1">
              {(
                [
                  { id: "question_gen", label: "Question Gen" },
                  { id: "grading", label: "Grading" },
                  { id: "topic", label: "Remediation" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={
                    mode === item.id
                      ? "rounded-md bg-card px-2 py-1.5 text-xs font-medium text-foreground shadow-xs cursor-pointer"
                      : "rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Optional Document Scope */}
            <div className="space-y-1.5">
              <label
                htmlFor="debug-doc-select"
                className="text-xs font-medium text-foreground"
              >
                Document scope (optional)
              </label>
              <select
                id="debug-doc-select"
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All indexed documents</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={String(doc.id)}>
                    #{doc.id} — {doc.title}
                  </option>
                ))}
              </select>
            </div>

            {mode === "question_gen" || mode === "topic" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="debug-topic"
                  className="text-xs font-medium text-foreground"
                >
                  Topic
                </label>
                <input
                  id="debug-topic"
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Vector Embeddings & HNSW"
                  className="h-9 w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                />
              </div>
            ) : null}

            {mode === "topic" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="debug-missing"
                  className="text-xs font-medium text-foreground"
                >
                  Missing concepts (comma-separated)
                </label>
                <input
                  id="debug-missing"
                  type="text"
                  value={missingConceptsText}
                  onChange={(e) => setMissingConceptsText(e.target.value)}
                  placeholder="e.g. efSearch, Layer 0"
                  className="h-9 w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            ) : null}

            {mode === "grading" ? (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="debug-question"
                    className="text-xs font-medium text-foreground"
                  >
                    Question
                  </label>
                  <textarea
                    id="debug-question"
                    rows={2}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card p-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="debug-answer"
                    className="text-xs font-medium text-foreground"
                  >
                    Student Answer
                  </label>
                  <textarea
                    id="debug-answer"
                    rows={2}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card p-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </>
            ) : null}

            <Button type="submit" size="sm" className="w-full" disabled={loading}>
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Search className="size-3.5" />
              )}
              Run Hybrid Retrieval
            </Button>
          </form>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          ) : null}

          {hasSearched && !loading && !error ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Returned <strong>{chunks.length}</strong> chunk
                  {chunks.length === 1 ? "" : "s"}
                </span>
                {durationMs !== null ? <span>{durationMs} ms</span> : null}
              </div>

              {chunks.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No matching chunks found for this query/filter.
                </p>
              ) : (
                <div className="space-y-3">
                  {chunks.map((chunk, index) => (
                    <div
                      key={chunk.id}
                      className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="accent">#{index + 1}</Badge>
                          <Badge variant="outline">Chunk {chunk.id}</Badge>
                          <Badge variant="secondary">p. {chunk.page}</Badge>
                        </div>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          RRF {chunk.score.toFixed(4)}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                        <span>Topic: {chunk.topic}</span>
                        <span>·</span>
                        <span>
                          Vec:{" "}
                          {chunk.vectorRank
                            ? `#${chunk.vectorRank} (${(chunk.vectorSimilarity ?? 0).toFixed(3)})`
                            : "—"}
                        </span>
                        <span>·</span>
                        <span>
                          FTS:{" "}
                          {chunk.textRank
                            ? `#${chunk.textRank} (${(chunk.textScore ?? 0).toFixed(3)})`
                            : "—"}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                        {chunk.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
