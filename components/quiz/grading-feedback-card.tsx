"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Info,
  XCircle,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import type { CitedChunkDetail, GradeResponsePayload } from "@/lib/schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { SelectedCitation } from "@/components/quiz/source-citation-drawer";

const VERDICT_STYLES = {
  correct: {
    label: "Correct",
    badgeVariant: "success" as const,
    borderClass:
      "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/70 dark:bg-emerald-950/20",
    headerTextClass: "text-emerald-700 dark:text-emerald-300",
    Icon: CheckCircle2,
  },
  partial: {
    label: "Partial Credit",
    badgeVariant: "warning" as const,
    borderClass:
      "border-amber-200 bg-amber-50/50 dark:border-amber-900/70 dark:bg-amber-950/20",
    headerTextClass: "text-amber-700 dark:text-amber-300",
    Icon: AlertTriangle,
  },
  wrong: {
    label: "Needs Review",
    badgeVariant: "destructive" as const,
    borderClass:
      "border-red-200 bg-red-50/50 dark:border-red-900/70 dark:bg-red-950/20",
    headerTextClass: "text-red-700 dark:text-red-300",
    Icon: XCircle,
  },
};

export function GradingFeedbackCard({
  grade,
  onInspectCitation,
  onNext,
  isLastQuestion,
}: {
  grade: GradeResponsePayload;
  onInspectCitation: (citation: SelectedCitation) => void;
  onNext: () => void;
  isLastQuestion: boolean;
}) {
  const style = VERDICT_STYLES[grade.verdict];
  const VerdictIcon = style.Icon;
  const chunkLookup = new Map<number, CitedChunkDetail>(
    grade.citedChunks.map((c) => [c.id, c])
  );
  const pct = Math.round(grade.score * 100);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      <Card className={cn("overflow-hidden border", style.borderClass)}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={cn("flex items-center gap-2", style.headerTextClass)}>
              <VerdictIcon className="size-5 shrink-0" />
              <span className="text-sm font-semibold">{style.label}</span>
            </div>
            <Badge variant={style.badgeVariant}>{pct}% score</Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {grade.insufficient_context ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-100/60 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              <Info className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-semibold">Not covered in your material</p>
                <p className="mt-0.5 opacity-90">
                  Retrieved passages did not contain enough evidence to confirm
                  this answer without guessing.
                </p>
              </div>
            </div>
          ) : null}

          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Feedback
            </p>
            <p className="text-sm leading-relaxed text-foreground">
              {grade.explanation}
            </p>
          </div>

          {grade.answerKey && !grade.insufficient_context ? (
            <div className="rounded-lg border border-border/80 bg-card/80 p-3 text-xs">
              <span className="font-semibold text-muted-foreground">
                Reference answer:{" "}
              </span>
              <span className="text-foreground">{grade.answerKey}</span>
            </div>
          ) : null}

          {grade.missing_concepts.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                What was missing
              </p>
              <div className="flex flex-wrap gap-1.5">
                {grade.missing_concepts.map((concept) => (
                  <Badge key={concept} variant="outline" className="bg-card/80">
                    {concept}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {grade.misconception ? (
            <div className="rounded-lg border border-red-200/80 bg-red-50/70 p-3 text-xs text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
              <span className="font-semibold">Detected misconception: </span>
              <span>{grade.misconception}</span>
            </div>
          ) : null}

          {grade.citations.length > 0 ? (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <BookOpenCheck className="size-3.5" />
                Citations (click to inspect source)
              </p>
              <div className="flex flex-col gap-2">
                {grade.citations.map((cit) => (
                  <button
                    key={cit.chunkId}
                    type="button"
                    onClick={() =>
                      onInspectCitation({
                        chunkId: cit.chunkId,
                        page: cit.page,
                        quote: cit.quote,
                        chunk: chunkLookup.get(cit.chunkId),
                      })
                    }
                    className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card px-3 py-2 text-left text-xs transition-colors hover:border-primary/50 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 font-medium text-primary">
                      <span>p. {cit.page}</span>
                      <span className="text-muted-foreground">·</span>
                      <span className="text-muted-foreground">
                        Chunk #{cit.chunkId}
                      </span>
                    </div>
                    <span className="italic text-muted-foreground">
                      &ldquo;{cit.quote}&rdquo;
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex justify-end pt-1">
            <Button type="button" onClick={onNext}>
              {isLastQuestion ? "View Quiz Summary" : "Next Question"}
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
