export interface AttemptGapRow {
  documentId: number;
  documentTitle: string;
  topic: string;
  score: number;
  verdict: "correct" | "partial" | "wrong";
  missingConcepts: string[];
  misconception: string | null;
  createdAt: Date;
}

export interface TopicGapSummary {
  topic: string;
  documentId: number;
  documentTitle: string;
  masteryPct: number;
  attemptsCount: number;
  correctCount: number;
  partialCount: number;
  wrongCount: number;
  topMissingConcepts: string[];
  latestMisconception: string | null;
  lastAttemptAt: string;
}

export interface GapMapSummary {
  overallMasteryPct: number;
  totalAttempts: number;
  topicCount: number;
  weakTopicCount: number;
}

const INDEX_DECAY_BASE = 0.75;
const AGE_HALF_LIFE_DAYS = 14;
const WEAK_MASTERY_THRESHOLD = 70;

/**
 * Computes recency-weighted mastery per topic (ranked weakest-first).
 *
 * Why combine index decay (0.75^i) and age decay (0.5^(ageDays/14)):
 * Within a single study session, attempts occur minutes apart so pure calendar-day decay
 * weights an initial miss almost equally with a post-remediation pass. Index decay rewards
 * immediate improvement on the latest attempt, while 14-day half-life discounts stale history.
 */
export function computeTopicGapSummaries(
  rows: AttemptGapRow[],
  now: Date = new Date()
): { summary: GapMapSummary; topics: TopicGapSummary[] } {
  if (rows.length === 0) {
    return {
      summary: {
        overallMasteryPct: 0,
        totalAttempts: 0,
        topicCount: 0,
        weakTopicCount: 0,
      },
      topics: [],
    };
  }

  // Group by (documentId, topic) so identical topic names across different PDFs stay distinct.
  const groups = new Map<string, AttemptGapRow[]>();
  for (const row of rows) {
    const key = `${row.documentId}::${row.topic}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const topics: TopicGapSummary[] = [];

  for (const groupRows of groups.values()) {
    // Sort newest-first so index 0 is the latest attempt.
    const sorted = [...groupRows].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );

    let weightedScoreSum = 0;
    let weightSum = 0;
    let correctCount = 0;
    let partialCount = 0;
    let wrongCount = 0;

    const conceptWeights = new Map<
      string,
      { label: string; weight: number }
    >();
    let latestMisconception: string | null = null;

    sorted.forEach((attempt, idx) => {
      const ageDays = Math.max(
        0,
        (now.getTime() - attempt.createdAt.getTime()) / (1000 * 60 * 60 * 24)
      );
      const weight =
        Math.pow(INDEX_DECAY_BASE, idx) *
        Math.pow(0.5, ageDays / AGE_HALF_LIFE_DAYS);

      weightedScoreSum += Math.max(0, Math.min(1, attempt.score)) * weight;
      weightSum += weight;

      if (attempt.verdict === "correct") correctCount += 1;
      else if (attempt.verdict === "partial") partialCount += 1;
      else wrongCount += 1;

      if (!latestMisconception && attempt.misconception?.trim()) {
        latestMisconception = attempt.misconception.trim();
      }

      for (const concept of attempt.missingConcepts) {
        const cleaned = concept.trim();
        if (!cleaned) continue;
        const lower = cleaned.toLowerCase();
        const prev = conceptWeights.get(lower);
        conceptWeights.set(lower, {
          label: prev?.label ?? cleaned,
          weight: (prev?.weight ?? 0) + weight,
        });
      }
    });

    const masteryPct =
      weightSum > 0 ? Math.round((weightedScoreSum / weightSum) * 100) : 0;

    const topMissingConcepts = Array.from(conceptWeights.values())
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 4)
      .map((entry) => entry.label);

    const newest = sorted[0];
    topics.push({
      topic: newest.topic,
      documentId: newest.documentId,
      documentTitle: newest.documentTitle,
      masteryPct,
      attemptsCount: sorted.length,
      correctCount,
      partialCount,
      wrongCount,
      topMissingConcepts,
      latestMisconception,
      lastAttemptAt: newest.createdAt.toISOString(),
    });
  }

  // Rank weakest-first for immediate study prioritization.
  topics.sort((a, b) => {
    if (a.masteryPct !== b.masteryPct) return a.masteryPct - b.masteryPct;
    if (b.attemptsCount !== a.attemptsCount) {
      return b.attemptsCount - a.attemptsCount;
    }
    return a.topic.localeCompare(b.topic);
  });

  const overallMasteryPct = Math.round(
    topics.reduce((sum, t) => sum + t.masteryPct, 0) / topics.length
  );
  const weakTopicCount = topics.filter(
    (t) => t.masteryPct < WEAK_MASTERY_THRESHOLD
  ).length;

  return {
    summary: {
      overallMasteryPct,
      totalAttempts: rows.length,
      topicCount: topics.length,
      weakTopicCount,
    },
    topics,
  };
}
