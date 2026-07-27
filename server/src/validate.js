const MAX_MESSAGE_LENGTH = 2000;
const MAX_READ_SUBJECTS = 10;
const MAX_GLOBAL_TOKENS = 8000;

/**
 * Validates and normalizes a /api/chat or /api/ops/chat request body.
 * Returns { error } on failure, or { message, sessionId, readSubjects, retrievalConfig } on success.
 */
export function validateChatRequest(body) {
  const { sessionId, message, readSubjects, retrievalConfig } = body || {};

  if (!message || typeof message !== "string") {
    return { error: "message is required" };
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return { error: `message must be ${MAX_MESSAGE_LENGTH} characters or fewer` };
  }

  if (sessionId !== undefined && typeof sessionId !== "string") {
    return { error: "sessionId must be a string" };
  }

  if (readSubjects !== undefined) {
    if (
      !Array.isArray(readSubjects) ||
      readSubjects.length > MAX_READ_SUBJECTS ||
      !readSubjects.every((s) => typeof s === "string")
    ) {
      return { error: `readSubjects must be an array of at most ${MAX_READ_SUBJECTS} strings` };
    }
  }

  let globalMaxTokens;
  if (retrievalConfig?.globalMaxTokens !== undefined) {
    const n = Number(retrievalConfig.globalMaxTokens);
    if (!Number.isFinite(n) || n <= 0 || n > MAX_GLOBAL_TOKENS) {
      return { error: `retrievalConfig.globalMaxTokens must be a number between 1 and ${MAX_GLOBAL_TOKENS}` };
    }
    globalMaxTokens = n;
  }

  return {
    message,
    sessionId,
    readSubjects,
    retrievalConfig: globalMaxTokens !== undefined ? { globalMaxTokens } : undefined,
  };
}
