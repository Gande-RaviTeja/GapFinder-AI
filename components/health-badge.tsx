"use client";

import * as React from "react";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface HealthPayload {
  ok: boolean;
  status: "healthy" | "degraded";
  env?: {
    configured: boolean;
    missing: string[];
  };
  database?: {
    connected: boolean;
    pgvectorEnabled: boolean;
    error: string | null;
  };
}

export function HealthBadge() {
  const [state, setState] = React.useState<
    | { kind: "loading" }
    | { kind: "ready"; payload: HealthPayload }
    | { kind: "error" }
  >({ kind: "loading" });

  React.useEffect(() => {
    let active = true;
    fetch("/api/health", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as HealthPayload;
        if (active) {
          setState({ kind: "ready", payload: data });
        }
      })
      .catch(() => {
        if (active) setState({ kind: "error" });
      });
    return () => {
      active = false;
    };
  }, []);

  if (state.kind === "loading") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        <span className="hidden sm:inline">Checking system</span>
      </span>
    );
  }

  if (state.kind === "error") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
        <AlertCircle className="size-3" />
        <span>Offline</span>
      </span>
    );
  }

  const { payload } = state;
  const isHealthy = payload.ok;
  const summaryText = isHealthy
    ? "Postgres + pgvector and AI env configured"
    : payload.env?.missing?.length
      ? `Missing env: ${payload.env.missing.join(", ")}`
      : payload.database?.error || "Database or pgvector not ready";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={
            isHealthy
              ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
              : "inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300"
          }
        >
          {isHealthy ? (
            <CheckCircle2 className="size-3" />
          ) : (
            <AlertCircle className="size-3" />
          )}
          <span className="hidden sm:inline">
            {isHealthy ? "System ready" : "Setup needed"}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{summaryText}</TooltipContent>
    </Tooltip>
  );
}
