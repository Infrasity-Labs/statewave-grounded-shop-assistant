import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SAVE_DEBOUNCE_MS = 250;

const STOPWORDS = new Set([
  "a","an","the","is","are","was","were","do","does","did","i","you","we","they",
  "it","of","to","in","on","for","and","or","what","when","how","where","which",
  "my","me","our","your","can","could","would","should","will","with","about",
  "this","that","these","those","have","has","had","be","been","if","so","up",
  "at","as","from","by","need","want","get","got"
]);

function tokenize(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

function contentHash(subject, sourceId, text) {
  return createHash("sha256").update(`${subject}::${sourceId}::${text}`).digest("hex");
}

/** Rough token estimate (words * 1.3), good enough for a demo token budget. */
function estimateTokens(text) {
  return Math.ceil((text || "").split(/\s+/).filter(Boolean).length * 1.3);
}

function scoreMemory(queryTokens, memory) {
  const memTokens = tokenize(memory.text + " " + JSON.stringify(memory.metadata || {}));
  if (queryTokens.length === 0 || memTokens.length === 0) return 0;
  const memSet = new Set(memTokens);
  let overlap = 0;
  for (const t of queryTokens) if (memSet.has(t)) overlap++;
  let score = overlap / Math.sqrt(memTokens.length);

  // Recency boost for anything carrying a timestamp (used heavily by ops:coverage-gaps).
  if (memory.metadata?.timestamp) {
    const ageMs = Date.now() - new Date(memory.metadata.timestamp).getTime();
    const ageDays = ageMs / (1000 * 60 * 60 * 24);
    score += Math.max(0, 1 - ageDays / 14) * 0.5;
  }
  // Open items should surface ahead of resolved ones in the ops feed.
  if (memory.metadata?.status === "open") score += 0.75;

  return score;
}

/**
 * StatewaveStore mirrors the real Statewave contract at demo scale:
 * createEpisode (append fact) -> compileSubject (dedupe into Memories)
 * -> getContext (retrieve + budget + citation IDs) -> resolveCitations.
 */
export class StatewaveStore {
  constructor({ persistPath } = {}) {
    this.persistPath = persistPath || null;
    this.episodes = new Map(); // id -> episode
    this.hashIndex = new Set(); // contentHash set, for idempotent ingestion
    this._saveTimer = null;
    this._dirty = false;
    this._load();
  }

  _load() {
    if (!this.persistPath || !existsSync(this.persistPath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.persistPath, "utf-8"));
      for (const ep of raw.episodes || []) {
        this.episodes.set(ep.id, ep);
        this.hashIndex.add(ep.contentHash);
      }
    } catch (err) {
      // A truncated/corrupt db.json (e.g. process killed mid-write) should not
      // take the whole server down — start from an empty store instead, and
      // say so loudly so it's not a silent data loss.
      console.warn(
        `StatewaveStore: could not read ${this.persistPath} (${err.message}). ` +
          `Starting from an empty store — delete the file or restore a backup if this is unexpected.`
      );
    }
  }

  /**
   * Writes are debounced: a burst of createEpisode calls (e.g. ingestion, or
   * several chat turns landing close together) coalesces into a single
   * writeFileSync instead of rewriting the whole store on every call.
   */
  _save() {
    if (!this.persistPath) return;
    this._dirty = true;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => this.flush(), SAVE_DEBOUNCE_MS);
    this._saveTimer.unref?.();
  }

  /** Forces any pending write out immediately — call this before process exit. */
  flush() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    if (!this.persistPath || !this._dirty) return;
    mkdirSync(dirname(this.persistPath), { recursive: true });
    writeFileSync(
      this.persistPath,
      JSON.stringify({ episodes: [...this.episodes.values()] }, null, 2)
    );
    this._dirty = false;
  }

  /**
   * Append one fact. Idempotent by content hash (subject+sourceId+text),
   * so re-running an ingestion job nightly does not duplicate unchanged rows.
   */
  createEpisode({ subject, sourceId, text, metadata = {} }) {
    const hash = contentHash(subject, sourceId, text);
    if (this.hashIndex.has(hash)) {
      return { deduped: true, id: null };
    }
    const id = `ep_${hash.slice(0, 16)}`;
    const episode = {
      id,
      subject,
      sourceId,
      text,
      metadata,
      contentHash: hash,
      createdAt: new Date().toISOString(),
    };
    this.episodes.set(id, episode);
    this.hashIndex.add(hash);
    this._save();
    return { deduped: false, id };
  }

  /**
   * Compile a Subject: episodes are grouped by sourceId and only the newest
   * episode per sourceId is kept as a "Memory" — this is what makes ingestion
   * safe to re-run: updated rows replace old facts instead of piling up.
   */
  compileSubject(subject) {
    const bySource = new Map();
    for (const ep of this.episodes.values()) {
      if (ep.subject !== subject) continue;
      const existing = bySource.get(ep.sourceId);
      if (!existing || existing.createdAt < ep.createdAt) {
        bySource.set(ep.sourceId, ep);
      }
    }
    return [...bySource.values()];
  }

  /**
   * getContext(question): retrieve the most relevant Memories across one or
   * more read Subjects, merged round-robin and deduplicated, capped at a
   * global token budget split evenly across subjects.
   */
  getContext({ readSubjects, query, globalMaxTokens = 2000 }) {
    const queryTokens = tokenize(query);
    const perSubjectBudget = Math.floor(globalMaxTokens / Math.max(1, readSubjects.length));

    const ranked = readSubjects.map((subject) => {
      const memories = this.compileSubject(subject)
        .map((m) => ({ ...m, _score: scoreMemory(queryTokens, m) }))
        .filter((m) => m._score > 0)
        .sort((a, b) => b._score - a._score);
      return { subject, memories, cursor: 0, budget: perSubjectBudget, used: 0 };
    });

    const evidence = [];
    let round = true;
    while (round) {
      round = false;
      for (const bucket of ranked) {
        if (bucket.cursor >= bucket.memories.length) continue;
        const candidate = bucket.memories[bucket.cursor];
        const cost = estimateTokens(candidate.text);
        if (bucket.used + cost > bucket.budget) {
          bucket.cursor = bucket.memories.length; // subject budget exhausted
          continue;
        }
        bucket.cursor++;
        bucket.used += cost;
        evidence.push(candidate);
        round = true;
      }
    }

    return evidence.map((m, i) => ({
      evidenceId: `S${i + 1}`,
      subject: m.subject,
      sourceId: m.sourceId,
      text: m.text,
      metadata: m.metadata,
    }));
  }

  /** Server-side only: resolve opaque evidence IDs back to real, citable sources. */
  resolveCitations(evidence, citationIds) {
    const byId = new Map(evidence.map((e) => [e.evidenceId, e]));
    return citationIds
      .filter((id) => byId.has(id))
      .map((id) => {
        const e = byId.get(id);
        return {
          evidenceId: e.evidenceId,
          subject: e.subject,
          sourceId: e.sourceId,
          label: e.metadata?.label || e.sourceId,
          snippet: e.text.slice(0, 220),
        };
      });
  }
}
