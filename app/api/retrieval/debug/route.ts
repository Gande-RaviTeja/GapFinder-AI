import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnvStatus } from "@/lib/env";
import {
  retrieveForGrading,
  retrieveForQuestionGen,
  retrieveForTopic,
} from "@/lib/retrieval";

export const dynamic = "force-dynamic";

const debugRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("question_gen"),
    topic: z.string().min(1, "Topic is required"),
    documentId: z.number().int().positive().optional(),
  }),
  z.object({
    mode: z.literal("grading"),
    question: z.string().min(1, "Question is required"),
    answer: z.string().default(""),
    documentId: z.number().int().positive().optional(),
  }),
  z.object({
    mode: z.literal("topic"),
    topic: z.string().min(1, "Topic is required"),
    missingConcepts: z.array(z.string()).default([]),
    documentId: z.number().int().positive().optional(),
  }),
]);

/**
 * Dev-only retrieval inspection endpoint for inspecting top-5 hybrid RRF chunks,
 * page numbers, and vector/FTS scores during development.
 */
export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const envStatus = getEnvStatus();
  if (!envStatus.configured) {
    return NextResponse.json(
      {
        error: `Missing server configuration: ${envStatus.missing.join(", ")}. Configure .env.local to test live retrieval.`,
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = debugRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues.map((i) => i.message).join("; "),
      },
      { status: 400 }
    );
  }

  const startedAt = performance.now();

  try {
    const payload = parsed.data;
    const chunks =
      payload.mode === "question_gen"
        ? await retrieveForQuestionGen(payload.topic, {
            documentId: payload.documentId,
          })
        : payload.mode === "grading"
          ? await retrieveForGrading(payload.question, payload.answer, {
              documentId: payload.documentId,
            })
          : await retrieveForTopic(payload.topic, payload.missingConcepts, {
              documentId: payload.documentId,
            });

    const durationMs = Math.round(performance.now() - startedAt);
    return NextResponse.json({
      mode: payload.mode,
      durationMs,
      chunks,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Retrieval query failed.",
      },
      { status: 500 }
    );
  }
}
