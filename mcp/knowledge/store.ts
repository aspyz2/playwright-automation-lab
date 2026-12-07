import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Bm25Index } from './bm25';
import { dot } from './embedder';
import type { Chunk, ChunkKind, SearchHit } from './types';

export interface IndexedChunk extends Chunk {
  vector: number[];
}

export interface KnowledgeIndex {
  version: 1;
  model: string;
  dims: number;
  builtAt: string;
  /** sha256 per indexed file, to re-embed only what changed. */
  files: Record<string, string>;
  chunks: IndexedChunk[];
}

/**
 * hybrid: score fusion (default); rrf: rank fusion; bm25 / vector: one signal.
 * Both fusions are kept so `npm run eval:rag` can compare them.
 */
export type SearchMode = 'hybrid' | 'rrf' | 'bm25' | 'vector';

export interface SearchOptions {
  k?: number;
  kind?: ChunkKind;
  pathPrefix?: string;
  mode?: SearchMode;
}

/** Reciprocal Rank Fusion constant (standard value from the RRF paper). */
const RRF_K = 60;
/** Weight of the keyword signal in score fusion (vector gets 1 - this). */
const BM25_WEIGHT = 0.5;
/** Hand-written routing files (AGENTS.md) get a small nudge. */
const KIND_BOOST: Partial<Record<ChunkKind, number>> = { contract: 1.15 };

export function emptyIndex(model: string, dims: number): KnowledgeIndex {
  return { version: 1, model, dims, builtAt: '', files: {}, chunks: [] };
}

/** Vectors are stored as base64 Float32 to keep the JSON file small. */
const encode = (v: number[]) => Buffer.from(new Float32Array(v).buffer).toString('base64');
const decode = (s: string) => Array.from(new Float32Array(new Uint8Array(Buffer.from(s, 'base64')).buffer));

export async function loadIndex(path: string): Promise<KnowledgeIndex | null> {
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as Omit<KnowledgeIndex, 'chunks'> & {
      chunks: Array<Chunk & { vector: string }>;
    };
    return { ...raw, chunks: raw.chunks.map((c) => ({ ...c, vector: decode(c.vector) })) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function saveIndex(path: string, index: KnowledgeIndex): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const serializable = { ...index, chunks: index.chunks.map((c) => ({ ...c, vector: encode(c.vector) })) };
  await writeFile(path, JSON.stringify(serializable));
}

/** Min-max scaling to [0, 1] so BM25 and cosine scores can be averaged. */
function minMax(scores: number[]): number[] {
  const min = Math.min(...scores);
  const range = Math.max(...scores) - min;
  return scores.map((s) => (range > 0 ? (s - min) / range : 0));
}

/**
 * Hybrid search: BM25 for exact terms + cosine similarity for meaning.
 *
 * Default fusion averages the min-max-normalized scores. Rank fusion (RRF)
 * is available as `mode: 'rrf'`, but it only sees positions: a document that
 * is a strong exact match for BM25 and mediocre for vectors can drop out of
 * the top k, which the eval showed on exact-term queries.
 * `queryVector` may be null (embedding model unavailable): BM25 only.
 */
export function search(
  index: KnowledgeIndex,
  query: string,
  queryVector: number[] | null,
  { k = 5, kind, pathPrefix, mode = 'hybrid' }: SearchOptions = {},
): SearchHit[] {
  const candidates = index.chunks.filter(
    (c) => (!kind || c.kind === kind) && (!pathPrefix || c.path.startsWith(pathPrefix)),
  );
  if (candidates.length === 0) return [];

  const keyword =
    mode === 'vector' ? null : new Bm25Index(candidates.map((c) => `${c.path} ${c.title}\n${c.text}`)).scores(query);
  const semantic = mode === 'bm25' || !queryVector ? null : candidates.map((c) => dot(queryVector, c.vector));

  const fused = new Map<IndexedChunk, number>();
  if (mode === 'rrf' || !keyword || !semantic) {
    // Rank fusion; with a single signal this is simply that signal's ranking.
    for (const scores of [keyword, semantic]) {
      if (!scores) continue;
      candidates
        .map((chunk, i) => ({ chunk, score: scores[i]! }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .forEach((r, rank) => fused.set(r.chunk, (fused.get(r.chunk) ?? 0) + 1 / (RRF_K + rank + 1)));
    }
  } else {
    const k = minMax(keyword);
    const v = minMax(semantic);
    candidates.forEach((chunk, i) => fused.set(chunk, BM25_WEIGHT * k[i]! + (1 - BM25_WEIGHT) * v[i]!));
  }

  return [...fused.entries()]
    .map(([chunk, score]) => ({ chunk, score: score * (KIND_BOOST[chunk.kind] ?? 1) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ chunk: { vector: _vector, ...chunk }, score }) => ({ chunk, score }));
}
