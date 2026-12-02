import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getEnvStatus } from "@/lib/env";
import { generateQuizForDocument } from "@/lib/quiz";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { generateQuizRequestSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Generates verified, source-grounded MCQ and short-answer quiz questions.
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`quiz-gen:${getClientIp(request)}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many quiz requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const envStatus = getEnvStatus();
  if (!envStatus.configured) {
    return NextResponse.json(
      {
        error: `Missing server configuration: ${envStatus.missing.join(", ")}. Configure .env.local to generate quizzes.`,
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

  const parsed = generateQuizRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues.map((i) => i.message).join("; "),
      },
      { status: 400 }
    );
  }

  try {
    const result = await generateQuizForDocument({
      ...parsed.data,
      userId: user.id,
    });
    return NextResponse.json({
      questions: result.questions,
      generatedCount: result.questions.length,
      rejectedCount: result.rejectedCount,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to generate quiz.";
    const status = message.includes("not found") ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
