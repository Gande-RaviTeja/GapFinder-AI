import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getEnvStatus } from "@/lib/env";
import { gradeQuestionAttempt } from "@/lib/grading";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { gradeRequestSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Grades a student's quiz answer against retrieved source passages,
 * persists the attempt, and returns feedback with clickable chunk citations.
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`quiz-grade:${getClientIp(request)}`, 40, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many grading requests. Please slow down briefly." },
      { status: 429 }
    );
  }

  const envStatus = getEnvStatus();
  if (!envStatus.configured) {
    return NextResponse.json(
      {
        error: `Missing server configuration: ${envStatus.missing.join(", ")}. Configure .env.local to grade answers.`,
      },
      { status: 503 }
    );
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = gradeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  try {
    const result = await gradeQuestionAttempt({
      ...parsed.data,
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to grade answer.";
    const status = message.includes("not found") ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
