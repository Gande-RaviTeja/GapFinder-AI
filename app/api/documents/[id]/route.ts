import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { documents, getDb } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";

const idParamSchema = z.coerce.number().int().positive();

/**
 * Deletes an uploaded document and cascades to its chunks, questions, and attempts.
 */
export async function DELETE(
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
  const parsed = idParamSchema.safeParse(rawId);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid document ID." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const deleted = await db
      .delete(documents)
      .where(
        and(eq(documents.id, parsed.data), eq(documents.userId, user.id))
      )
      .returning({ id: documents.id });

    if (deleted.length === 0) {
      return NextResponse.json(
        { error: "Document not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ deleted: true, id: parsed.data });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to delete document.",
      },
      { status: 500 }
    );
  }
}
