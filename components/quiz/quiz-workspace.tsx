"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  Keyboard,
  Loader2,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { GradeResponsePayload, PublicQuizQuestion } from "@/lib/schemas";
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
import { GradingFeedbackCard } from "@/components/quiz/grading-feedback-card";
import {
  SourceCitationDrawer,
  type SelectedCitation,
} from "@/components/quiz/source-citation-drawer";

interface QuizDocumentOption {
  id: number;
  title: string;
  pages: number;
  topics: Array<{ topic: string; chunkCount: number }>;
}

interface GradedResponse {
  question: PublicQuizQuestion;
  studentAnswer: string;
  skippedWithDontKnow: boolean;
  grade: GradeResponsePayload;
}

const QUESTION_COUNTS = [4, 6, 8] as const;

export function QuizWorkspace() {
  const searchParams = useSearchParams();
  const initialDocParam = searchParams.get("documentId");
  const initialTopicParam = searchParams.get("topic");
  const initialModeParam = searchParams.get("mode");
  const autoStartParam = searchParams.get("autoStart") === "1";

  const [docs, setDocs] = React.useState<QuizDocumentOption[]>([]);
  const [dbConfigured, setDbConfigured] = React.useState<boolean | null>(null);
  const [loadingDocs, setLoadingDocs] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [selectedDocId, setSelectedDocId] = React.useState<number | null>(null);
  const [selectedTopics, setSelectedTopics] = React.useState<string[]>([]);
  const [quizMode, setQuizMode] = React.useState<"standard" | "weak_topics">(
    initialModeParam === "weak_topics" ? "weak_topics" : "standard"
  );
  const [questionCount, setQuestionCount] = React.useState<number>(6);
  const autoStartedRef = React.useRef(false);

  const [generating, setGenerating] = React.useState(false);
  const [generateError, setGenerateError] = React.useState<string | null>(null);

  const [quizQuestions, setQuizQuestions] = React.useState<
    PublicQuizQuestion[]
  >([]);
  const [currentIndex, setCurrentIndex] = React.useState(0);
  const [selectedOption, setSelectedOption] = React.useState<string>("");
  const [shortAnswer, setShortAnswer] = React.useState<string>("");

  const [grading, setGrading] = React.useState(false);
  const [gradeError, setGradeError] = React.useState<string | null>(null);
  const [activeGrade, setActiveGrade] =
    React.useState<GradeResponsePayload | null>(null);
  const [responses, setResponses] = React.useState<GradedResponse[]>([]);

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [activeCitation, setActiveCitation] =
    React.useState<SelectedCitation | null>(null);

  const loadTopics = React.useCallback(async () => {
    setLoadingDocs(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/quiz/topics", { cache: "no-store" });
      const data = (await res.json()) as {
        dbConfigured?: boolean;
        documents?: QuizDocumentOption[];
        error?: string;
      };
      setDbConfigured(data.dbConfigured ?? true);
      if (!res.ok) {
        throw new Error(data.error || "Failed to load documents.");
      }

      const loadedDocs = data.documents ?? [];
      setDocs(loadedDocs);

      if (loadedDocs.length > 0) {
        const requestedId = initialDocParam ? Number(initialDocParam) : NaN;
        const matched = loadedDocs.find((d) => d.id === requestedId);
        const chosen = matched ?? loadedDocs[0];
        setSelectedDocId(chosen.id);

        if (
          initialTopicParam &&
          chosen.topics.some((t) => t.topic === initialTopicParam)
        ) {
          setSelectedTopics([initialTopicParam]);
        }
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Unable to load quiz materials."
      );
    } finally {
      setLoadingDocs(false);
    }
  }, [initialDocParam, initialTopicParam]);

  React.useEffect(() => {
    void loadTopics();
  }, [loadTopics]);

  const activeDoc = React.useMemo(
    () => docs.find((d) => d.id === selectedDocId) ?? null,
    [docs, selectedDocId]
  );

  const currentQuestion = quizQuestions[currentIndex] ?? null;
  const isCompleted =
    quizQuestions.length > 0 && currentIndex >= quizQuestions.length;

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]
    );
  };

  const handleStartQuiz = React.useCallback(async () => {
    if (!selectedDocId || generating) return;
    setGenerating(true);
    setGenerateError(null);

    try {
      const res = await fetch("/api/quiz/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: selectedDocId,
          topics: selectedTopics.length > 0 ? selectedTopics : undefined,
          count: questionCount,
          mode: quizMode,
        }),
      });

      const data = (await res.json()) as {
        questions?: PublicQuizQuestion[];
        rejectedCount?: number;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(
          data.error || `Failed to generate quiz (${res.status})`
        );
      }

      const generated = data.questions ?? [];
      if (generated.length === 0) {
        throw new Error(
          "No supported questions could be generated from these passages."
        );
      }

      setQuizQuestions(generated);
      setCurrentIndex(0);
      setSelectedOption("");
      setShortAnswer("");
      setActiveGrade(null);
      setGradeError(null);
      setResponses([]);

      if ((data.rejectedCount ?? 0) > 0) {
        toast.info(
          `Generated ${generated.length} verified questions (${data.rejectedCount} unsupported draft${data.rejectedCount === 1 ? "" : "s"} filtered out).`
        );
      } else {
        toast.success(`Quiz ready: ${generated.length} grounded questions.`);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not generate quiz.";
      setGenerateError(msg);
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  }, [selectedDocId, generating, selectedTopics, questionCount, quizMode]);

  React.useEffect(() => {
    if (
      autoStartParam &&
      !autoStartedRef.current &&
      !loadingDocs &&
      selectedDocId &&
      quizQuestions.length === 0
    ) {
      autoStartedRef.current = true;
      void handleStartQuiz();
    }
  }, [autoStartParam, loadingDocs, selectedDocId, quizQuestions.length, handleStartQuiz]);

  const submitCurrentAnswer = React.useCallback(
    async (explicitDontKnow = false) => {
      if (!currentQuestion || grading || activeGrade) return;

      const answer = explicitDontKnow
        ? "I don't know"
        : currentQuestion.type === "mcq"
          ? selectedOption.trim()
          : shortAnswer.trim();

      if (!answer) {
        toast.error(
          currentQuestion.type === "mcq"
            ? "Select an option or click 'I don't know'."
            : "Write an answer or click 'I don't know'."
        );
        return;
      }

      setGrading(true);
      setGradeError(null);

      try {
        const res = await fetch("/api/quiz/grade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questionId: currentQuestion.id,
            studentAnswer: answer,
          }),
        });

        const payload = (await res.json()) as GradeResponsePayload & {
          error?: string;
        };

        if (!res.ok) {
          throw new Error(payload.error || `Grading failed (${res.status}).`);
        }

        setActiveGrade(payload);
        setResponses((prev) => [
          ...prev,
          {
            question: currentQuestion,
            studentAnswer: answer,
            skippedWithDontKnow: explicitDontKnow,
            grade: payload,
          },
        ]);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to grade answer.";
        setGradeError(msg);
        toast.error(msg);
      } finally {
        setGrading(false);
      }
    },
    [currentQuestion, grading, activeGrade, selectedOption, shortAnswer]
  );

  const handleAdvanceNext = React.useCallback(() => {
    setActiveGrade(null);
    setGradeError(null);
    setSelectedOption("");
    setShortAnswer("");
    setCurrentIndex((prev) => prev + 1);
  }, []);

  const handleInspectCitation = (citation: SelectedCitation) => {
    setActiveCitation(citation);
    setDrawerOpen(true);
  };

  // Keyboard shortcuts: 1-4 / A-D for MCQ options, Enter to submit or advance after grading.
  React.useEffect(() => {
    if (!currentQuestion || isCompleted) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (drawerOpen) return;

      if (activeGrade) {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          handleAdvanceNext();
        }
        return;
      }

      const target = event.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";

      if (currentQuestion.type === "short") {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          void submitCurrentAnswer(false);
        }
        return;
      }

      if (isTextInput) return;

      const options = currentQuestion.options ?? [];
      const key = event.key.toLowerCase();
      const idxByKey: Record<string, number> = {
        "1": 0,
        "2": 1,
        "3": 2,
        "4": 3,
        a: 0,
        b: 1,
        c: 2,
        d: 3,
      };

      if (key in idxByKey) {
        const option = options[idxByKey[key]];
        if (option && !grading) {
          event.preventDefault();
          setSelectedOption(option);
        }
        return;
      }

      if (event.key === "Enter" && selectedOption && !grading) {
        event.preventDefault();
        void submitCurrentAnswer(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    currentQuestion,
    isCompleted,
    selectedOption,
    grading,
    activeGrade,
    drawerOpen,
    submitCurrentAnswer,
    handleAdvanceNext,
  ]);

  const resetQuiz = () => {
    setQuizQuestions([]);
    setCurrentIndex(0);
    setSelectedOption("");
    setShortAnswer("");
    setActiveGrade(null);
    setGradeError(null);
    setResponses([]);
  };

  if (loadingDocs) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-7 w-48" />
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <div className="flex gap-2">
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-7 w-24" />
            </div>
            <Skeleton className="h-10 w-44" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loadError) {
    return (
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
            onClick={() => void loadTopics()}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (docs.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            Practice Quiz
          </h2>
          <p className="text-sm text-muted-foreground">
            Generate source-grounded MCQ and short-answer quizzes from your
            indexed study material.
          </p>
        </div>

        <EmptyState
          icon={<ClipboardCheck className="size-5" />}
          title={
            dbConfigured === false
              ? "Configure your environment to unlock quizzes"
              : "No indexed documents available yet"
          }
          description={
            dbConfigured === false
              ? "Add DATABASE_URL and OPENAI_API_KEY in .env.local, run migrations, and ingest a PDF or the sample guide in your Library."
              : "Upload a PDF or run 'Try sample document' in your Library first. Once ready, your tagged topics will appear here."
          }
          actionLabel="Go to Library"
          actionHref="/"
        />
      </div>
    );
  }

  // Active one-question-per-screen Quiz Runner
  if (currentQuestion && !isCompleted) {
    const progressPct = Math.round(
      ((currentIndex + 1) / quizQuestions.length) * 100
    );
    const inputsLocked = grading || activeGrade !== null;

    return (
      <>
        <div className="mx-auto max-w-2xl space-y-6">
          {/* Progress Header */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="accent">{currentQuestion.topic}</Badge>
                <Badge variant="outline" className="capitalize">
                  {currentQuestion.type === "mcq"
                    ? "Multiple Choice"
                    : "Short Answer"}
                </Badge>
                {currentQuestion.sourcePages.length > 0 ? (
                  <span className="text-xs text-muted-foreground">
                    Source: p. {currentQuestion.sourcePages.join(", ")}
                  </span>
                ) : null}
              </div>
              <span className="text-xs font-medium text-muted-foreground">
                Question {currentIndex + 1} of {quizQuestions.length}
              </span>
            </div>

            <div
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Quiz progress"
              className="h-2 w-full overflow-hidden rounded-full bg-secondary"
            >
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Question Card */}
          <AnimatePresence mode="wait">
            <motion.div
              key={currentQuestion.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="space-y-4"
            >
              <Card>
                <CardHeader>
                  <CardTitle className="text-base leading-relaxed sm:text-lg">
                    {currentQuestion.prompt}
                  </CardTitle>
                </CardHeader>

                <CardContent className="space-y-5">
                  {currentQuestion.type === "mcq" && currentQuestion.options ? (
                    <div
                      role="radiogroup"
                      aria-label="Answer options"
                      className="space-y-2.5"
                    >
                      {currentQuestion.options.map((option, idx) => {
                        const isSelected = selectedOption === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={inputsLocked}
                            onClick={() => setSelectedOption(option)}
                            className={cn(
                              "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              inputsLocked
                                ? "cursor-default opacity-85"
                                : "cursor-pointer",
                              isSelected
                                ? "border-primary bg-accent/70 text-foreground shadow-xs"
                                : "border-border bg-card hover:bg-muted/60"
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold",
                                isSelected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-muted text-muted-foreground"
                              )}
                            >
                              {idx + 1}
                            </span>
                            <span className="leading-relaxed">{option}</span>
                          </button>
                        );
                      })}
                      {!activeGrade ? (
                        <p className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
                          <Keyboard className="size-3.5" />
                          <span>
                            Shortcut: press <kbd className="font-mono">1</kbd>–
                            <kbd className="font-mono">4</kbd> to choose,{" "}
                            <kbd className="font-mono">Enter</kbd> to submit.
                          </span>
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label
                        htmlFor="short-answer-input"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Your answer (graded against your uploaded material)
                      </label>
                      <textarea
                        id="short-answer-input"
                        rows={5}
                        disabled={inputsLocked}
                        value={shortAnswer}
                        onChange={(e) => setShortAnswer(e.target.value)}
                        placeholder="Explain the concept in your own words..."
                        className="w-full rounded-xl border border-input bg-background p-3.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-75"
                      />
                      {!activeGrade ? (
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Keyboard className="size-3.5" />
                          <span>
                            Shortcut:{" "}
                            <kbd className="font-mono">Ctrl/Cmd + Enter</kbd> to
                            submit.
                          </span>
                        </p>
                      ) : null}
                    </div>
                  )}

                  {gradeError ? (
                    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      <span>{gradeError}</span>
                    </div>
                  ) : null}

                  {!activeGrade ? (
                    <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-between">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={grading}
                        onClick={() => void submitCurrentAnswer(true)}
                      >
                        <HelpCircle className="size-4" />
                        I don&apos;t know
                      </Button>

                      <Button
                        type="button"
                        disabled={
                          grading ||
                          (currentQuestion.type === "mcq"
                            ? !selectedOption
                            : !shortAnswer.trim())
                        }
                        onClick={() => void submitCurrentAnswer(false)}
                      >
                        {grading ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            Grading against material...
                          </>
                        ) : (
                          <>
                            Submit Answer
                            <ArrowRight className="size-4" />
                          </>
                        )}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {activeGrade ? (
                <GradingFeedbackCard
                  grade={activeGrade}
                  onInspectCitation={handleInspectCitation}
                  onNext={handleAdvanceNext}
                  isLastQuestion={currentIndex + 1 === quizQuestions.length}
                />
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>

        <SourceCitationDrawer
          citation={activeCitation}
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
        />
      </>
    );
  }

  // Session Completed Summary View
  if (isCompleted) {
    const avgScore =
      responses.length > 0
        ? Math.round(
            (responses.reduce((sum, r) => sum + r.grade.score, 0) /
              responses.length) *
              100
          )
        : 0;
    const correctCount = responses.filter(
      (r) => r.grade.verdict === "correct"
    ).length;
    const partialCount = responses.filter(
      (r) => r.grade.verdict === "partial"
    ).length;
    const wrongCount = responses.filter(
      (r) => r.grade.verdict === "wrong"
    ).length;

    return (
      <>
        <div className="mx-auto max-w-2xl space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-5" />
                  <span className="text-xs font-semibold uppercase tracking-wide">
                    Quiz Complete
                  </span>
                </div>
                <Badge variant="accent">{avgScore}% average</Badge>
              </div>
              <CardTitle className="text-xl">
                Reviewed {responses.length} Grounded Questions
              </CardTitle>
              <CardDescription>
                {correctCount} correct · {partialCount} partial · {wrongCount}{" "}
                needs review
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="space-y-3">
                {responses.map((item, idx) => {
                  const chunkLookup = new Map(
                    item.grade.citedChunks.map((c) => [c.id, c])
                  );
                  const verdictVariant =
                    item.grade.verdict === "correct"
                      ? "success"
                      : item.grade.verdict === "partial"
                        ? "warning"
                        : "destructive";

                  return (
                    <div
                      key={item.question.id}
                      className="rounded-xl border border-border bg-muted/30 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Q{idx + 1}
                          </span>
                          <Badge variant="accent">{item.question.topic}</Badge>
                        </div>
                        <Badge variant={verdictVariant} className="capitalize">
                          {item.grade.verdict} (
                          {Math.round(item.grade.score * 100)}%)
                        </Badge>
                      </div>

                      <p className="text-sm font-medium text-foreground">
                        {item.question.prompt}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Your answer:{" "}
                        <span className="text-foreground">
                          {item.studentAnswer}
                        </span>
                      </p>

                      {item.grade.missing_concepts.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-muted-foreground">Missing:</span>
                          {item.grade.missing_concepts.map((mc) => (
                            <Badge key={mc} variant="outline">
                              {mc}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      {item.grade.citations.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {item.grade.citations.map((cit) => (
                            <button
                              key={cit.chunkId}
                              type="button"
                              onClick={() =>
                                handleInspectCitation({
                                  chunkId: cit.chunkId,
                                  page: cit.page,
                                  quote: cit.quote,
                                  chunk: chunkLookup.get(cit.chunkId),
                                })
                              }
                              className="rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-primary hover:bg-accent cursor-pointer"
                            >
                              Inspect p. {cit.page} (Chunk #{cit.chunkId})
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button type="button" variant="outline" onClick={resetQuiz}>
                  <RotateCcw className="size-4" />
                  New Quiz
                </Button>
                <Button asChild>
                  <Link href="/gaps">
                    <Target className="size-4" />
                    View Gap Map
                  </Link>
                </Button>
              </div>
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

  // Quiz Setup View
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Practice Quiz</h2>
        <p className="text-sm text-muted-foreground">
          Choose a document and topics. Questions are generated only from
          verified passages in your material.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quiz Setup</CardTitle>
          <CardDescription>
            Each topic samples retrieved chunks and rejects any draft question
            not directly supported by the text.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Document select */}
          <div className="space-y-1.5">
            <label
              htmlFor="quiz-document"
              className="text-xs font-medium text-foreground"
            >
              Study Document
            </label>
            <select
              id="quiz-document"
              value={selectedDocId ?? ""}
              onChange={(e) => {
                setSelectedDocId(Number(e.target.value));
                setSelectedTopics([]);
              }}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {docs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title} ({doc.pages} pages)
                </option>
              ))}
            </select>
          </div>

          {/* Topic selection chips */}
          {activeDoc ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">
                  Topics (
                  {selectedTopics.length === 0
                    ? "All selected"
                    : `${selectedTopics.length} selected`}
                  )
                </span>
                {selectedTopics.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSelectedTopics([])}
                    className="text-xs text-primary hover:underline cursor-pointer"
                  >
                    Clear selection (use all)
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {activeDoc.topics.map((item) => {
                  const active = selectedTopics.includes(item.topic);
                  return (
                    <button
                      key={item.topic}
                      type="button"
                      onClick={() => toggleTopic(item.topic)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                        active
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <span>{item.topic}</span>
                      <span className="text-[10px] opacity-75">
                        {item.chunkCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Quiz Strategy Mode */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-foreground">
              Quiz Strategy
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQuizMode("standard")}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  quizMode === "standard"
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-muted"
                )}
              >
                <p className="font-medium text-foreground">Standard Mix</p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Balanced across selected topics
                </p>
              </button>
              <button
                type="button"
                onClick={() => setQuizMode("weak_topics")}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  quizMode === "weak_topics"
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-muted"
                )}
              >
                <p className="font-medium text-foreground">
                  Re-quiz Weak Topics
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Weighted toward low-mastery gaps
                </p>
              </button>
            </div>
          </div>

          {/* Question count */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-foreground">
              Number of questions
            </span>
            <div className="flex gap-2">
              {QUESTION_COUNTS.map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setQuestionCount(count)}
                  className={cn(
                    "rounded-lg border px-4 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    questionCount === count
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted"
                  )}
                >
                  {count} questions
                </button>
              ))}
            </div>
          </div>

          {generateError ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{generateError}</span>
            </div>
          ) : null}

          <Button
            type="button"
            className="w-full"
            disabled={generating || !selectedDocId}
            onClick={() => void handleStartQuiz()}
          >
            {generating ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Retrieving chunks & verifying questions...
              </>
            ) : (
              <>
                <Sparkles className="size-4" />
                Start Grounded Quiz
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
