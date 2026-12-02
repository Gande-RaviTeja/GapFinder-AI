"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  BarChart3,
  MessageSquareQuote,
  Radar as RadarIcon,
  Sparkles,
  Target,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import type { GapMapSummary, TopicGapSummary } from "@/lib/gaps-utils";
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

interface GapApiResponse {
  dbConfigured?: boolean;
  documents?: Array<{ id: number; title: string }>;
  summary?: GapMapSummary;
  topics?: TopicGapSummary[];
  error?: string;
}

function getMasteryStyle(masteryPct: number) {
  if (masteryPct >= 80) {
    return {
      variant: "success" as const,
      barColor: "#16a34a",
      barClass: "bg-emerald-600 dark:bg-emerald-500",
      label: "Strong",
    };
  }
  if (masteryPct >= 50) {
    return {
      variant: "warning" as const,
      barColor: "#d97706",
      barClass: "bg-amber-500",
      label: "Developing",
    };
  }
  return {
    variant: "destructive" as const,
    barColor: "#dc2626",
    barClass: "bg-red-600 dark:bg-red-500",
    label: "Priority gap",
  };
}

function MasteryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: TopicGapSummary }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-foreground">{item.topic}</p>
      <p className="mt-0.5 text-muted-foreground">
        Mastery: <strong className="text-foreground">{item.masteryPct}%</strong>{" "}
        ({item.attemptsCount} attempt{item.attemptsCount === 1 ? "" : "s"})
      </p>
    </div>
  );
}

export function GapMapWorkspace() {
  const [selectedDocId, setSelectedDocId] = React.useState<string>("");
  const [chartType, setChartType] = React.useState<"bar" | "radar">("bar");
  const [mounted, setMounted] = React.useState(false);

  const [dbConfigured, setDbConfigured] = React.useState<boolean | null>(null);
  const [documents, setDocuments] = React.useState<
    Array<{ id: number; title: string }>
  >([]);
  const [summary, setSummary] = React.useState<GapMapSummary>({
    overallMasteryPct: 0,
    totalAttempts: 0,
    topicCount: 0,
    weakTopicCount: 0,
  });
  const [topics, setTopics] = React.useState<TopicGapSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const fetchGaps = React.useCallback(async (docId: string) => {
    setLoading(true);
    setError(null);
    try {
      const url = docId
        ? `/api/gaps?documentId=${encodeURIComponent(docId)}`
        : "/api/gaps";
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json()) as GapApiResponse;
      setDbConfigured(data.dbConfigured ?? true);
      if (!res.ok) {
        throw new Error(data.error || "Failed to load gap map.");
      }
      setDocuments(data.documents ?? []);
      setSummary(
        data.summary ?? {
          overallMasteryPct: 0,
          totalAttempts: 0,
          topicCount: 0,
          weakTopicCount: 0,
        }
      );
      setTopics(data.topics ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load gap map.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchGaps(selectedDocId);
  }, [fetchGaps, selectedDocId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-7 w-52" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-xl" />
        <div className="grid gap-4 sm:grid-cols-2">
          {[1, 2].map((n) => (
            <Skeleton key={n} className="h-44 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex items-center justify-between gap-4 py-6">
          <div className="flex items-center gap-2.5 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchGaps(selectedDocId)}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (topics.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Knowledge Gap Map
            </h2>
            <p className="text-sm text-muted-foreground">
              Recency-weighted mastery across every topic you have practiced.
            </p>
          </div>
          {documents.length > 0 ? (
            <select
              aria-label="Filter gap map by document"
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-3 text-xs text-foreground"
            >
              <option value="">All documents</option>
              {documents.map((doc) => (
                <option key={doc.id} value={String(doc.id)}>
                  {doc.title}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <EmptyState
          icon={<Target className="size-5" />}
          title={
            dbConfigured === false
              ? "Configure your environment to track knowledge gaps"
              : "No graded attempts yet"
          }
          description={
            dbConfigured === false
              ? "Add DATABASE_URL and OPENAI_API_KEY in .env.local, upload a PDF in your Library, and take a quiz to populate your Gap Map."
              : "Complete at least one graded question in Practice Quiz to see topic mastery scores, missing concepts, and targeted remediation links."
          }
          actionLabel={documents.length > 0 ? "Take a Quiz" : "Go to Library"}
          actionHref={documents.length > 0 ? "/quiz" : "/"}
        />
      </div>
    );
  }

  const barChartHeight = Math.max(240, topics.length * 46);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            Knowledge Gap Map
          </h2>
          <p className="text-sm text-muted-foreground">
            Topics ranked weakest-first using recency-weighted quiz attempts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {documents.length > 0 ? (
            <select
              aria-label="Filter gap map by document"
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All documents</option>
              {documents.map((doc) => (
                <option key={doc.id} value={String(doc.id)}>
                  {doc.title}
                </option>
              ))}
            </select>
          ) : null}

          <Button asChild size="sm">
            <Link
              href={`/quiz?documentId=${selectedDocId || topics[0].documentId}&mode=weak_topics&autoStart=1`}
            >
              <Target className="size-3.5" />
              Re-quiz weak topics
            </Link>
          </Button>

          <Button asChild size="sm" variant="outline">
            <Link href="/quiz">
              <Sparkles className="size-3.5 text-primary" />
              Practice Quiz
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="gap-1 py-4 px-5">
          <span className="text-xs text-muted-foreground">Overall Mastery</span>
          <span className="text-2xl font-semibold tracking-tight">
            {summary.overallMasteryPct}%
          </span>
        </Card>
        <Card className="gap-1 py-4 px-5">
          <span className="text-xs text-muted-foreground">Graded Attempts</span>
          <span className="text-2xl font-semibold tracking-tight">
            {summary.totalAttempts}
          </span>
        </Card>
        <Card className="gap-1 py-4 px-5">
          <span className="text-xs text-muted-foreground">
            Priority Gaps (&lt; 70%)
          </span>
          <span className="text-2xl font-semibold tracking-tight text-amber-600 dark:text-amber-400">
            {summary.weakTopicCount} / {summary.topicCount}
          </span>
        </Card>
      </div>

      {/* Recharts Visualization */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Mastery by Topic</CardTitle>
            <CardDescription className="text-xs">
              Weighted toward recent attempts so post-review improvement updates
              your map immediately.
            </CardDescription>
          </div>

          <div className="inline-flex rounded-lg bg-muted p-1">
            <button
              type="button"
              onClick={() => setChartType("bar")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                chartType === "bar"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <BarChart3 className="size-3.5" />
              Bar
            </button>
            <button
              type="button"
              onClick={() => setChartType("radar")}
              disabled={topics.length < 3}
              title={
                topics.length < 3
                  ? "Radar view requires at least 3 practiced topics"
                  : "Switch to radar chart"
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                topics.length < 3
                  ? "cursor-not-allowed opacity-50 text-muted-foreground"
                  : "cursor-pointer",
                chartType === "radar"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <RadarIcon className="size-3.5" />
              Radar
            </button>
          </div>
        </CardHeader>

        <CardContent>
          {!mounted ? (
            <Skeleton className="h-64 w-full" />
          ) : chartType === "radar" && topics.length >= 3 ? (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={topics} outerRadius="72%">
                  <PolarGrid stroke="var(--border)" />
                  <PolarAngleAxis
                    dataKey="topic"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 100]}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                  />
                  <Tooltip content={<MasteryTooltip />} />
                  <Radar
                    name="Mastery %"
                    dataKey="masteryPct"
                    stroke="#4f46e5"
                    fill="#6366f1"
                    fillOpacity={0.28}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div style={{ height: barChartHeight }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topics}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 12, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke="var(--border)"
                  />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    unit="%"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="topic"
                    width={140}
                    tick={{ fill: "var(--foreground)", fontSize: 12 }}
                  />
                  <Tooltip content={<MasteryTooltip />} />
                  <Bar dataKey="masteryPct" radius={[0, 6, 6, 0]} barSize={22}>
                    {topics.map((entry) => (
                      <Cell
                        key={`${entry.documentId}-${entry.topic}`}
                        fill={getMasteryStyle(entry.masteryPct).barColor}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Weakest-First Topic Cards */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold tracking-tight text-foreground">
          Topic Breakdown (Weakest First)
        </h3>

        <div className="grid gap-4 md:grid-cols-2">
          {topics.map((topic, index) => {
            const style = getMasteryStyle(topic.masteryPct);
            const tutorHref = `/tutor?topic=${encodeURIComponent(topic.topic)}&documentId=${topic.documentId}`;

            return (
              <Card
                key={`${topic.documentId}-${topic.topic}`}
                className="justify-between"
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-muted-foreground">
                          #{index + 1}
                        </span>
                        <CardTitle className="truncate text-base">
                          {topic.topic}
                        </CardTitle>
                      </div>
                      <CardDescription className="mt-1 truncate text-xs">
                        {topic.documentTitle}
                      </CardDescription>
                    </div>
                    <Badge variant={style.variant}>
                      {topic.masteryPct}% Mastery
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {/* Mastery bar */}
                  <div className="space-y-1.5">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className={cn("h-full transition-all", style.barClass)}
                        style={{ width: `${topic.masteryPct}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {topic.attemptsCount} attempt
                      {topic.attemptsCount === 1 ? "" : "s"} ·{" "}
                      {topic.correctCount} correct · {topic.partialCount}{" "}
                      partial · {topic.wrongCount} wrong
                    </p>
                  </div>

                  {/* Missing concepts */}
                  {topic.topMissingConcepts.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        Top missing concepts
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {topic.topMissingConcepts.map((concept) => (
                          <Badge key={concept} variant="outline">
                            {concept}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No recurring missing concepts recorded.
                    </p>
                  )}

                  {topic.latestMisconception ? (
                    <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        Recent misconception:{" "}
                      </span>
                      {topic.latestMisconception}
                    </p>
                  ) : null}

                  <div className="pt-1">
                    <Button asChild size="sm" className="w-full sm:w-auto">
                      <Link href={tutorHref}>
                        <MessageSquareQuote className="size-3.5" />
                        Fix this gap
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
