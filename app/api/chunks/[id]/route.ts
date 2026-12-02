import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { chunks, documents, getDb } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";

const chunkIdSchema = z.coerce.number().int().positive();

/**
 * Fetches a single source chunk by ID for the source citation drawer.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!getDatabaseUrl()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  const parsed = chunkIdSchema.safeParse(rawId);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chunk ID." }, { status: 400 });
  }

  try {
    const db = getDb();
    const [chunk] = await db
      .select({
        id: chunks.id,
        documentId: chunks.documentId,
        page: chunks.page,
        topic: chunks.topic,
        content: chunks.content,
      })
      .from(chunks)
      .innerJoin(documents, eq(chunks.documentId, documents.id))
      .where(and(eq(chunks.id, parsed.data), eq(documents.userId, user.id)))
      .limit(1);

    if (!chunk) {
      return NextResponse.json({ error: "Chunk not found." }, { status: 404 });
    }

    return NextResponse.json({ chunk });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to load chunk.",
      },
      { status: 500 }
    );
  }
}
