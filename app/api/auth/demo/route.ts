import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { chunks, documents, getDb, users } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const DEMO_EMAIL = "demo@gapfinder.ai";
const DEMO_NAME = "Demo Student";
const SAMPLE_TITLE = "Database Internals & Retrieval Systems — Study Guide";

/**
 * One-click demo sign-in that provisions a Demo Student account and seeds
 * a pre-indexed copy of the sample study guide if available.
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`demo-login:${getClientIp(request)}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many demo login attempts. Please wait a minute." },
      { status: 429 }
    );
  }

  if (!getDatabaseUrl()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const db = getDb();

    let [demoUser] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
      })
      .from(users)
      .where(eq(users.email, DEMO_EMAIL))
      .limit(1);

    if (!demoUser) {
      const randomPass = randomBytes(24).toString("hex");
      const [created] = await db
        .insert(users)
        .values({
          name: DEMO_NAME,
          email: DEMO_EMAIL,
          passwordHash: hashPassword(randomPass),
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
        });
      demoUser = created;
    }

    // If Demo Student has no documents yet, clone an existing ready sample guide (with vectors)
    // so the demo starts populated with zero extra embedding API calls.
    const existingDemoDocs = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.userId, demoUser.id))
      .limit(1);

    if (existingDemoDocs.length === 0) {
      const [templateDoc] = await db
        .select()
        .from(documents)
        .where(
          and(eq(documents.title, SAMPLE_TITLE), eq(documents.status, "ready"))
        )
        .orderBy(desc(documents.createdAt))
        .limit(1);

      if (templateDoc) {
        const templateChunks = await db
          .select()
          .from(chunks)
          .where(eq(chunks.documentId, templateDoc.id));

        if (templateChunks.length > 0) {
          const [clonedDoc] = await db
            .insert(documents)
            .values({
              userId: demoUser.id,
              title: templateDoc.title,
              pages: templateDoc.pages,
              status: "ready",
            })
            .returning({ id: documents.id });

          await db.insert(chunks).values(
            templateChunks.map((c) => ({
              documentId: clonedDoc.id,
              content: c.content,
              page: c.page,
              topic: c.topic,
              tokenCount: c.tokenCount,
              embedding: c.embedding,
            }))
          );
        }
      }
    }

    await setSessionCookie(demoUser, request);
    return NextResponse.json({ user: demoUser });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to start demo session.",
      },
      { status: 500 }
    );
  }
}
