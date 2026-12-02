export interface PageText {
  page: number;
  text: string;
}

export interface TextChunk {
  content: string;
  page: number;
  tokenCount: number;
}

export interface ChunkingOptions {
  targetTokens?: number;
  overlapRatio?: number;
}

const DEFAULT_TARGET_TOKENS = 600;
const DEFAULT_OVERLAP_RATIO = 0.15;

/**
 * Fast, deterministic token approximation (~4 characters per token for English prose).
 * Avoids bundling heavy WASM tokenizers in Vercel serverless routes while staying close
 * to OpenAI cl100k_base/o200k_base counts for chunk sizing and DB metadata.
 */
export function estimateTokenCount(text: string): number {
  const normalized = text.trim();
  if (!normalized) return 0;
  return Math.max(1, Math.ceil(normalized.length / 4));
}

/**
 * Recursively breaks a block of text into pieces no larger than `maxTokens`,
 * preferring paragraph -> line -> sentence -> word boundaries.
 */
function recursiveSplit(text: string, maxTokens: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (estimateTokenCount(trimmed) <= maxTokens) {
    return [trimmed];
  }

  const separators: Array<string | RegExp> = [
    /\n{2,}/,
    /\n/,
    /(?<=[.!?])\s+/,
    /\s+/,
  ];

  for (const separator of separators) {
    const parts = trimmed
      .split(separator)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length > 1) {
      const result: string[] = [];
      let buffer = "";

      for (const part of parts) {
        if (estimateTokenCount(part) > maxTokens) {
          if (buffer) {
            result.push(buffer);
            buffer = "";
          }
          result.push(...recursiveSplit(part, maxTokens));
          continue;
        }

        const candidate = buffer ? `${buffer} ${part}` : part;
        if (estimateTokenCount(candidate) <= maxTokens) {
          buffer = candidate;
        } else {
          if (buffer) result.push(buffer);
          buffer = part;
        }
      }

      if (buffer) result.push(buffer);
      return result;
    }
  }

  // Last-resort character split when a single continuous token exceeds maxTokens.
  const maxChars = Math.max(100, maxTokens * 4);
  const slices: string[] = [];
  for (let i = 0; i < trimmed.length; i += maxChars) {
    slices.push(trimmed.slice(i, i + maxChars));
  }
  return slices;
}

/**
 * Extracts a trailing overlap slice (~overlapTokens) aligned to word boundaries
 * so context continuity is preserved across adjacent chunks on the same page.
 */
function takeTrailingOverlap(text: string, overlapTokens: number): string {
  if (overlapTokens <= 0) return "";
  const words = text.trim().split(/\s+/);
  if (words.length <= 1) return "";

  const collected: string[] = [];
  let chars = 0;
  const maxChars = overlapTokens * 4;

  for (let i = words.length - 1; i >= 0; i--) {
    const word = words[i];
    const nextChars = chars + word.length + (collected.length > 0 ? 1 : 0);
    if (nextChars > maxChars && collected.length > 0) {
      break;
    }
    collected.unshift(word);
    chars = nextChars;
  }

  // Avoid repeating the entire previous chunk if the chunk was short.
  if (collected.length >= words.length) {
    return "";
  }

  return collected.join(" ");
}

/**
 * Splits per-page PDF text into ~600-token chunks with ~15% overlap.
 * Chunks never cross page boundaries so every chunk maps cleanly to an exact PDF page.
 */
export function chunkPages(
  pages: PageText[],
  options: ChunkingOptions = {}
): TextChunk[] {
  const targetTokens = options.targetTokens ?? DEFAULT_TARGET_TOKENS;
  const overlapRatio = options.overlapRatio ?? DEFAULT_OVERLAP_RATIO;
  const overlapTokens = Math.round(targetTokens * overlapRatio);

  const chunks: TextChunk[] = [];

  for (const pageEntry of pages) {
    const cleaned = pageEntry.text.replace(/\r\n/g, "\n").trim();
    if (!cleaned) continue;

    // Split on paragraph boundaries first, keeping atomic units <= targetTokens.
    const paragraphs = cleaned
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const units: string[] = [];
    for (const para of paragraphs) {
      units.push(...recursiveSplit(para, targetTokens));
    }

    let current = "";

    const flushCurrent = () => {
      const normalized = current.trim();
      if (!normalized) return;
      chunks.push({
        content: normalized,
        page: pageEntry.page,
        tokenCount: estimateTokenCount(normalized),
      });
    };

    for (const unit of units) {
      if (!current) {
        current = unit;
        continue;
      }

      const candidate = `${current}\n\n${unit}`;
      if (estimateTokenCount(candidate) <= targetTokens) {
        current = candidate;
      } else {
        flushCurrent();
        const overlap = takeTrailingOverlap(current, overlapTokens);
        const withOverlap = overlap ? `${overlap}\n\n${unit}` : unit;
        if (estimateTokenCount(withOverlap) <= targetTokens) {
          current = withOverlap;
        } else {
          // If overlap + unit exceeds target, keep unit clean without overflowing.
          current = unit;
        }
      }
    }

    flushCurrent();
  }

  return chunks;
}
