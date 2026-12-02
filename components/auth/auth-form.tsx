"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  GraduationCap,
  Loader2,
  Lock,
  Mail,
  Sparkles,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ThemeToggle } from "@/components/theme-toggle";

export function AuthForm({
  initialMode = "login",
  nextPath = "/",
}: {
  initialMode?: "login" | "signup";
  nextPath?: string;
}) {
  const router = useRouter();
  const safeNext =
    nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
      ? nextPath
      : "/";

  const [mode, setMode] = React.useState<"login" | "signup">(initialMode);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [demoLoading, setDemoLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleDemoLogin = async () => {
    if (submitting || demoLoading) return;
    setDemoLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      const data = (await res.json().catch(() => null)) as {
        user?: { name: string };
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(
          data?.error ||
            `Demo login failed (HTTP ${res.status}). Restart the dev server if you recently pulled updates.`
        );
      }

      toast.success("Signed in as Demo Student!");
      router.replace(safeNext);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not start demo session.";
      setError(message);
      toast.error(message);
    } finally {
      setDemoLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const endpoint =
      mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
    const payload =
      mode === "signup"
        ? { name: name.trim(), email: email.trim(), password }
        : { email: email.trim(), password };

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => null)) as {
        user?: { name: string };
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(
          data?.error ||
            `Authentication failed (HTTP ${res.status}). Please ensure the server was restarted after updating .env.local.`
        );
      }

      toast.success(
        mode === "signup"
          ? `Welcome to GapFinder AI, ${data?.user?.name ?? ""}!`
          : `Welcome back, ${data?.user?.name ?? ""}!`
      );
      router.replace(safeNext);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not sign in.";
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <GraduationCap className="size-5" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            GapFinder AI
          </h1>
          <p className="text-sm text-muted-foreground">
            Source-grounded quizzes, gap maps, and cited tutoring from your PDFs.
          </p>
        </div>

        <Card>
          <CardHeader className="space-y-4 pb-3">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  mode === "login"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                }}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  mode === "signup"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Create Account
              </button>
            </div>

            <div>
              <CardTitle className="text-base">
                {mode === "login"
                  ? "Sign in to your study studio"
                  : "Create your student account"}
              </CardTitle>
              <CardDescription className="mt-1 text-xs">
                {mode === "login"
                  ? "Access your uploaded PDFs, quiz history, and gap map."
                  : "Your uploaded notes, quizzes, and gap map stay private to your account."}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "signup" ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-name"
                    className="text-xs font-medium text-foreground"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Chen"
                      className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="text-xs font-medium text-foreground"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="student@university.edu"
                    className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="text-xs font-medium text-foreground"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={
                      mode === "signup" ? "new-password" : "current-password"
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                className="w-full"
                disabled={submitting || demoLoading}
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {mode === "signup" ? "Creating account..." : "Signing in..."}
                  </>
                ) : (
                  <>
                    {mode === "signup" ? "Create Account" : "Sign In"}
                    <ArrowRight className="size-4" />
                  </>
                )}
              </Button>
            </form>

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-[11px] uppercase">
                <span className="bg-card px-2 text-muted-foreground">
                  Quick demo access
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={submitting || demoLoading}
              onClick={() => void handleDemoLogin()}
            >
              {demoLoading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Launching demo workspace...
                </>
              ) : (
                <>
                  <Sparkles className="size-4 text-primary" />
                  Continue as Demo Student
                </>
              )}
            </Button>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              One-click demo account with a pre-loaded sample study guide.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
