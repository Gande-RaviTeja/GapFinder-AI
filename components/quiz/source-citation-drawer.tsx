"use client";

import * as React from "react";
import { BookOpen, FileText, Loader2, Quote } from "lucide-react";
import type { CitedChunkDetail } from "@/lib/schemas";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export interface SelectedCitation {
  chunkId: number;
  page: number;
  quote: string;
  chunk?: CitedChunkDetail;
}

export function SourceCitationDrawer({
  citation,
  open,
  onOpenChange,
}: {
  citation: SelectedCitation | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [loadedChunk, setLoadedChunk] = React.useState<CitedChunkDetail | null>(
    null
  );
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || !citation) return;
    if (citation.chunk) {
      setLoadedChunk(citation.chunk);
      setError(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/chunks/${citation.chunkId}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as {
          chunk?: CitedChunkDetail;
          error?: string;
        };
        if (!res.ok || !data.chunk) {
          throw new Error(data.error || "Unable to load source chunk.");
        }
        if (active) setLoadedChunk(data.chunk);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load source text."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, citation]);

  const activeChunk = citation?.chunk ?? loadedChunk;
  const displayPage = activeChunk?.page ?? citation?.page;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg overflow-y-auto p-0"
      >
        <SheetHeader className="border-b border-border px-6 py-4">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <Badge variant="accent">
              <FileText className="size-3" />
              Page {displayPage ?? "—"}
            </Badge>
            {citation ? (
              <Badge variant="outline">Chunk #{citation.chunkId}</Badge>
            ) : null}
            {activeChunk?.topic ? (
              <Badge variant="secondary">{activeChunk.topic}</Badge>
            ) : null}
          </div>
          <SheetTitle className="pt-1 text-base">Source Passage</SheetTitle>
          <SheetDescription className="text-xs">
            Exact passage retrieved from your uploaded study material.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 p-6">
          {citation?.quote ? (
            <div className="rounded-xl border border-primary/25 bg-accent/60 p-3.5 text-xs leading-relaxed text-accent-foreground">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <Quote className="size-3.5 text-primary" />
                Cited evidence
              </div>
              <p className="italic">&ldquo;{citation.quote}&rdquo;</p>
            </div>
          ) : null}

          {loading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading full passage...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          ) : activeChunk ? (
            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <BookOpen className="size-3.5" />
                <span>
                  Full chunk text (PDF page {activeChunk.page})
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {activeChunk.content}
              </p>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
