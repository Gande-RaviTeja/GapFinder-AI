"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Play,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type {
  DocumentSummary,
  IngestProgressEvent,
  IngestStage,
} from "@/lib/schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const MAX_CLIENT_PDF_BYTES = 10 * 1024 * 1024;

const PIPELINE_STEPS: Array<{ key: IngestStage; label: string }> = [
  { key: "parsing", label: "Parsing" },
  { key: "chunking", label: "Chunking" },
  { key: "embedding", label: "Embedding" },
  { key: "tagging", label: "Tagging topics" },
  { key: "ready", label: "Ready" },
];

function getStepIndex(stage: IngestStage): number {
  if (stage === "saving") return 3; // Still completing final DB persistence before Ready
  return PIPELINE_STEPS.findIndex((s) => s.key === stage);
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "Recently";
  }
}

export function LibraryWorkspace() {
  const [documents, setDocuments] = React.useState<DocumentSummary[]>([]);
  const [dbConfigured, setDbConfigured] = React.useState<boolean | null>(null);
  const [loadingDocs, setLoadingDocs] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [isDragging, setIsDragging] = React.useState(false);
  const [isIngesting, setIsIngesting] = React.useState(false);
  const [ingestEvent, setIngestEvent] =
    React.useState<IngestProgressEvent | null>(null);
  const [ingestError, setIngestError] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<number | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const fetchDocuments = React.useCallback(async () => {
    setLoadingDocs(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/documents", { cache: "no-store" });
      const data = (await res.json()) as {
        dbConfigured?: boolean;
        documents?: DocumentSummary[];
        error?: string;
      };
      setDbConfigured(data.dbConfigured ?? true);
      if (!res.ok) {
        throw new Error(data.error || "Unable to load documents.");
      }
      setDocuments(data.documents ?? []);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load documents."
      );
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchDocuments();
  }, [fetchDocuments]);

  const runIngestion = async (formData: FormData) => {
    setIsIngesting(true);
    setIngestError(null);
    setIngestEvent({
      stage: "parsing",
      message: "Starting document ingestion...",
      progress: 5,
    });

    try {
      const response = await fetch("/api/ingest", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          errBody?.error || `Ingestion failed (HTTP ${response.status}).`
        );
      }

      if (!response.body) {
        throw new Error("Server did not return a progress stream.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finishedWithReady = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const event = JSON.parse(trimmed) as IngestProgressEvent;
          setIngestEvent(event);

          if (event.stage === "error") {
            throw new Error(event.error || event.message || "Ingestion error.");
          }
          if (event.stage === "ready") {
            finishedWithReady = true;
          }
        }
      }

      if (finishedWithReady) {
        toast.success("Study material indexed and ready!");
        await fetchDocuments();
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to ingest PDF.";
      setIngestError(message);
      setIngestEvent((prev) =>
        prev
          ? { ...prev, stage: "error", message, error: message }
          : { stage: "error", message, error: message }
      );
      toast.error(message);
    } finally {
      setIsIngesting(false);
    }
  };

  const handleFileSelected = (file: File | undefined | null) => {
    if (!file || isIngesting) return;

    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      const msg = "Please select a PDF (.pdf) file.";
      setIngestError(msg);
      toast.error(msg);
      return;
    }

    if (file.size > MAX_CLIENT_PDF_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const msg = `File is ${sizeMb} MB, exceeding the 10 MB upload limit.`;
      setIngestError(msg);
      toast.error(msg);
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    void runIngestion(formData);
  };

  const handleTrySample = () => {
    if (isIngesting) return;
    const formData = new FormData();
    formData.append("sample", "true");
    void runIngestion(formData);
  };

  const handleDelete = async (doc: DocumentSummary) => {
    setDeletingId(doc.id);
    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to delete document.");
      }
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      toast.success(`Removed "${doc.title}"`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not delete document."
      );
    } finally {
      setDeletingId(null);
    }
  };

  const activeStepIdx = ingestEvent ? getStepIndex(ingestEvent.stage) : -1;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            Study Library
          </h2>
          <p className="text-sm text-muted-foreground">
            Upload your lecture notes, slides, or textbook PDFs (max 10 MB, 150
            pages).
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={handleTrySample}
          disabled={isIngesting}
          className="w-full sm:w-auto"
        >
          {isIngesting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Sparkles className="size-4 text-primary" />
          )}
          Try sample document
        </Button>
      </div>

      {/* Environment setup hint when DB is not configured yet */}
      {dbConfigured === false ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Database and AI keys not configured yet</p>
            <p className="mt-0.5 text-xs opacity-90">
              Copy <code className="font-mono">.env.example</code> to{" "}
              <code className="font-mono">.env.local</code> with your Neon{" "}
              <code className="font-mono">DATABASE_URL</code> and AI keys (
              <code className="font-mono">GROQ_API_KEY</code> +{" "}
              <code className="font-mono">GEMINI_API_KEY</code>, or{" "}
              <code className="font-mono">OPENAI_API_KEY</code>), then run{" "}
              <code className="font-mono">
                node --env-file=.env.local ./node_modules/drizzle-kit/bin.cjs migrate
              </code>{" "}
              to enable live PDF indexing.
            </p>
          </div>
        </div>
      ) : null}

      {/* Drag-and-drop Upload Card */}
      <Card>
        <CardContent className="p-6">
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload a PDF study document"
            onClick={() => !isIngesting && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !isIngesting) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isIngesting) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              handleFileSelected(file);
            }}
            className={cn(
              "flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isIngesting
                ? "cursor-not-allowed border-border/70 bg-muted/30 opacity-75"
                : isDragging
                  ? "cursor-pointer border-primary bg-accent/60"
                  : "cursor-pointer border-border hover:border-primary/60 hover:bg-muted/40"
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              disabled={isIngesting}
              onChange={(e) => {
                const file = e.target.files?.[0];
                handleFileSelected(file);
                e.target.value = "";
              }}
            />

            <div className="mb-3 flex size-11 items-center justify-center rounded-xl border border-border bg-accent text-primary shadow-xs">
              {isIngesting ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <FileUp className="size-5" />
              )}
            </div>

            <p className="text-sm font-medium text-foreground">
              {isIngesting
                ? "Indexing your study material..."
                : "Drop a PDF here, or click to browse"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Text-based PDFs up to 10 MB and 150 pages. Chunks stay page-scoped
              for exact citations.
            </p>
          </div>

          {/* Live streamed ingestion stepper */}
          {ingestEvent ? (
            <div
              aria-live="polite"
              className="mt-5 rounded-xl border border-border bg-muted/30 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {ingestEvent.stage === "error" ? (
                    <AlertCircle className="size-4 text-destructive" />
                  ) : ingestEvent.stage === "ready" ? (
                    <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Loader2 className="size-4 animate-spin text-primary" />
                  )}
                  <span className="truncate">
                    {ingestEvent.documentTitle || "Processing document"}
                  </span>
                </div>
                {typeof ingestEvent.progress === "number" ? (
                  <span className="text-xs font-medium text-muted-foreground">
                    {ingestEvent.progress}%
                  </span>
                ) : null}
              </div>

              {/* Progress bar */}
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className={cn(
                    "h-full transition-all duration-300",
                    ingestEvent.stage === "error"
                      ? "bg-destructive"
                      : ingestEvent.stage === "ready"
                        ? "bg-emerald-600 dark:bg-emerald-500"
                        : "bg-primary"
                  )}
                  style={{ width: `${ingestEvent.progress ?? 10}%` }}
                />
              </div>

              {/* 5 Pipeline Stages */}
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {PIPELINE_STEPS.map((step, idx) => {
                  const isDone =
                    ingestEvent.stage === "ready" ||
                    (activeStepIdx > idx && ingestEvent.stage !== "error");
                  const isCurrent =
                    ingestEvent.stage !== "ready" &&
                    ingestEvent.stage !== "error" &&
                    activeStepIdx === idx;

                  return (
                    <div
                      key={step.key}
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                        isDone
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : isCurrent
                            ? "border-primary/40 bg-accent text-accent-foreground font-medium"
                            : "border-border/70 bg-card/60 text-muted-foreground"
                      )}
                    >
                      {isDone ? (
                        <CheckCircle2 className="size-3.5 shrink-0" />
                      ) : isCurrent ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin" />
                      ) : (
                        <span className="size-2 shrink-0 rounded-full bg-border" />
                      )}
                      <span className="truncate">{step.label}</span>
                    </div>
                  );
                })}
              </div>

              <p
                className={cn(
                  "mt-3 text-xs",
                  ingestEvent.stage === "error"
                    ? "text-destructive font-medium"
                    : "text-muted-foreground"
                )}
              >
                {ingestError ?? ingestEvent.message}
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Indexed Documents Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">
            Your Materials ({documents.length})
          </h3>
          <a
            href="/sample/study-guide.pdf"
            target="_blank"
            rel="noreferrer"
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Preview sample PDF
          </a>
        </div>

        {loadingDocs ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2].map((n) => (
              <Card key={n}>
                <CardHeader>
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-4 w-1/3" />
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex gap-2">
                    <Skeleton className="h-5 w-20" />
                    <Skeleton className="h-5 w-24" />
                  </div>
                  <Skeleton className="h-9 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : loadError ? (
          <Card>
            <CardContent className="flex items-center justify-between gap-4 py-6">
              <div className="flex items-center gap-2.5 text-sm text-destructive">
                <AlertCircle className="size-4 shrink-0" />
                <span>{loadError}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void fetchDocuments()}
              >
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : documents.length === 0 ? (
          <Card className="border-dashed bg-card/60">
            <CardContent className="flex flex-col items-center justify-center py-12 px-6 text-center">
              <div className="mb-3 flex size-10 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
                <BookOpen className="size-5" />
              </div>
              <p className="text-sm font-medium text-foreground">
                No indexed documents yet
              </p>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
                Upload a PDF above or click <strong>Try sample document</strong>{" "}
                to parse pages, create 600-token chunks, tag topics, and generate
                vector embeddings.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {documents.map((doc) => {
              const visibleTopics = doc.topics.slice(0, 5);
              const extraTopics = doc.topics.length - visibleTopics.length;
              const statusVariant =
                doc.status === "ready"
                  ? "success"
                  : doc.status === "error"
                    ? "destructive"
                    : "warning";

              return (
                <Card key={doc.id} className="justify-between">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                          <FileText className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="truncate text-sm">
                            {doc.title}
                          </CardTitle>
                          <CardDescription className="mt-1 text-xs">
                            {doc.pages} pages · {doc.chunkCount} chunks · Added{" "}
                            {formatDate(doc.createdAt)}
                          </CardDescription>
                        </div>
                      </div>
                      <Badge variant={statusVariant} className="capitalize">
                        {doc.status}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {doc.topics.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleTopics.map((topic) => (
                          <Badge key={topic} variant="secondary">
                            {topic}
                          </Badge>
                        ))}
                        {extraTopics > 0 ? (
                          <Badge variant="outline">+{extraTopics} more</Badge>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No topics tagged.
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {doc.status === "ready" ? (
                        <Button asChild size="sm">
                          <Link href={`/quiz?documentId=${doc.id}`}>
                            <Play className="size-3.5" />
                            Start Quiz
                          </Link>
                        </Button>
                      ) : (
                        <Button type="button" size="sm" disabled>
                          <Play className="size-3.5" />
                          Start Quiz
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${doc.title}`}
                        disabled={deletingId === doc.id}
                        onClick={() => void handleDelete(doc)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        {deletingId === doc.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="size-3.5" />
                        )}
                        Remove
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
