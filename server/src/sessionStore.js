/**
 * In-memory chat session store shared by both routes. Bounded by a TTL and
 * a max entry count so a long-running server can't grow the sessions Map
 * without limit — each entry is small, but unbounded is still unbounded.
 */
const TTL_MS = 30 * 60 * 1000; // 30 minutes of inactivity
const MAX_SESSIONS = 5000;

export function createSessionStore() {
  const sessions = new Map(); // id -> { id, history, lastSeen }

  function evictExpired() {
    const cutoff = Date.now() - TTL_MS;
    for (const [id, session] of sessions) {
      if (session.lastSeen < cutoff) sessions.delete(id);
    }
  }

  function evictOldestIfFull() {
    if (sessions.size < MAX_SESSIONS) return;
    const oldest = [...sessions.values()].sort((a, b) => a.lastSeen - b.lastSeen)[0];
    if (oldest) sessions.delete(oldest.id);
  }

  setInterval(evictExpired, 5 * 60 * 1000).unref();

  return {
    get(sessionId, fallbackId) {
      const existing = sessionId && sessions.get(sessionId);
      if (existing) {
        existing.lastSeen = Date.now();
        return existing;
      }
      evictOldestIfFull();
      const session = { id: sessionId || fallbackId, history: [], lastSeen: Date.now() };
      sessions.set(session.id, session);
      return session;
    },
    save(session) {
      session.lastSeen = Date.now();
      sessions.set(session.id, session);
    },
  };
}
