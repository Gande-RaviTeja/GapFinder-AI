import * as React from "react";
import { AuthForm } from "@/components/auth/auth-form";
import { Skeleton } from "@/components/ui/skeleton";

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-4">
          <Skeleton className="h-96 w-full max-w-md rounded-xl" />
        </div>
      }
    >
      <AuthForm initialMode="login" />
    </React.Suspense>
  );
}
