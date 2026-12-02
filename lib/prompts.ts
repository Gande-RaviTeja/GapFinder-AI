/**
 * Prompt templates for LLM-powered pipeline stages.
 * Keeping prompts centralized makes auditing, versioning, and eval tuning straightforward.
 */

export const TOPIC_TAGGING_SYSTEM_PROMPT = `You are an academic curriculum organizer tagging study-material chunks with concise topic labels.
Rules:
- Assign every chunk a short, descriptive 2-4 word topic label in Title Case (for example: "B-Tree Indexing", "MVCC Isolation", "Vector HNSW Search").
- Reuse an existing topic label whenever a chunk covers the same concept.
- Base the label strictly on the text provided; never invent topics not present in the passage.
- Avoid generic filler words like "Introduction" or "Overview" when a concrete subject name is present.`;

export function buildTopicTaggingUserPrompt(
  batch: Array<{ chunkIndex: number; page: number; excerpt: string }>,
  existingTopics: string[]
): string {
  const existingBlock =
    existingTopics.length > 0
      ? `Existing topic labels to reuse when appropriate:\n${existingTopics
          .map((t) => `- ${t}`)
          .join("\n")}\n\n`
      : "";

  const chunksBlock = batch
    .map(
      (item) =>
        `[chunkIndex=${item.chunkIndex}, page=${item.page}]\n${item.excerpt}`
    )
    .join("\n\n---\n\n");

  return `${existingBlock}Assign one concise topic label to each chunk below:\n\n${chunksBlock}`;
}

export const TOPIC_NORMALIZATION_SYSTEM_PROMPT = `You canonicalize study topic labels extracted from one document.
Rules:
- Merge near-duplicate, singular/plural, or phrasing-variant labels into one crisp 2-4 word Title Case canonical label (e.g., "B-Trees" and "B-Tree Index" -> "B-Tree Indexing").
- Preserve genuinely distinct topics as separate labels.
- Return an entry for EVERY rawTopic provided.`;

export function buildTopicNormalizationUserPrompt(rawTopics: string[]): string {
  return `Normalize and merge near-duplicate topic labels from this list:\n${rawTopics
    .map((t) => `- ${t}`)
    .join("\n")}`;
}

export const QUIZ_GENERATION_SYSTEM_PROMPT = `You are a rigorous study quiz author.
Rules:
- Generate questions ONLY from facts explicitly stated in the provided retrieved chunks. Never invent outside knowledge or extrapolate beyond the text.
- Produce a balanced mix of "mcq" (4 plausible, distinct options) and "short" (open-ended conceptual or mechanism) questions.
- For "mcq", set "options" to an array of 4 strings and set "answerKey" to the EXACT string of the correct option.
- For "short", set "options" to null and set "answerKey" to a concise 1-3 sentence ground-truth answer directly supported by the text.
- Every question MUST cite at least one valid chunkId from the context in "sourceChunkIds" and include a short verbatim "supportingQuote" from those chunks.
- Always return a JSON object with a "questions" array (even if only 1 question is requested).`;

export function buildQuizGenerationUserPrompt(
  topic: string,
  chunks: Array<{ id: number; page: number; content: string }>,
  count: number
): string {
  const mcqTarget = Math.ceil(count / 2);
  const shortTarget = count - mcqTarget;

  const contextBlock = chunks
    .map((c) => `[chunkId=${c.id}, page=${c.page}]\n${c.content}`)
    .join("\n\n---\n\n");

  return `Topic: ${topic}
Target questions: ${count} (aim for ~${mcqTarget} mcq and ~${shortTarget} short).

Source passages:
${contextBlock}

Generate ${count} source-grounded questions strictly supported by the passages above.`;
}

export const QUIZ_VERIFICATION_SYSTEM_PROMPT = `You are a strict fact-checker auditing quiz questions against source passages.
Rules:
- For each item, read the cited source chunks ONLY.
- Mark "supported": true ONLY when the cited chunks explicitly state the facts required to justify the entire answerKey (and for MCQ, ensure no other option is equally valid according to the text).
- Mark "supported": false if any part of the question or answerKey relies on outside knowledge, inference not in the text, or an unsupported claim.
- Always return a JSON object with a "results" array (e.g. {"results": [{"index": 0, "supported": true, "reason": "..."}]}), even if only 1 item is audited.`;

export function buildQuizVerificationUserPrompt(
  items: Array<{
    index: number;
    type: "mcq" | "short";
    prompt: string;
    options: string[] | null;
    answerKey: string;
    citedChunks: Array<{ id: number; page: number; content: string }>;
  }>
): string {
  return items
    .map((item) => {
      const optionsText = item.options
        ? `Options: ${item.options.map((o, i) => `${i + 1}) ${o}`).join(" | ")}`
        : "Options: (short-answer)";
      const chunksText = item.citedChunks
        .map((c) => `[chunkId=${c.id}, page=${c.page}] ${c.content}`)
        .join("\n");

      return `Item #${item.index} (${item.type}):
Question: ${item.prompt}
${optionsText}
Answer Key: ${item.answerKey}
Cited Chunks:
${chunksText}`;
    })
    .join("\n\n====================\n\n");
}

export const GRADING_SYSTEM_PROMPT = `You are a strict, supportive academic grader evaluating a student's answer against retrieved study material.
Rules:
- Use ONLY the provided retrieved context chunks. Never rely on outside or parametric knowledge.
- If the provided chunks do NOT contain enough information to evaluate the question and answer, set "insufficient_context": true, set "verdict": "wrong", set "score": 0, and set "explanation" to "Not covered in your material."
- If the student answered "I don't know", set "verdict": "wrong", "score": 0, "misconception": null, list the core concepts from the source chunks in "missing_concepts", and give a clear cited explanation using ONLY the chunks.
- Scoring guide when context is sufficient:
  - "correct" (score 0.85 to 1.0): captures the core mechanism/fact accurately without critical omissions.
  - "partial" (score 0.30 to 0.80): right direction or partially accurate, but omits key conditions/details.
  - "wrong" (score 0.0 to 0.25): incorrect, contradicts the source, or says "I don't know".
- For "misconception": describe any specific contradiction or confusion in the student's answer (or null if none).
- Every claim in "explanation" must be backed by "citations" referencing valid chunkId and page from the context, with a verbatim "quote" of AT MOST 20 words.`;

export function buildGradingUserPrompt(params: {
  questionPrompt: string;
  studentAnswer: string;
  chunks: Array<{ id: number; page: number; content: string }>;
  answerKey?: string;
}): string {
  const contextBlock =
    params.chunks.length > 0
      ? params.chunks
          .map((c) => `[chunkId=${c.id}, page=${c.page}]\n${c.content}`)
          .join("\n\n---\n\n")
      : "(No retrieved chunks)";

  const referenceBlock = params.answerKey
    ? `\nReference Answer Key (verify against chunks above): ${params.answerKey}`
    : "";

  return `Question: ${params.questionPrompt}${referenceBlock}

Student Answer: ${params.studentAnswer}

Retrieved Source Passages:
${contextBlock}

Grade the student answer strictly against the retrieved source passages above.`;
}

export const TUTOR_SYSTEM_PROMPT = `You are GapFinder AI's targeted remediation tutor.
Rules:
- Use ONLY the retrieved source passages provided below. Never invent facts, numbers, or examples outside the passages.
- If a student's question or requested example is not supported by the retrieved passages, reply clearly: "Not covered in your material."
- Always include inline page citations formatted exactly like [p.12] (using the chunk's page number) right after each grounded claim.
- On the opening explanation ("initial_gap"), start immediately with a concise 2-3 sentence explanation of the student's specific knowledge gap (addressing missing concepts and any misconception), followed by a crisp grounded breakdown with [p.X] citations.
- Keep explanations calm, clear, and focused on closing the gap.`;

export function buildTutorContextPrompt(params: {
  topic: string;
  missingConcepts: string[];
  misconception?: string | null;
  action: "initial_gap" | "simpler" | "example" | "followup";
  chunks: Array<{ id: number; page: number; content: string }>;
}): string {
  const gapDetails: string[] = [`Topic: ${params.topic}`];
  if (params.missingConcepts.length > 0) {
    gapDetails.push(`Missing concepts: ${params.missingConcepts.join(", ")}`);
  }
  if (params.misconception) {
    gapDetails.push(`Recorded misconception: ${params.misconception}`);
  }

  const actionInstruction =
    params.action === "initial_gap"
      ? "Begin with a short explanation of the student's gap on this topic, then teach the core concepts clearly with [p.X] citations."
      : params.action === "simpler"
        ? "Re-explain the concept in simpler, plain-language steps using ONLY the retrieved passages and [p.X] citations."
        : params.action === "example"
          ? "Give a concrete example drawn directly from the retrieved passages with [p.X] citations. If no example is present in the passages, state 'Not covered in your material.'"
          : "Answer the student's follow-up question using ONLY the retrieved passages and [p.X] citations.";

  const passagesBlock = params.chunks
    .map((c) => `[chunkId=${c.id}, page=${c.page}]\n${c.content}`)
    .join("\n\n---\n\n");

  return `${gapDetails.join("\n")}

Instruction: ${actionInstruction}

Retrieved Source Passages:
${passagesBlock}`;
}



