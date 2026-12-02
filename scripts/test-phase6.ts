import assert from "node:assert/strict";
import { computeTopicGapSummaries } from "../lib/gaps-utils";

function run() {
  const now = new Date("2026-12-02T12:00:00Z");
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000);
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400 * 1000);

  const { summary, topics } = computeTopicGapSummaries(
    [
      // Topic A: older wrong attempt, recent correct attempt -> recency decay yields high mastery (> 50%)
      {
        documentId: 1,
        documentTitle: "Database Internals",
        topic: "HNSW Search",
        score: 0.0,
        verdict: "wrong",
        missingConcepts: ["efSearch beam width"],
        misconception: "Thought HNSW scans all vectors linearly",
        createdAt: daysAgo(7),
      },
      {
        documentId: 1,
        documentTitle: "Database Internals",
        topic: "HNSW Search",
        score: 1.0,
        verdict: "correct",
        missingConcepts: [],
        misconception: null,
        createdAt: hoursAgo(1),
      },
      // Topic B: consistently weak recent attempts -> ranked #1 weakest
      {
        documentId: 1,
        documentTitle: "Database Internals",
        topic: "MVCC Isolation",
        score: 0.2,
        verdict: "wrong",
        missingConcepts: ["write skew", "SSI rw-antidependencies"],
        misconception: "Assumed Snapshot Isolation is serializable",
        createdAt: hoursAgo(2),
      },
      {
        documentId: 1,
        documentTitle: "Database Internals",
        topic: "MVCC Isolation",
        score: 0.4,
        verdict: "partial",
        missingConcepts: ["write skew"],
        misconception: null,
        createdAt: hoursAgo(4),
      },
    ],
    now
  );

  assert.equal(summary.totalAttempts, 4);
  assert.equal(summary.topicCount, 2);
  assert.equal(topics.length, 2);

  // Weakest-first: MVCC Isolation must appear before HNSW Search
  assert.equal(topics[0].topic, "MVCC Isolation");
  assert.equal(topics[1].topic, "HNSW Search");

  // Recency decay check: HNSW Search should be well above simple 50% average
  assert.ok(
    topics[1].masteryPct > 60,
    `Expected recency-boosted HNSW mastery > 60%, got ${topics[1].masteryPct}%`
  );

  // Most frequent/recent missing concept ranks first
  assert.equal(topics[0].topMissingConcepts[0], "write skew");
  assert.equal(
    topics[0].latestMisconception,
    "Assumed Snapshot Isolation is serializable"
  );

  console.log(
    `Phase 6 unit checks passed: ranked weakest-first (${topics[0].topic} ${topics[0].masteryPct}% -> ${topics[1].topic} ${topics[1].masteryPct}%).`
  );
}

run();
