const API_BASE = "https://openrouter.ai/api/v1/chat/completions";

/**
 * completionFn bound to OpenRouter's OpenAI-compatible chat completions API.
 * Framework-agnostic by design — chat-core doesn't know or care which model
 * answers, only that completionFn returns { content: string }.
 */
export function createOpenRouterCompletionFn({ apiKey, model = "openai/gpt-4o-mini", referer, title } = {}) {
  return async function completionFn(messages, opts = {}) {
    const body = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: 0.2,
      response_format: { type: "json_object" },
    };

    const res = await fetch(API_BASE, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        ...(referer ? { "HTTP-Referer": referer } : {}),
        ...(title ? { "X-Title": title } : {}),
      },
      body: JSON.stringify(body),
      signal: opts.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OpenRouter API error ${res.status}: ${errText}`);
    }

    const json = await res.json();
    const text = json.choices?.[0]?.message?.content ?? "";
    return { content: text };
  };
}
