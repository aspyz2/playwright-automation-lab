import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { chunkFailures, chunkFile, type PlaywrightJsonReport } from './chunker';
import type { Embedder } from './embedder';
import { emptyIndex, type IndexedChunk, type KnowledgeIndex } from './store';
import type { Chunk } from './types';

/** What gets indexed by default (repo-relative). */
export const DEFAULT_SOURCES = ['AGENTS.md', 'README.md', 'docs', 'goals', 'knowledge', 'pages', 'mcp', 'tests'];
/** Where the Playwright JSON reporter writes (see playwright.config.ts). */
export const DEFAULT_FAILURE_REPORT = 'test-results/results.json';
/** Failure history kept across reindexes. */
export const MAX_FAILURES = 200;

const DENY_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.knowledge',
  'test-results',
  'playwright-report',
  '.playwright-mcp',
  '_templates',
]);

/** Never index secrets, generated output, or templates (they are not knowledge). */
export function isDenied(relPath: string): boolean {
  const parts = relPath.split('/');
  const name = parts.at(-1) ?? '';
  // Goal journals hold raw VM/tool output: keep them out of what models retrieve.
  if (relPath.startsWith('goals/runs/') || name.startsWith('_')) return true;
  return name.startsWith('.env') || parts.some((p) => DENY_SEGMENTS.has(p) || p.endsWith('-snapshots'));
}

async function listFiles(root: string, sources: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  for (const source of sources) {
    const abs = join(root, source);
    const info = await stat(abs).catch(() => null);
    if (!info) continue;
    const entries = info.isDirectory()
      ? (await readdir(abs, { recursive: true, withFileTypes: true }))
          .filter((e) => e.isFile())
          .map((e) => join(e.parentPath, e.name))
      : [abs];
    for (const file of entries) {
      const rel = relative(root, file).split(sep).join('/');
      if (/\.(md|ts)$/.test(rel) && !isDenied(rel)) files.push(rel);
    }
  }
  return [...new Set(files)].sort();
}

/** What the embedding model sees: location + title give context to short chunks. */
export const embeddingText = (c: Chunk) => `${c.path} | ${c.title}\n${c.text}`;

export interface IndexStats {
  files: number;
  chunks: number;
  embedded: number;
  reused: number;
  failures: number;
  rebuilt: boolean;
}

export interface BuildOptions {
  root: string;
  embedder: Embedder;
  previous?: KnowledgeIndex | null;
  sources?: readonly string[];
  failureReport?: string;
}

/**
 * Builds the index incrementally: files whose sha256 did not change keep
 * their chunks and vectors; only new or changed files are re-chunked and
 * embedded. Changing the embedding model or dimensions forces a rebuild.
 * Failures from the latest Playwright JSON report are merged into the
 * failure history (deduplicated, newest MAX_FAILURES kept).
 */
export async function buildIndex({
  root,
  embedder,
  previous,
  sources = DEFAULT_SOURCES,
  failureReport = DEFAULT_FAILURE_REPORT,
}: BuildOptions): Promise<{ index: KnowledgeIndex; stats: IndexStats }> {
  const compatible = previous && previous.model === embedder.model && previous.dims === embedder.dims;
  const base = compatible ? previous : emptyIndex(embedder.model, embedder.dims);

  const files: Record<string, string> = {};
  const kept: IndexedChunk[] = [];
  const fresh: Chunk[] = [];

  for (const path of await listFiles(root, sources)) {
    const text = await readFile(join(root, path), 'utf8');
    const sha = createHash('sha256').update(text).digest('hex');
    files[path] = sha;
    if (base.files[path] === sha) {
      kept.push(...base.chunks.filter((c) => c.path === path && c.kind !== 'failure'));
    } else {
      fresh.push(...chunkFile(path, text));
    }
  }

  // Failure history: previous failures + the latest report, deduplicated by id.
  const failures = new Map(base.chunks.filter((c) => c.kind === 'failure').map((c) => [c.id, c]));
  const reportText = await readFile(join(root, failureReport), 'utf8').catch(() => null);
  if (reportText) {
    for (const chunk of chunkFailures(JSON.parse(reportText) as PlaywrightJsonReport, failureReport)) {
      if (!failures.has(chunk.id)) fresh.push(chunk);
    }
  }

  const vectors = await embedder.embedDocuments(fresh.map(embeddingText));
  const embedded = fresh.map((chunk, i) => ({ ...chunk, vector: vectors[i]! }));

  const allFailures = [...failures.values(), ...embedded.filter((c) => c.kind === 'failure')]
    .sort((a, b) => (b.meta?.runAt ?? '').localeCompare(a.meta?.runAt ?? ''))
    .slice(0, MAX_FAILURES);
  const chunks = [...kept, ...embedded.filter((c) => c.kind !== 'failure'), ...allFailures];

  return {
    index: { version: 1, model: embedder.model, dims: embedder.dims, builtAt: new Date().toISOString(), files, chunks },
    stats: {
      files: Object.keys(files).length,
      chunks: chunks.length,
      embedded: embedded.length,
      reused: kept.length + failures.size,
      failures: allFailures.length,
      // Nothing to reuse: incompatible previous index, or the very first build.
      rebuilt: !compatible || Object.keys(base.files).length === 0,
    },
  };
}
