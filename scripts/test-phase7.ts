import assert from "node:assert/strict";
import { allocateWeakTopicBudgets } from "../lib/quiz-validation";

function run() {
  const topics = ["B-Tree Indexing", "MVCC Isolation", "HNSW Search"];
  const masteryMap = new Map<string, number>([
    ["B-Tree Indexing", 90], // strong -> weight 10
    ["MVCC Isolation", 20], // weakest -> weight 80
    ["HNSW Search", 50], // moderate -> weight 50
  ]);

  const budgets = allocateWeakTopicBudgets(topics, masteryMap, 8);
  const total = budgets.reduce((sum, b) => sum + b.count, 0);
  assert.equal(total, 8, "Allocated question budgets must sum to 8");

  const mvcc = budgets.find((b) => b.topic === "MVCC Isolation")?.count ?? 0;
  const hnsw = budgets.find((b) => b.topic === "HNSW Search")?.count ?? 0;
  const btree = budgets.find((b) => b.topic === "B-Tree Indexing")?.count ?? 0;

  assert.ok(
    mvcc > btree && mvcc >= hnsw,
    `Expected weakest topic MVCC (${mvcc}) > B-Tree (${btree}) and >= HNSW (${hnsw})`
  );

  // Single topic edge case
  const single = allocateWeakTopicBudgets(["MVCC Isolation"], masteryMap, 6);
  assert.deepEqual(single, [{ topic: "MVCC Isolation", count: 6 }]);

  console.log(
    `Phase 7 unit checks passed: weak-topic allocation = MVCC(${mvcc}), HNSW(${hnsw}), B-Tree(${btree}).`
  );
}

run();
