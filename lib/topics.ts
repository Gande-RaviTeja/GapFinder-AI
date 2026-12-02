import "server-only";
import { getChatModel } from "@/lib/ai";
import type { TextChunk } from "@/lib/chunking";
import {
  TOPIC_NORMALIZATION_SYSTEM_PROMPT,
  TOPIC_TAGGING_SYSTEM_PROMPT,
  buildTopicNormalizationUserPrompt,
  buildTopicTaggingUserPrompt,
} from "@/lib/prompts";
import {
  topicNormalizationSchema,
  topicTaggingBatchSchema,
} from "@/lib/schemas";
import { generateStructuredObject } from "@/lib/structured";

const TOPIC_BATCH_SIZE = 16;

/**
 * Cleans punctuation/spacing on a topic label without mangling technical acronyms.
 */
export function cleanTopicLabel(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n]+/g, " ")
    .replace(/^[•\-\s]+|[.,:;!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "General";
  return cleaned.slice(0, 60);
}

/**
 * Assigns a concise topic label to every chunk via batched `generateObject` calls,
 * then runs a canonicalization pass to merge near-duplicate topic labels.
 */
export async function assignTopicsToChunks(
  chunks: TextChunk[],
  onBatchProgress?: (completed: number, total: number) => void
): Promise<string[]> {
  if (chunks.length === 0) return [];

  const model = getChatModel();
  const rawTopics = new Array<string>(chunks.length).fill("General");
  const knownTopics: string[] = [];

  for (let start = 0; start < chunks.length; start += TOPIC_BATCH_SIZE) {
    const slice = chunks.slice(start, start + TOPIC_BATCH_SIZE);
    const batchPayload = slice.map((chunk, idx) => ({
      chunkIndex: start + idx,
      page: chunk.page,
      excerpt: chunk.content.slice(0, 480),
    }));

    const object = await generateStructuredObject({
      model,
      schema: topicTaggingBatchSchema,
      temperature: 0,
      system: TOPIC_TAGGING_SYSTEM_PROMPT,
      prompt: buildTopicTaggingUserPrompt(batchPayload, knownTopics),
    });

    for (const item of object.assignments) {
      if (item.chunkIndex >= start && item.chunkIndex < start + slice.length) {
        const cleaned = cleanTopicLabel(item.topic);
        rawTopics[item.chunkIndex] = cleaned;
        if (!knownTopics.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
          knownTopics.push(cleaned);
        }
      }
    }

    onBatchProgress?.(
      Math.min(start + slice.length, chunks.length),
      chunks.length
    );
  }

  // Case-insensitive first-pass collapse before optional LLM canonicalization.
  const caseFoldMap = new Map<string, string>();
  const distinctTopics: string[] = [];
  for (const label of rawTopics) {
    const key = label.toLowerCase();
    if (!caseFoldMap.has(key)) {
      caseFoldMap.set(key, label);
      distinctTopics.push(label);
    }
  }

  let canonicalByLower = new Map<string, string>(caseFoldMap);

  // Merge near-duplicate topic labels (e.g., "B-Trees" vs "B-Tree Indexing") when >= 2 topics exist.
  if (distinctTopics.length >= 2) {
    const object = await generateStructuredObject({
      model,
      schema: topicNormalizationSchema,
      temperature: 0,
      system: TOPIC_NORMALIZATION_SYSTEM_PROMPT,
      prompt: buildTopicNormalizationUserPrompt(distinctTopics),
    });

    const nextMap = new Map<string, string>(caseFoldMap);
    for (const merge of object.merges) {
      const rawKey = cleanTopicLabel(merge.rawTopic).toLowerCase();
      const canonical = cleanTopicLabel(merge.canonicalTopic);
      if (rawKey) {
        nextMap.set(rawKey, canonical);
      }
    }
    canonicalByLower = nextMap;
  }

  return rawTopics.map(
    (label) => canonicalByLower.get(label.toLowerCase()) ?? label
  );
}
