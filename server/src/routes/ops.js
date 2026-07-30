import { Router } from "express";
import { createStatewaveChatAdapter } from "chat-core";
import { store } from "../store.js";
import { completionFn } from "../completion.js";
import { validateChatRequest } from "../validate.js";
import { createSessionStore } from "../sessionStore.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { opsAuth } from "../middleware/opsAuth.js";

const router = Router();

const opsAdapter = createStatewaveChatAdapter({
  store,
  completionFn,
  persona:
    "an internal assistant for the GreenHaven content/QA team, helping them find and close gaps in the storefront assistant's knowledge base",
});

const sessions = createSessionStore();
const limiter = rateLimit({ windowMs: 60_000, max: 30 });
const requireOpsAuth = opsAuth();

router.use("/api/ops", requireOpsAuth);

const ALLOWED_READ_SUBJECTS = ["ops:coverage-gaps", "shop:products", "faq:service"];

/**
 * Ops chat route — the human-facing half of the coverage-gap loop. Reads
 * ops:coverage-gaps (what shoppers asked that we couldn't answer) alongside
 * shop:products + faq:service so the content owner can ask things like
 * "what needs fixing this week?" and get a grounded, cited answer back.
 */
router.post("/api/ops/chat", limiter, async (req, res) => {
  const parsed = validateChatRequest(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { message, sessionId, readSubjects, retrievalConfig } = parsed;

  const session = sessions.get(sessionId, `ops_${Date.now()}`);

  const requestedSubjects = readSubjects?.filter((s) => ALLOWED_READ_SUBJECTS.includes(s));

  const result = await opsAdapter.sendMessage(session, message, {
    readSubjects: requestedSubjects?.length ? requestedSubjects : ALLOWED_READ_SUBJECTS,
    retrievalConfig: retrievalConfig || { globalMaxTokens: 2400 },
    writeSubject: "ops:conversations",
  });

  session.history.push({ role: "user", content: message }, { role: "assistant", content: result.answer });
  session.history = session.history.slice(-12);
  sessions.save(session);

  res.json(result);
});

/** Direct, reliable listing — not dependent on retrieval scoring — for a dashboard view. */
router.get("/api/ops/gaps", (req, res) => {
  const gaps = store
    .compileSubject("ops:coverage-gaps")
    .map((ep) => ({
      sourceId: ep.sourceId,
      question: ep.metadata?.question,
      status: ep.metadata?.status,
      timestamp: ep.metadata?.timestamp,
    }))
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  res.json({
    open: gaps.filter((g) => g.status === "open"),
    resolved: gaps.filter((g) => g.status === "resolved"),
  });
});

/**
 * Resolving a gap writes a NEW episode with the SAME sourceId as the
 * original gap. StatewaveStore.compileSubject keeps only the newest episode
 * per sourceId, so this supersedes the "open" fact with a "resolved" one —
 * append-only memory, no in-place mutation.
 */
router.post("/api/ops/gaps/:sourceId/resolve", (req, res) => {
  const { sourceId } = req.params;
  if (typeof sourceId !== "string" || sourceId.length === 0 || sourceId.length > 200) {
    return res.status(400).json({ error: "invalid sourceId" });
  }

  const existing = store.compileSubject("ops:coverage-gaps").find((ep) => ep.sourceId === sourceId);
  if (!existing) return res.status(404).json({ error: "gap not found" });

  store.createEpisode({
    subject: "ops:coverage-gaps",
    sourceId,
    text: `Coverage gap resolved: "${existing.metadata.question}" is now answerable — content has been updated.`,
    metadata: { ...existing.metadata, status: "resolved", resolvedAt: new Date().toISOString() },
  });

  res.json({ ok: true, sourceId });
});

export default router;
