/**
 * Knowledge CLI: the same index as the MCP server, from the terminal.
 *
 *   npx tsx mcp/knowledge-cli.ts index
 *   npx tsx mcp/knowledge-cli.ts search "how does the allowlist work?" [--mode hybrid|rrf|bm25|vector] [--k 5]
 *   npx tsx mcp/knowledge-cli.ts eval   [--file tests/eval/rag-golden.json]
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { config } from 'dotenv';
import { buildIndex } from './knowledge/indexer';
import { knowledgeSettings } from './knowledge/settings';
import { loadIndex, saveIndex, search, type KnowledgeIndex, type SearchMode } from './knowledge/store';

const root = fileURLToPath(new URL('..', import.meta.url));
config({ path: `${root}.env`, quiet: true });
const { indexPath, embedder } = knowledgeSettings(root);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: 'string', default: 'hybrid' },
    k: { type: 'string', default: '5' },
    file: { type: 'string', default: 'tests/eval/rag-golden.json' },
  },
});
const [command, ...rest] = positionals;

async function requireIndex(): Promise<KnowledgeIndex> {
  const index = await loadIndex(indexPath);
  if (!index || index.chunks.length === 0) {
    console.error('No index yet. Run: npx tsx mcp/knowledge-cli.ts index');
    process.exit(1);
  }
  return index;
}

interface GoldenItem {
  question: string;
  /** Any of these repo-relative paths counts as a hit. */
  expect: string[];
}

async function evaluate(): Promise<void> {
  const index = await requireIndex();
  const golden = JSON.parse(await readFile(join(root, values.file), 'utf8')) as GoldenItem[];
  const vectors = await Promise.all(golden.map((g) => embedder.embedQuery(g.question)));
  const rows: string[] = [];

  for (const mode of ['bm25', 'vector', 'rrf', 'hybrid'] as const) {
    let hits = 0;
    let reciprocal = 0;
    const misses: string[] = [];
    golden.forEach((item, i) => {
      const paths = search(index, item.question, vectors[i]!, { k: 5, mode }).map((h) => h.chunk.path);
      const rank = paths.findIndex((p) => item.expect.includes(p));
      if (rank >= 0) {
        hits++;
        reciprocal += 1 / (rank + 1);
      } else {
        misses.push(item.question);
      }
    });
    rows.push(
      `${mode.padEnd(7)} hit@5 ${((hits / golden.length) * 100).toFixed(0).padStart(3)}%   MRR ${(reciprocal / golden.length).toFixed(3)}` +
        (misses.length && mode === 'hybrid' ? `\n  misses: ${misses.map((m) => `"${m}"`).join('\n          ')}` : ''),
    );
  }
  console.log(`${golden.length} questions, ${index.chunks.length} chunks, ${index.model}\n${rows.join('\n')}`);
}

switch (command) {
  case 'index': {
    const started = Date.now();
    const { index, stats } = await buildIndex({ root, embedder, previous: await loadIndex(indexPath) });
    await saveIndex(indexPath, index);
    console.log(`${JSON.stringify(stats)} in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${indexPath}`);
    break;
  }
  case 'search': {
    const query = rest.join(' ');
    const index = await requireIndex();
    const mode = values.mode as SearchMode;
    const vector = mode === 'bm25' ? null : await embedder.embedQuery(query);
    for (const [i, hit] of search(index, query, vector, { k: Number(values.k), mode }).entries()) {
      console.log(`[${i + 1}] ${hit.score.toFixed(4)} ${hit.chunk.path}:L${hit.chunk.startLine}-L${hit.chunk.endLine} (${hit.chunk.kind}) ${hit.chunk.title}`);
    }
    break;
  }
  case 'eval':
    await evaluate();
    break;
  default:
    console.error('Usage: knowledge-cli.ts index | search "<query>" [--mode hybrid|rrf|bm25|vector] [--k n] | eval [--file path]');
    process.exit(1);
}
