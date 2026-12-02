import * as React from "react";
import { QuizWorkspace } from "@/components/quiz/quiz-workspace";
import { Skeleton } from "@/components/ui/skeleton";

export default function QuizPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-2xl space-y-4">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <QuizWorkspace />
    </React.Suspense>
  );
}
