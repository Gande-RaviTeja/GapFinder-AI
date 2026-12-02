"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Lightbulb,
  Loader2,
  MessageSquareQuote,
  RotateCcw,
  Send,
  Sparkles,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { TopicGapSummary } from "@/lib/gaps-utils";
import type { CitedChunkDetail } from "@/lib/schemas";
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
import { EmptyState } from "@/components/empty-state";
import {
  SourceCitationDrawer,
  type SelectedCitation,
} from "@/components/quiz/source-citation-drawer";

interface AvailableTopicOption {
  documentId: number;
  documentTitle: string;
  topic: string;
  chunkCount: number;
}

interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

interface TutorContextResponse {
  dbConfigured?: boolean;
  gapTopics?: TopicGapSummary[];
  availableTopics?: AvailableTopicOption[];
  selectedGap?: TopicGapSummary | null;
  sourceChunks?: CitedChunkDetail[];
  error?: string;
}

function renderMessageWithCitations(
  content: string,
  sourceChunks: CitedChunkDetail[],
  onInspectPage: (page: number) => void
) {
  const parts = content.split(/(\[p\.\s*\d+\])/gi);

  return parts.map((part, idx) => {
    const match = part.match(/^\[p\.\s*(\d+)\]$/i);
    if (!match) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }

    const pageNum = Number(match[1]);
    const hasChunk = sourceChunks.some((c) => c.page === pageNum);

    return (
      <button
        key={idx}
        type="button"
        onClick={() => onInspectPage(pageNum)}
        title={
          hasChunk
            ? `Inspect source passage on page ${pageNum}`
            : `Page ${pageNum}`
        }
        className="mx-0.5 inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-900/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60 cursor-pointer"
      >
        p.{pageNum}
      </button>
    );
  });
}

export function TutorWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTopic = searchParams.get("topic")?.trim() || "";
  const rawDocId = searchParams.get("documentId");
  const activeDocId = rawDocId ? Number(rawDocId) : undefined;

  const [dbConfigured, setDbConfigured] = React.useState<boolean | null>(null);
  const [gapTopics, setGapTopics] = React.useState<TopicGapSummary[]>([]);
  const [availableTopics, setAvailableTopics] = React.useState<
    AvailableTopicOption[]
  >([]);
  const [selectedGap, setSelectedGap] = React.useState<TopicGapSummary | null>(
    null
  );
  const [sourceChunks, setSourceChunks] = React.useState<CitedChunkDetail[]>(
    []
  );
  const [loadingContext, setLoadingContext] = React.useState(true);
  const [contextError, setContextError] = React.useState<string | null>(null);

  const [messages, setMessages] = React.useState<TutorMessage[]>([]);
  const [streaming, setStreaming] = React.useState(false);
  const [streamError, setStreamError] = React.useState<string | null>(null);
  const [input, setInput] = React.useState("");

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [activeCitation, setActiveCitation] =
    React.useState<SelectedCitation | null>(null);

  const autoStartedKeyRef = React.useRef<string>("");
  const scrollAnchorRef = React.useRef<HTMLDivElement | null>(null);

  const loadContext = React.useCallback(async () => {
    setLoadingContext(true);
    setContextError(null);

    try {
      const qs = new URLSearchParams();
      if (activeTopic) qs.set("topic", activeTopic);
      if (activeDocId) qs.set("documentId", String(activeDocId));

      const res = await fetch(`/api/tutor/context?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as TutorContextResponse;
      setDbConfigured(data.dbConfigured ?? true);
      if (!res.ok) {
        throw new Error(data.error || "Failed to load tutor context.");
      }

      setGapTopics(data.gapTopics ?? []);
      setAvailableTopics(data.availableTopics ?? []);
      setSelectedGap(data.selectedGap ?? null);
      setSourceChunks(data.sourceChunks ?? []);
    } catch (err) {
      setContextError(
        err instanceof Error ? err.message : "Failed to load tutor context."
      );
    } finally {
      setLoadingContext(false);
    }
  }, [activeTopic, activeDocId]);

  React.useEffect(() => {
    setMessages([]);
    setStreamError(null);
    void loadContext();
  }, [loadContext]);

  React.useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  const sendTutorTurn = React.useCallback(
    async (params: {
      action: "initial_gap" | "simpler" | "example" | "followup";
      userVisiblePrompt?: string;
      priorMessages?: TutorMessage[];
    }) => {
      if (!activeTopic || streaming) return;

      setStreaming(true);
      setStreamError(null);

      const history = params.priorMessages ?? messages;
      const nextHistory: TutorMessage[] = params.userVisiblePrompt
        ? [
            ...history,
            {
              id: `user-${Date.now()}`,
              role: "user",
              content: params.userVisiblePrompt,
            },
          ]
        : [...history];

      const assistantId = `assistant-${Date.now()}`;
      setMessages([
        ...nextHistory,
        { id: assistantId, role: "assistant", content: "" },
      ]);

      try {
        const res = await fetch("/api/tutor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: activeTopic,
            documentId: activeDocId,
            missingConcepts: selectedGap?.topMissingConcepts ?? [],
            misconception: selectedGap?.latestMisconception ?? null,
            action: params.action,
            messages: nextHistory.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });

        if (!res.ok) {
          const errPayload = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(
            errPayload?.error || `Tutor request failed (HTTP ${res.status}).`
          );
        }

        if (!res.body) {
          throw new Error("Tutor did not return a text stream.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let accumulated = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          accumulated += decoder.decode(value, { stream: true });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: accumulated } : m
            )
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Unable to reach Tutor.";
        setStreamError(msg);
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
        toast.error(msg);
      } finally {
        setStreaming(false);
      }
    },
    [activeTopic, activeDocId, selectedGap, messages, streaming]
  );

  // Auto-start with a short explanation of the gap once context loads for an active topic.
  React.useEffect(() => {
    const key = `${activeTopic}::${activeDocId ?? "all"}`;
    if (
      activeTopic &&
      !loadingContext &&
      !contextError &&
      dbConfigured !== false &&
      autoStartedKeyRef.current !== key &&
      messages.length === 0
    ) {
      autoStartedKeyRef.current = key;
      void sendTutorTurn({ action: "initial_gap", priorMessages: [] });
    }
  }, [
    activeTopic,
    activeDocId,
    loadingContext,
    contextError,
    dbConfigured,
    messages.length,
    sendTutorTurn,
  ]);

  const handleInspectPage = (pageNum: number) => {
    const chunk =
      sourceChunks.find((c) => c.page === pageNum) ?? sourceChunks[0];
    if (!chunk) {
      toast.info(`Referenced PDF page ${pageNum}.`);
      return;
    }
    setActiveCitation({
      chunkId: chunk.id,
      page: chunk.page,
      quote: chunk.content.slice(0, 140) + "...",
      chunk,
    });
    setDrawerOpen(true);
  };

  const handleFollowUpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    setInput("");
    void sendTutorTurn({
      action: "followup",
      userVisiblePrompt: trimmed,
    });
  };

  if (loadingContext) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (contextError) {
    return (
      <Card className="mx-auto max-w-3xl">
        <CardContent className="flex items-center justify-between gap-4 py-6">
          <div className="flex items-center gap-2.5 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>{contextError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadContext()}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Topic Selector View when no ?topic= is active
  if (!activeTopic) {
    if (gapTopics.length === 0 && availableTopics.length === 0) {
      return (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Remediation Tutor
            </h2>
            <p className="text-sm text-muted-foreground">
              Targeted explanations grounded in your notes with inline page
              citations.
            </p>
          </div>

          <EmptyState
            icon={<MessageSquareQuote className="size-5" />}
            title={
              dbConfigured === false
                ? "Configure your environment to start tutoring"
                : "No study topics available yet"
            }
            description={
              dbConfigured === false
                ? "Add DATABASE_URL and OPENAI_API_KEY in .env.local, upload a PDF in your Library, and run a quiz to start gap-targeted remediation."
                : "Upload a PDF in your Library first, or take a Practice Quiz so the Tutor can pinpoint your weakest concepts."
            }
            actionLabel="Go to Library"
            actionHref="/"
          />
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Remediation Tutor
            </h2>
            <p className="text-sm text-muted-foreground">
              Pick a topic gap to receive a citation-backed walkthrough and
              targeted practice.
            </p>
          </div>
          {gapTopics.length > 0 ? (
            <Button asChild size="sm">
              <Link
                href={`/quiz?documentId=${gapTopics[0].documentId}&mode=weak_topics&autoStart=1`}
              >
                <Target className="size-3.5" />
                Re-quiz weak topics
              </Link>
            </Button>
          ) : null}
        </div>

        {gapTopics.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">
              Recommended Focus (Weakest First)
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {gapTopics.map((gap) => (
                <Card key={`${gap.documentId}-${gap.topic}`} className="gap-3">
                  <CardHeader className="pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-sm">{gap.topic}</CardTitle>
                      <Badge
                        variant={
                          gap.masteryPct >= 80
                            ? "success"
                            : gap.masteryPct >= 50
                              ? "warning"
                              : "destructive"
                        }
                      >
                        {gap.masteryPct}%
                      </Badge>
                    </div>
                    <CardDescription className="text-xs truncate">
                      {gap.documentTitle}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {gap.topMissingConcepts.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {gap.topMissingConcepts.slice(0, 3).map((mc) => (
                          <Badge key={mc} variant="outline">
                            {mc}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    <Button asChild size="sm" className="w-full">
                      <Link
                        href={`/tutor?topic=${encodeURIComponent(gap.topic)}&documentId=${gap.documentId}`}
                      >
                        <MessageSquareQuote className="size-3.5" />
                        Review Gap
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : null}

        {availableTopics.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">All Indexed Topics</h3>
            <div className="flex flex-wrap gap-2">
              {availableTopics.map((item) => (
                <Button
                  key={`${item.documentId}-${item.topic}`}
                  asChild
                  variant="outline"
                  size="sm"
                >
                  <Link
                    href={`/tutor?topic=${encodeURIComponent(item.topic)}&documentId=${item.documentId}`}
                  >
                    <BookOpen className="size-3.5 text-primary" />
                    {item.topic}
                  </Link>
                </Button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const reQuizTopicHref = activeDocId
    ? `/quiz?documentId=${activeDocId}&topic=${encodeURIComponent(activeTopic)}&autoStart=1`
    : `/quiz?topic=${encodeURIComponent(activeTopic)}`;

  const reQuizWeakHref = activeDocId
    ? `/quiz?documentId=${activeDocId}&mode=weak_topics&autoStart=1`
    : `/quiz?mode=weak_topics`;

  return (
    <>
      <div className="mx-auto max-w-3xl space-y-5">
        {/* Top Context Card */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => router.push("/tutor")}
                  className="px-2"
                >
                  <ArrowLeft className="size-4" />
                  Topics
                </Button>
                <Badge variant="accent">{activeTopic}</Badge>
                {selectedGap ? (
                  <Badge
                    variant={
                      selectedGap.masteryPct >= 80
                        ? "success"
                        : selectedGap.masteryPct >= 50
                          ? "warning"
                          : "destructive"
                    }
                  >
                    {selectedGap.masteryPct}% Mastery
                  </Badge>
                ) : null}
              </div>

              <Button asChild size="sm" variant="outline">
                <Link href={reQuizWeakHref}>
                  <Target className="size-3.5 text-primary" />
                  Re-quiz weak topics
                </Link>
              </Button>
            </div>

            {selectedGap && selectedGap.topMissingConcepts.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 text-xs">
                <span className="text-muted-foreground">Focus gaps:</span>
                {selectedGap.topMissingConcepts.map((concept) => (
                  <Badge key={concept} variant="outline">
                    {concept}
                  </Badge>
                ))}
              </div>
            ) : null}

            {selectedGap?.latestMisconception ? (
              <p className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  Misconception to clear up:{" "}
                </span>
                {selectedGap.latestMisconception}
              </p>
            ) : null}
          </CardHeader>
        </Card>

        {/* Streaming Chat Transcript */}
        <Card>
          <CardContent className="p-5 space-y-4">
            {messages.length === 0 && !streaming && !streamError ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Preparing grounded explanation for {activeTopic}...
              </div>
            ) : null}

            <div className="space-y-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "flex",
                    msg.role === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  <div
                    className={cn(
                      "max-w-[90%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-muted/40 text-foreground"
                    )}
                  >
                    {msg.role === "assistant" ? (
                      msg.content ? (
                        renderMessageWithCitations(
                          msg.content,
                          sourceChunks,
                          handleInspectPage
                        )
                      ) : (
                        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="size-3.5 animate-spin" />
                          Reading source passages...
                        </span>
                      )
                    ) : (
                      msg.content
                    )}
                  </div>
                </div>
              ))}
              <div ref={scrollAnchorRef} />
            </div>

            {streamError ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
                <span>{streamError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void sendTutorTurn({
                      action: "initial_gap",
                      priorMessages: [],
                    })
                  }
                >
                  <RotateCcw className="size-3.5" />
                  Retry
                </Button>
              </div>
            ) : null}

            {/* Quick Actions */}
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={streaming}
                onClick={() =>
                  void sendTutorTurn({
                    action: "simpler",
                    userVisiblePrompt: "Explain simpler",
                  })
                }
              >
                <Sparkles className="size-3.5 text-primary" />
                Explain simpler
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={streaming}
                onClick={() =>
                  void sendTutorTurn({
                    action: "example",
                    userVisiblePrompt: "Give an example",
                  })
                }
              >
                <Lightbulb className="size-3.5 text-primary" />
                Give an example
              </Button>

              <Button asChild size="sm">
                <Link href={reQuizTopicHref}>
                  <Target className="size-3.5" />
                  Quiz me again on this
                </Link>
              </Button>
            </div>

            {/* Follow-up Input */}
            <form onSubmit={handleFollowUpSubmit} className="flex gap-2">
              <label htmlFor="tutor-followup" className="sr-only">
                Ask a follow-up question about {activeTopic}
              </label>
              <textarea
                id="tutor-followup"
                rows={2}
                value={input}
                disabled={streaming}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleFollowUpSubmit(e);
                  }
                }}
                placeholder={`Ask a follow-up about ${activeTopic}...`}
                className="flex-1 resize-none rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              />
              <Button
                type="submit"
                size="icon"
                aria-label="Send follow-up question"
                disabled={streaming || !input.trim()}
                className="h-auto w-11 shrink-0 rounded-xl"
              >
                {streaming ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <SourceCitationDrawer
        citation={activeCitation}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </>
  );
}
