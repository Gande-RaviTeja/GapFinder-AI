import { NextResponse } from "next/server";
import { streamText } from "ai";
import { getChatModel } from "@/lib/ai";
import { getEnvStatus } from "@/lib/env";
import { getGapMapData } from "@/lib/gaps";
import { TUTOR_SYSTEM_PROMPT, buildTutorContextPrompt } from "@/lib/prompts";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { retrieveForTopic } from "@/lib/retrieval";
import { tutorChatRequestSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Streaming remediation tutor grounded strictly in `retrieveForTopic` passages.
 * Refuses out-of-scope requests with "Not covered in your material."
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`tutor:${getClientIp(request)}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many tutor requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const envStatus = getEnvStatus();
  if (!envStatus.configured) {
    return NextResponse.json(
      {
        error: `Missing server configuration: ${envStatus.missing.join(", ")}. Configure .env.local to use the Tutor.`,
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

  const parsed = tutorChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const { topic, documentId, action, messages } = parsed.data;
  let { missingConcepts, misconception } = parsed.data;

  try {
    // Hydrate gap context from Gap Map when not explicitly provided.
    if (missingConcepts.length === 0 && !misconception) {
      const gapData = await getGapMapData(documentId);
      const match = gapData.topics.find(
        (t) =>
          t.topic.toLowerCase() === topic.toLowerCase() &&
          (documentId === undefined || t.documentId === documentId)
      );
      if (match) {
        missingConcepts = match.topMissingConcepts;
        misconception = match.latestMisconception;
      }
    }

    const latestUserMsg =
      [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

    const retrievalTerms = [...missingConcepts];
    if (latestUserMsg && action === "followup") {
      retrievalTerms.push(latestUserMsg);
    }

    const chunks = await retrieveForTopic(topic, retrievalTerms, {
      documentId,
    });

    if (chunks.length === 0) {
      return new Response("Not covered in your material.", {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    const contextPrompt = buildTutorContextPrompt({
      topic,
      missingConcepts,
      misconception,
      action,
      chunks: chunks.map((c) => ({
        id: c.id,
        page: c.page,
        content: c.content,
      })),
    });

    const conversationMessages =
      messages.length > 0
        ? messages
        : [
            {
              role: "user" as const,
              content:
                action === "initial_gap"
                  ? `Explain my gap in "${topic}" using our study material with page citations.`
                  : action === "simpler"
                    ? `Explain "${topic}" more simply.`
                    : `Give a concrete example of "${topic}" from the material.`,
            },
          ];

    const result = streamText({
      model: getChatModel(),
      temperature: 0.2,
      system: `${TUTOR_SYSTEM_PROMPT}\n\n${contextPrompt}`,
      messages: conversationMessages,
    });

    return result.toTextStreamResponse();
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to stream tutor response.",
      },
      { status: 500 }
    );
  }
}
