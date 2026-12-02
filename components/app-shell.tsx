"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  ClipboardCheck,
  GraduationCap,
  LogOut,
  Menu,
  MessageSquareQuote,
  Target,
} from "lucide-react";
import { MotionConfig, motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeToggle } from "@/components/theme-toggle";
import { HealthBadge } from "@/components/health-badge";
import { RetrievalDebugPanel } from "@/components/retrieval/retrieval-debug-panel";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: "Library",
    href: "/",
    icon: BookOpen,
    description: "Upload notes, slides, and textbook PDFs",
  },
  {
    label: "Quiz",
    href: "/quiz",
    icon: ClipboardCheck,
    description: "Source-grounded practice questions",
  },
  {
    label: "Gap Map",
    href: "/gaps",
    icon: Target,
    description: "Topic mastery & weak concept breakdown",
  },
  {
    label: "Tutor",
    href: "/tutor",
    icon: MessageSquareQuote,
    description: "Targeted re-teaching with citations",
  },
];

function getRouteMeta(pathname: string): NavItem {
  return (
    NAV_ITEMS.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
    ) ?? NAV_ITEMS[0]
  );
}

function SidebarContent({
  pathname,
  user,
  onSignOut,
  onNavigate,
}: {
  pathname: string;
  user: { name: string; email: string } | null;
  onSignOut: () => void;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex h-full flex-col justify-between py-5 px-3">
      <div className="space-y-6">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2.5 px-2.5 py-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <GraduationCap className="size-4" />
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-semibold tracking-tight text-foreground">
              GapFinder AI
            </span>
            <span className="text-[11px] text-muted-foreground">
              RAG Study Studio
            </span>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0 transition-colors",
                    isActive
                      ? "text-primary"
                      : "text-muted-foreground group-hover:text-foreground"
                  )}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3">
        <div className="rounded-xl border border-border/80 bg-muted/40 p-3.5 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Grounded in your PDFs</p>
          <p className="mt-1 leading-relaxed">
            Every question, verdict, and explanation cites exact pages from your
            uploaded study materials.
          </p>
        </div>

        {user ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {user.email}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              title="Sign out"
              onClick={onSignOut}
              className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [user, setUser] = React.useState<{ name: string; email: string } | null>(
    null
  );
  const isAuthRoute =
    pathname.startsWith("/login") || pathname.startsWith("/signup");
  const currentMeta = getRouteMeta(pathname);

  React.useEffect(() => {
    if (isAuthRoute) return;
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { user?: { name: string; email: string } | null }) => {
        if (active) setUser(data.user ?? null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isAuthRoute, pathname]);

  const handleSignOut = React.useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
    setMobileOpen(false);
    router.replace("/login");
    router.refresh();
  }, [router]);

  if (isAuthRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={250}>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 py-2 focus:text-xs focus:font-medium focus:text-primary-foreground focus:shadow-md"
        >
          Skip to main content
        </a>
        <div className="flex min-h-screen bg-background text-foreground">
        {/* Desktop fixed sidebar */}
        <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col border-r border-border bg-card/70">
          <SidebarContent
            pathname={pathname}
            user={user}
            onSignOut={() => void handleSignOut()}
          />
        </aside>

        {/* Main content area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              {/* Mobile drawer trigger */}
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="md:hidden"
                    aria-label="Open navigation menu"
                  >
                    <Menu className="size-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="p-0 w-72">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Navigation</SheetTitle>
                  </SheetHeader>
                  <SidebarContent
                    pathname={pathname}
                    user={user}
                    onSignOut={() => void handleSignOut()}
                    onNavigate={() => setMobileOpen(false)}
                  />
                </SheetContent>
              </Sheet>

              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold tracking-tight sm:text-base">
                  {currentMeta.label}
                </h1>
                <p className="hidden truncate text-xs text-muted-foreground sm:block">
                  {currentMeta.description}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {process.env.NODE_ENV !== "production" ? (
                <RetrievalDebugPanel />
              ) : null}
              <HealthBadge />
              <ThemeToggle />
            </div>
          </header>

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8"
          >
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="mx-auto w-full max-w-5xl"
            >
              {children}
            </motion.div>
          </main>
        </div>
      </div>
    </TooltipProvider>
    </MotionConfig>
  );
}
