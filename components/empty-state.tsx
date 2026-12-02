import * as React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface EmptyStateProps {
  badge?: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  secondaryNote?: string;
}

export function EmptyState({
  badge,
  icon,
  title,
  description,
  actionLabel,
  actionHref,
  secondaryNote,
}: EmptyStateProps) {
  return (
    <Card className="border-dashed bg-card/60">
      <CardContent className="flex flex-col items-center justify-center py-14 px-6 text-center">
        <div className="mb-4 flex size-12 items-center justify-center rounded-xl border border-border bg-accent text-primary shadow-xs">
          {icon}
        </div>
        {badge ? (
          <Badge variant="accent" className="mb-3">
            {badge}
          </Badge>
        ) : null}
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
        {actionLabel && actionHref ? (
          <Button asChild className="mt-6">
            <Link href={actionHref}>
              {actionLabel}
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        ) : null}
        {secondaryNote ? (
          <p className="mt-4 text-xs text-muted-foreground">{secondaryNote}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
