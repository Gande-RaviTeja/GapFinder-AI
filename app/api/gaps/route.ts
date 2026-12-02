import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDatabaseUrl } from "@/lib/env";
import { getGapMapData } from "@/lib/gaps";

export const dynamic = "force-dynamic";

const documentIdQuerySchema = z.coerce.number().int().positive();

/**
 * Returns recency-weighted topic mastery metrics ranked weakest-first.
 */
export async function GET(request: Request) {
  if (!getDatabaseUrl()) {
    return NextResponse.json({
      dbConfigured: false,
      documents: [],
      summary: {
        overallMasteryPct: 0,
        totalAttempts: 0,
        topicCount: 0,
        weakTopicCount: 0,
      },
      topics: [],
    });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawDocId = searchParams.get("documentId");

  let documentId: number | undefined;
  if (rawDocId) {
    const parsed = documentIdQuerySchema.safeParse(rawDocId);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid documentId query parameter." },
        { status: 400 }
      );
    }
    documentId = parsed.data;
  }

  try {
    const data = await getGapMapData(documentId, user.id);
    return NextResponse.json({
      dbConfigured: true,
      ...data,
    });
  } catch (error) {
    return NextResponse.json(
      {
        dbConfigured: true,
        error:
          error instanceof Error ? error.message : "Failed to load gap map.",
      },
      { status: 500 }
    );
  }
}
