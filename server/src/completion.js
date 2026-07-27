import { createOpenRouterCompletionFn, createOfflineCompletionFn } from "chat-core";

const apiKey = process.env.OPENROUTER_API_KEY;
const model = process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini";

export const completionFn = apiKey
  ? createOpenRouterCompletionFn({ apiKey, model, title: "GreenHaven Statewave Demo" })
  : createOfflineCompletionFn();

export const completionMode = apiKey ? `openrouter:${model}` : "offline-rule-based";
