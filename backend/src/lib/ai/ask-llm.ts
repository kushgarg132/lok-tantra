// The LLM call of everything that answers a visitor (Ask, assistant, search answers, constitution explain), through
// OmniRoute's OpenAI-compatible API. Callers take a call from takeAskLlmCall() first. The updater has its own (updater/ai.ts).

/** Room for the model's hidden reasoning, which counts against max_tokens. */
const MAX_TOKENS = 4_000;

const env = () => ({ url: process.env.OMNIROUTE_URL, key: process.env.OMNIROUTE_API_KEY, model: process.env.OMNIROUTE_MODEL });

/** Any of the three unset = no LLM: callers answer from templates and local text. */
export const isLlmOff = () => { const { url, key, model } = env(); return !url || !key || !model; };

export interface AskLlmRequest {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  timeoutMs: number;
  /** JSON schema of the answer; the caller still validates it. */
  schema?: object;
}

/** The answer text, or null when it was refused, cut off or empty. Network, timeout and HTTP errors throw. */
export async function askLlm({ system, messages, timeoutMs, schema }: AskLlmRequest): Promise<string | null> {
  const { url, key, model } = env();
  if (!url || !key || !model) throw new Error("LLM is off: OMNIROUTE_URL, OMNIROUTE_API_KEY or OMNIROUTE_MODEL unset");
  const res = await fetch(`${url.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model, stream: false, temperature: 0, max_tokens: MAX_TOKENS,
      messages: [{ role: "system", content: system }, ...messages],
      ...(schema && { response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } }),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`LLM call failed: ${res.status}`);
  const choice = ((await res.json()) as { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] }).choices?.[0];
  const text = choice?.message?.content;
  if (choice?.finish_reason !== "stop" || typeof text !== "string") return null;
  return text.trim() || null;
}
