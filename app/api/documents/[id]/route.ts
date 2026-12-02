import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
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
      .where(eq(documents.id, parsed.data))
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
