import { test } from "node:test";
import assert from "node:assert/strict";
import { StatewaveStore } from "../src/index.js";

test("createEpisode dedupes identical subject+sourceId+text", () => {
  const store = new StatewaveStore();
  const first = store.createEpisode({ subject: "shop:products", sourceId: "P1", text: "hosta" });
  const second = store.createEpisode({ subject: "shop:products", sourceId: "P1", text: "hosta" });
  assert.equal(first.deduped, false);
  assert.equal(second.deduped, true);
  assert.equal(store.compileSubject("shop:products").length, 1);
});

test("createEpisode does not dedupe when text changes", () => {
  const store = new StatewaveStore();
  store.createEpisode({ subject: "shop:products", sourceId: "P1", text: "hosta v1" });
  const second = store.createEpisode({ subject: "shop:products", sourceId: "P1", text: "hosta v2" });
  assert.equal(second.deduped, false);
});

test("compileSubject keeps only the newest episode per sourceId", async () => {
  const store = new StatewaveStore();
  store.createEpisode({ subject: "ops:coverage-gaps", sourceId: "gap_1", text: "open", metadata: { status: "open" } });
  await new Promise((r) => setTimeout(r, 5));
  store.createEpisode({ subject: "ops:coverage-gaps", sourceId: "gap_1", text: "resolved", metadata: { status: "resolved" } });

  const compiled = store.compileSubject("ops:coverage-gaps");
  assert.equal(compiled.length, 1);
  assert.equal(compiled[0].metadata.status, "resolved");
});

test("getContext returns evidence with sequential ids and only from requested subjects", () => {
  const store = new StatewaveStore();
  store.createEpisode({ subject: "shop:products", sourceId: "P1", text: "Hosta likes full shade and moist soil." });
  store.createEpisode({ subject: "faq:service", sourceId: "F1", text: "We ship within 5 days." });

  const evidence = store.getContext({ readSubjects: ["shop:products"], query: "shade plants" });
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].evidenceId, "S1");
  assert.equal(evidence[0].subject, "shop:products");
});

test("getContext respects globalMaxTokens budget", () => {
  const store = new StatewaveStore();
  const longText = "shade ".repeat(500);
  store.createEpisode({ subject: "shop:products", sourceId: "P1", text: longText });
  store.createEpisode({ subject: "shop:products", sourceId: "P2", text: longText });

  const evidence = store.getContext({ readSubjects: ["shop:products"], query: "shade", globalMaxTokens: 50 });
  assert.ok(evidence.length <= 1, "should stop pulling more evidence once the budget is exhausted");
});

test("resolveCitations drops ids that were not in the retrieved evidence", () => {
  const store = new StatewaveStore();
  store.createEpisode({ subject: "shop:products", sourceId: "P1", text: "Hosta likes shade." });
  const evidence = store.getContext({ readSubjects: ["shop:products"], query: "shade" });

  const resolved = store.resolveCitations(evidence, ["S1", "S99"]);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].sourceId, "P1");
});
