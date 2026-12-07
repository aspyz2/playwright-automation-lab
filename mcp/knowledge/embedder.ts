import { createOllamaClient } from '../ollama/ollama-client';
import { tokenize } from './bm25';

/** Turns text into unit-length vectors. Injected so tests can use a fake. */
export interface Embedder {
  readonly model: string;
  readonly dims: number;
  embedDocuments(texts: readonly string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export function normalize(vector: readonly number[]): number[] {
  const norm = Math.hypot(...vector) || 1;
  return vector.map((v) => v / norm);
}

/** Cosine similarity of two unit vectors. */
export function dot(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * (b[i] ?? 0);
  return sum;
}

/**
 * Qwen3-Embedding is instruction-aware: queries carry a task instruction,
 * documents are embedded as-is (see the model card).
 */
const QUERY_INSTRUCTION =
  'Instruct: Given a question about a software repository (code, docs, runbooks, test failures), retrieve the passages that answer it\nQuery:';

export function createOllamaEmbedder({
  model = 'qwen3-embedding:0.6b',
  dims = 512,
  batchSize = 32,
  host,
}: { model?: string; dims?: number; batchSize?: number; host?: string } = {}): Embedder {
  const client = createOllamaClient(host);
  return {
    model,
    dims,
    async embedDocuments(texts) {
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = await client.embed(model, texts.slice(i, i + batchSize), dims);
        out.push(...batch.map(normalize));
      }
      return out;
    },
    async embedQuery(text) {
      const [vector] = await client.embed(model, [`${QUERY_INSTRUCTION}${text}`], dims);
      return normalize(vector ?? []);
    },
  };
}

/**
 * Deterministic stand-in for tests: hashed bag of words. Texts sharing words
 * get similar vectors, which is enough to test ranking and plumbing without
 * a model.
 */
export function createHashEmbedder(dims = 128): Embedder & { calls: number } {
  const embed = (text: string) => {
    const vector = new Array<number>(dims).fill(0);
    for (const token of tokenize(text)) {
      let h = 2166136261;
      for (let i = 0; i < token.length; i++) h = Math.imul(h ^ token.charCodeAt(i), 16777619);
      vector[Math.abs(h) % dims]! += 1;
    }
    return normalize(vector);
  };
  const embedder = {
    model: `hash-${dims}`,
    dims,
    calls: 0,
    async embedDocuments(texts: readonly string[]) {
      embedder.calls += texts.length;
      return texts.map(embed);
    },
    async embedQuery(text: string) {
      return embed(text);
    },
  };
  return embedder;
}
