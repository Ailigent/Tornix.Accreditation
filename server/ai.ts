// Server-only AI client. Talks to our own OpenAI-compatible AI gateway
// (Tornix ai-gateway, ChatGPT/Codex OAuth chain). No Google/Gemini anywhere,
// and nothing here is ever bundled into the browser.

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompleteOpts {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface AiClient {
  /** True when a gateway URL + key are configured. */
  available(): boolean;
  /** Returns the assistant text. Throws on HTTP/network/timeout errors. */
  complete(messages: ChatMessage[], opts?: CompleteOpts): Promise<string>;
}

export interface AiConfig {
  url: string;          // base URL ending in /v1
  key: string;
  model: string;
  fallbackModel?: string;
  fetchImpl?: typeof fetch;
}

export function aiConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AiConfig {
  return {
    url: (env.AI_GATEWAY_URL ?? '').replace(/\/+$/, ''),
    key: env.AI_GATEWAY_KEY ?? '',
    model: env.AI_MODEL || 'gpt-5.6-terra',
    fallbackModel: env.AI_FALLBACK_MODEL || 'gpt-5.6-luna',
  };
}

export function makeAiClient(cfg: AiConfig = aiConfigFromEnv()): AiClient {
  const doFetch = cfg.fetchImpl ?? fetch;

  async function call(model: string, messages: ChatMessage[], opts: CompleteOpts): Promise<string> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 60_000);
    try {
      const res = await doFetch(`${cfg.url}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: opts.maxTokens ?? 2000,
          temperature: opts.temperature ?? 0.4,
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`ai gateway HTTP ${res.status}`);
      const body: any = await res.json();
      const text = body?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new Error('ai gateway returned empty content');
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    available: () => !!(cfg.url && cfg.key),
    async complete(messages, opts = {}) {
      if (!cfg.url || !cfg.key) throw new Error('ai gateway not configured');
      try {
        return await call(cfg.model, messages, opts);
      } catch (e) {
        if (!cfg.fallbackModel || cfg.fallbackModel === cfg.model) throw e;
        return call(cfg.fallbackModel, messages, opts);
      }
    },
  };
}

/** Pull the first JSON value out of a model reply (tolerates ```json fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  try { return JSON.parse(candidate); } catch { /* fall through */ }
  const starts = [candidate.indexOf('{'), candidate.indexOf('[')].filter((i) => i >= 0);
  if (!starts.length) throw new Error('no JSON in model reply');
  const start = Math.min(...starts);
  const open = candidate[start];
  const close = open === '{' ? '}' : ']';
  const end = candidate.lastIndexOf(close);
  if (end <= start) throw new Error('no JSON in model reply');
  return JSON.parse(candidate.slice(start, end + 1));
}
