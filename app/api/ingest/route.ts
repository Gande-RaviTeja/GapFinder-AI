import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth";
import { chunkPages } from "@/lib/chunking";
import { chunks, documents, getDb } from "@/lib/db";
import { embedChunks } from "@/lib/embeddings";
import { getEnvStatus } from "@/lib/env";
import {
  MAX_PDF_BYTES,
  PdfValidationError,
  extractPdfPages,
} from "@/lib/pdf";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import type { IngestProgressEvent } from "@/lib/schemas";
import { assignTopicsToChunks } from "@/lib/topics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SAMPLE_PDF_TITLE = "Database Internals & Retrieval Systems — Study Guide";
const DB_INSERT_BATCH_SIZE = 50;

function formatDocumentTitle(fileName: string): string {
  return (
    fileName
      .replace(/\.pdf$/i, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Untitled Study Material"
  );
}

/**
 * Streams NDJSON ingestion progress events:
 * Parsing -> Chunking -> Embedding -> Tagging topics -> Saving -> Ready
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`ingest:${getClientIp(request)}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many upload requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const envStatus = getEnvStatus();
  if (!envStatus.configured) {
    return NextResponse.json(
      {
        error: `Missing server configuration: ${envStatus.missing.join(", ")}. Add them to .env.local and run migrations first.`,
      },
      { status: 503 }
    );
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data payload." },
      { status: 400 }
    );
  }

  const useSample = formData.get("sample") === "true";
  const uploadedFile = formData.get("file");

  let title = SAMPLE_PDF_TITLE;
  let pdfBytes: Uint8Array;

  try {
    if (useSample) {
      const samplePath = path.join(
        process.cwd(),
        "public",
        "sample",
        "study-guide.pdf"
      );
      const buffer = await readFile(samplePath);
      pdfBytes = new Uint8Array(buffer);
    } else if (uploadedFile instanceof File) {
      if (
        uploadedFile.type &&
        uploadedFile.type !== "application/pdf" &&
        !uploadedFile.name.toLowerCase().endsWith(".pdf")
      ) {
        return NextResponse.json(
          { error: "Only PDF files (.pdf) are supported." },
          { status: 400 }
        );
      }

      if (uploadedFile.size > MAX_PDF_BYTES) {
        return NextResponse.json(
          { error: "PDF exceeds the 10 MB maximum file size." },
          { status: 400 }
        );
      }

      title = formatDocumentTitle(uploadedFile.name);
      pdfBytes = new Uint8Array(await uploadedFile.arrayBuffer());
    } else {
      return NextResponse.json(
        { error: "Provide a PDF file or set sample=true." },
        { status: 400 }
      );
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to read PDF input.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: IngestProgressEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      let documentId: number | undefined;
      const db = getDb();

      try {
        // 1. Parsing
        send({
          stage: "parsing",
          message: `Parsing "${title}" page by page...`,
          progress: 12,
          documentTitle: title,
        });

        const { totalPages, pages } = await extractPdfPages(pdfBytes);

        const [createdDoc] = await db
          .insert(documents)
          .values({
            userId: user.id,
            title,
            pages: totalPages,
            status: "processing",
          })
          .returning({ id: documents.id });

        documentId = createdDoc.id;

        // 2. Chunking
        send({
          stage: "chunking",
          message: `Chunking ${totalPages} pages (~600 tokens, 15% overlap)...`,
          progress: 30,
          documentId,
          documentTitle: title,
          pages: totalPages,
        });

        const textChunks = chunkPages(pages, {
          targetTokens: 600,
          overlapRatio: 0.15,
        });

        if (textChunks.length === 0) {
          throw new PdfValidationError(
            "No usable text chunks could be created from this PDF."
          );
        }

        // 3. Embedding
        send({
          stage: "embedding",
          message: `Generating embeddings for ${textChunks.length} chunks...`,
          progress: 48,
          documentId,
          documentTitle: title,
          pages: totalPages,
          chunkCount: textChunks.length,
        });

        const vectors = await embedChunks(
          textChunks.map((c) => c.content),
          (completed, total) => {
            const pct = 48 + Math.round((completed / total) * 24);
            send({
              stage: "embedding",
              message: `Embedded ${completed}/${total} chunks...`,
              progress: pct,
              documentId,
              documentTitle: title,
              pages: totalPages,
              chunkCount: total,
            });
          }
        );

        // 4. Tagging topics
        send({
          stage: "tagging",
          message: "Tagging and merging study topics...",
          progress: 75,
          documentId,
          documentTitle: title,
          pages: totalPages,
          chunkCount: textChunks.length,
        });

        const assignedTopics = await assignTopicsToChunks(
          textChunks,
          (completed, total) => {
            const pct = 75 + Math.round((completed / total) * 15);
            send({
              stage: "tagging",
              message: `Tagged ${completed}/${total} chunks with topics...`,
              progress: pct,
              documentId,
              documentTitle: title,
              pages: totalPages,
              chunkCount: total,
            });
          }
        );

        // 5. Saving vectors + tsvector (generated column)
        send({
          stage: "saving",
          message: "Storing chunks and vector search indexes...",
          progress: 93,
          documentId,
          documentTitle: title,
          pages: totalPages,
          chunkCount: textChunks.length,
        });

        const rowsToInsert = textChunks.map((chunk, idx) => ({
          documentId: documentId!,
          content: chunk.content,
          page: chunk.page,
          topic: assignedTopics[idx] ?? "General",
          tokenCount: chunk.tokenCount,
          embedding: vectors[idx],
        }));

        for (let i = 0; i < rowsToInsert.length; i += DB_INSERT_BATCH_SIZE) {
          await db
            .insert(chunks)
            .values(rowsToInsert.slice(i, i + DB_INSERT_BATCH_SIZE));
        }

        await db
          .update(documents)
          .set({ status: "ready" })
          .where(eq(documents.id, documentId));

        const uniqueTopics = Array.from(new Set(assignedTopics)).sort();

        send({
          stage: "ready",
          message: `Ready! Indexed ${textChunks.length} chunks across ${uniqueTopics.length} topics.`,
          progress: 100,
          documentId,
          documentTitle: title,
          pages: totalPages,
          chunkCount: textChunks.length,
          topics: uniqueTopics,
        });
      } catch (error) {
        if (documentId !== undefined) {
          await db
            .update(documents)
            .set({ status: "error" })
            .where(eq(documents.id, documentId))
            .catch(() => undefined);
        }

        const message =
          error instanceof PdfValidationError
            ? error.message
            : error instanceof Error
              ? error.message
              : "Unexpected error during ingestion.";

        send({
          stage: "error",
          message,
          error: message,
          documentId,
          documentTitle: title,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
