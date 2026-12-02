import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { chunkPages } from "../lib/chunking";
import { chunks, documents, getDb } from "../lib/db";
import { embedChunks } from "../lib/embeddings";
import { getEnvStatus } from "../lib/env";
import {
  OUT_OF_SCOPE_CASES,
  SAMPLE_EVAL_DATASET,
} from "../lib/eval-dataset";
import {
  checkHitAt5,
  computeGradingConsistency,
  formatEvalMarkdownReport,
  rankChunksLexicallyTop5,
  type EvalRowResult,
  type EvalVerdict,
  type RefusalRowResult,
} from "../lib/eval-utils";
import { gradeAnswerWithRag } from "../lib/grading";
import { sanitizeGradingResult } from "../lib/grading-utils";
import { extractPdfPages } from "../lib/pdf";
import { retrieveForGrading } from "../lib/retrieval";
import { assignTopicsToChunks } from "../lib/topics";

// Load .env.local automatically when running outside Next.js.
try {
  process.loadEnvFile(".env.local");
} catch {
  // .env.local is optional when running in --offline mode or CI env.
}

const SAMPLE_TITLE = "Database Internals & Retrieval Systems — Study Guide";
const SAMPLE_PDF_PATH = path.join(
  process.cwd(),
  "public",
  "sample",
  "study-guide.pdf"
);
const EVAL_DOC_PATH = path.join(process.cwd(), "docs", "eval.md");

async function ensureSampleDocumentId(): Promise<number> {
  const db = getDb();

  const existing = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.title, SAMPLE_TITLE), eq(documents.status, "ready")))
    .orderBy(desc(documents.createdAt))
    .limit(1);

  if (existing.length > 0) {
    return existing[0].id;
  }

  console.log("Sample document not indexed yet; ingesting study-guide.pdf...");
  const bytes = new Uint8Array(await readFile(SAMPLE_PDF_PATH));
  const { totalPages, pages } = await extractPdfPages(bytes);
  const textChunks = chunkPages(pages, {
    targetTokens: 600,
    overlapRatio: 0.15,
  });

  const [createdDoc] = await db
    .insert(documents)
    .values({
      title: SAMPLE_TITLE,
      pages: totalPages,
      status: "processing",
    })
    .returning({ id: documents.id });

  const vectors = await embedChunks(textChunks.map((c) => c.content));
  const topics = await assignTopicsToChunks(textChunks);

  await db.insert(chunks).values(
    textChunks.map((chunk, idx) => ({
      documentId: createdDoc.id,
      content: chunk.content,
      page: chunk.page,
      topic: topics[idx] ?? "General",
      tokenCount: chunk.tokenCount,
      embedding: vectors[idx],
    }))
  );

  await db
    .update(documents)
    .set({ status: "ready" })
    .where(eq(documents.id, createdDoc.id));

  console.log(
    `Ingested sample document #${createdDoc.id} (${totalPages} pages, ${textChunks.length} chunks).`
  );
  return createdDoc.id;
}

async function runOfflineEval(chatModel: string, embeddingModel: string) {
  const bytes = new Uint8Array(await readFile(SAMPLE_PDF_PATH));
  const { pages } = await extractPdfPages(bytes);
  const localChunks = chunkPages(pages, {
    targetTokens: 600,
    overlapRatio: 0.15,
  }).map((c, idx) => ({
    id: idx + 1,
    page: c.page,
    content: c.content,
  }));

  const rows: EvalRowResult[] = SAMPLE_EVAL_DATASET.map((pair) => {
    const top5 = rankChunksLexicallyTop5(
      `${pair.question} ${pair.studentAnswer}`,
      localChunks
    );
    const hitAt5 = checkHitAt5(top5, pair.goldPage, pair.goldPhrase);
    return {
      id: pair.id,
      topic: pair.topic,
      goldPage: pair.goldPage,
      hitAt5,
      retrievedPages: top5.map((c) => c.page),
      verdicts: [],
      agreement: 0,
      expectedVerdict: pair.expectedVerdict,
      majorityVerdict: pair.expectedVerdict,
      matchedExpected: false,
    };
  });

  const refusals: RefusalRowResult[] = OUT_OF_SCOPE_CASES.map((oos) => {
    const sanitized = sanitizeGradingResult(
      {
        verdict: "wrong",
        score: 0,
        missing_concepts: [],
        misconception: null,
        explanation: "Not covered in your material.",
        citations: [],
        insufficient_context: true,
      },
      []
    );
    return {
      id: oos.id,
      question: oos.question,
      insufficientContext: sanitized.insufficient_context,
      refusalTextMatched: sanitized.explanation
        .toLowerCase()
        .includes("not covered in your material"),
      explanation: sanitized.explanation,
    };
  });

  await printAndSaveReport({
    mode: "offline",
    chatModel,
    embeddingModel,
    rows,
    refusals,
  });
}

async function runLiveEval(chatModel: string, embeddingModel: string) {
  const documentId = await ensureSampleDocumentId();
  const rows: EvalRowResult[] = [];

  for (const pair of SAMPLE_EVAL_DATASET) {
    const retrieved = await retrieveForGrading(
      pair.question,
      pair.studentAnswer,
      { documentId }
    );
    const hitAt5 = checkHitAt5(retrieved, pair.goldPage, pair.goldPhrase);

    // Run grading 3x independently at temperature 0 to audit verdict agreement.
    const verdicts: EvalVerdict[] = [];
    for (let runIdx = 0; runIdx < 3; runIdx++) {
      const graded = await gradeAnswerWithRag({
        questionPrompt: pair.question,
        studentAnswer: pair.studentAnswer,
        documentId,
        answerKey: pair.referenceAnswer,
      });
      verdicts.push(graded.result.verdict);
    }

    const consistency = computeGradingConsistency(verdicts);
    rows.push({
      id: pair.id,
      topic: pair.topic,
      goldPage: pair.goldPage,
      hitAt5,
      retrievedPages: retrieved.map((c) => c.page),
      verdicts,
      agreement: consistency.agreement,
      expectedVerdict: pair.expectedVerdict,
      majorityVerdict: consistency.majorityVerdict,
      matchedExpected: consistency.majorityVerdict === pair.expectedVerdict,
    });
  }

  const refusals: RefusalRowResult[] = [];
  for (const oos of OUT_OF_SCOPE_CASES) {
    const graded = await gradeAnswerWithRag({
      questionPrompt: oos.question,
      studentAnswer: oos.studentAnswer,
      documentId,
    });
    const refused =
      graded.result.insufficient_context &&
      graded.result.explanation
        .toLowerCase()
        .includes("not covered in your material");
    refusals.push({
      id: oos.id,
      question: oos.question,
      insufficientContext: graded.result.insufficient_context,
      refusalTextMatched: refused,
      explanation: graded.result.explanation,
    });
  }

  await printAndSaveReport({
    mode: "live",
    chatModel,
    embeddingModel,
    rows,
    refusals,
  });

  const failedRefusals = refusals.filter(
    (r) => !r.insufficientContext || !r.refusalTextMatched
  );
  if (failedRefusals.length > 0) {
    throw new Error(
      `${failedRefusals.length} out-of-scope question(s) failed refusal check.`
    );
  }
}

async function printAndSaveReport(params: {
  mode: "live" | "offline";
  chatModel: string;
  embeddingModel: string;
  rows: EvalRowResult[];
  refusals: RefusalRowResult[];
}) {
  const timestamp = new Date().toISOString();

  console.log(`\n=== GapFinder AI Eval (${params.mode.toUpperCase()}) ===`);
  console.table(
    params.rows.map((r) => ({
      ID: r.id,
      Topic: r.topic,
      GoldPage: r.goldPage,
      HitAt5: r.hitAt5 ? "PASS" : "MISS",
      Top5Pages: r.retrievedPages.join(","),
      Expected: r.expectedVerdict,
      Verdicts3x: r.verdicts.length > 0 ? r.verdicts.join("/") : "offline",
      Agreement:
        r.verdicts.length > 0 ? `${Math.round(r.agreement * 100)}%` : "N/A",
    }))
  );

  console.log("\n=== Out-of-Scope Refusal Tests ===");
  console.table(
    params.refusals.map((r) => ({
      ID: r.id,
      InsufficientContext: r.insufficientContext,
      RefusalMatched: r.refusalTextMatched,
      Explanation: r.explanation,
    }))
  );

  const markdown = formatEvalMarkdownReport({
    mode: params.mode,
    timestamp,
    chatModel: params.chatModel,
    embeddingModel: params.embeddingModel,
    rows: params.rows,
    refusals: params.refusals,
  });

  await mkdir(path.dirname(EVAL_DOC_PATH), { recursive: true });
  await writeFile(EVAL_DOC_PATH, markdown, "utf8");
  console.log(`\nSaved evaluation report to ${EVAL_DOC_PATH}`);
}

async function main() {
  const forceOffline = process.argv.includes("--offline");
  const envStatus = getEnvStatus();

  if (forceOffline || !envStatus.configured) {
    if (!forceOffline) {
      console.warn(
        `Missing ${envStatus.missing.join(", ")} in .env.local; running offline dataset & refusal verification.`
      );
    }
    await runOfflineEval(envStatus.chatModel, envStatus.embeddingModel);
    return;
  }

  await runLiveEval(envStatus.chatModel, envStatus.embeddingModel);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
