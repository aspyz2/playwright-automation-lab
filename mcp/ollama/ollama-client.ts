/**
 * Minimal client for the Ollama REST API (https://github.com/ollama/ollama/blob/main/docs/api.md).
 * Uses the global fetch, so no SDK dependency is needed.
 */

export interface OllamaToolCall {
  function: { name: string; arguments: Record<string, unknown> };
}

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** Base64 images (vision models only). */
  images?: string[];
  thinking?: string;
  tool_calls?: OllamaToolCall[];
  /** Which tool produced a `role: 'tool'` message. */
  tool_name?: string;
}

export interface OllamaToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatRequest {
  model: string;
  messages: OllamaMessage[];
  tools?: OllamaToolSpec[];
  think?: boolean;
  options?: { num_ctx?: number; temperature?: number };
}

export type ChatFn = (request: ChatRequest) => Promise<OllamaMessage>;

export class OllamaError extends Error {}

export function createOllamaClient(host = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434') {
  const base = host.replace(/\/+$/, '');

  async function post<T>(path: string, body: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (error) {
      throw new OllamaError(`Cannot reach Ollama at ${base} (${(error as Error).message}). Is "ollama serve" running?`);
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new OllamaError(`Ollama ${path} returned ${response.status}: ${detail.slice(0, 500)}`);
    }
    return (await response.json()) as T;
  }

  const chat: ChatFn = async (request) => {
    const result = await post<{ message: OllamaMessage }>('/api/chat', { ...request, stream: false });
    return result.message;
  };

  /** Capabilities reported by the model, e.g. ["completion", "tools", "vision", "thinking"]. */
  async function capabilities(model: string): Promise<string[]> {
    const result = await post<{ capabilities?: string[] }>('/api/show', { model });
    return result.capabilities ?? [];
  }

  /** POST /api/embed: one vector per input, optionally shortened to `dimensions`. */
  async function embed(model: string, input: string[], dimensions?: number): Promise<number[][]> {
    const result = await post<{ embeddings: number[][] }>('/api/embed', {
      model,
      input,
      ...(dimensions ? { dimensions } : {}),
    });
    return result.embeddings;
  }

  return { chat, capabilities, embed };
}
