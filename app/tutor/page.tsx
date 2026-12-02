import * as React from "react";
import { TutorWorkspace } from "@/components/tutor/tutor-workspace";
import { Skeleton } from "@/components/ui/skeleton";

export default function TutorPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-3xl space-y-4">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <TutorWorkspace />
    </React.Suspense>
  );
}
