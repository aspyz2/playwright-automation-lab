import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Bm25Index, tokenize } from '../../mcp/knowledge/bm25';
import { chunkFailures, chunkMarkdown, chunkTypeScript, parseFrontmatter } from '../../mcp/knowledge/chunker';
import { createHashEmbedder } from '../../mcp/knowledge/embedder';
import { buildIndex, isDenied } from '../../mcp/knowledge/indexer';
import { loadIndex, saveIndex, search } from '../../mcp/knowledge/store';

test.describe('chunker', () => {
  test('markdown: one chunk per section with heading path and line numbers', () => {
    const md = ['# Guide', 'intro', '', '## Setup', 'install it', '', '### Windows', 'use cmd /c', '', '## Usage', 'run it'].join('\n');
    const chunks = chunkMarkdown('docs/guide.md', md);
    expect(chunks.map((c) => [c.title, c.startLine, c.endLine])).toEqual([
      ['Guide', 1, 3],
      ['Guide > Setup', 4, 6],
      ['Guide > Setup > Windows', 7, 9],
      ['Guide > Usage', 10, 11],
    ]);
    expect(chunks[2]).toMatchObject({ id: 'docs/guide.md#L7', kind: 'doc', text: '### Windows\nuse cmd /c' });
  });

  test('markdown: headings inside code fences are not sections', () => {
    const md = ['## Real', '```bash', '# not a heading', '```'].join('\n');
    expect(chunkMarkdown('a.md', md).map((c) => c.title)).toEqual(['Real']);
  });

  test('markdown: long sections are split under the size limit', () => {
    const paragraph = 'word '.repeat(150).trim();
    const md = ['## Big', ...Array.from({ length: 6 }, () => [paragraph, '']).flat()].join('\n');
    const chunks = chunkMarkdown('a.md', md);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(1800 * 1.5);
    expect(chunks[1]!.startLine).toBeGreaterThan(chunks[0]!.startLine);
  });

  test('frontmatter becomes metadata and can set the kind', () => {
    const md = ['---', 'kind: runbook', 'vm: kali', 'status: verified', '---', '## Boot', 'wait 45s'].join('\n');
    expect(parseFrontmatter(md).meta).toEqual({ kind: 'runbook', vm: 'kali', status: 'verified' });
    const [chunk] = chunkMarkdown('knowledge/runbooks/boot.md', md);
    expect(chunk).toMatchObject({ kind: 'runbook', meta: { vm: 'kali' }, startLine: 6 });
  });

  test('typescript: declarations with their JSDoc, imports skipped, tiny ones merged', () => {
    const code = [
      "import { x } from 'y';",
      '',
      '/** Adds. */',
      'export function add(a: number, b: number) {',
      '  return a + b;',
      '}',
      '',
      'const ONE = 1;',
      '',
      `export class Big {\n${'  method() { return 42; }\n'.repeat(40)}}`,
    ].join('\n');
    const chunks = chunkTypeScript('src/math.ts', code);
    expect(chunks[0]).toMatchObject({ title: 'export function add; const ONE', startLine: 3, kind: 'code' });
    expect(chunks[0]!.text.startsWith('/** Adds. */')).toBe(true);
    expect(chunks.some((c) => c.text.includes('import'))).toBe(false);
    expect(chunks.at(-1)!.title).toBe('export class Big');
  });

  test('playwright report: one chunk per failed test, ANSI stripped, stable id', () => {
    const report = {
      stats: { startTime: '2026-12-07T10:00:00Z' },
      suites: [
        {
          title: 'checkout.spec.ts',
          suites: [
            {
              title: 'Checkout',
              specs: [
                {
                  title: 'completes an order',
                  file: 'checkout.spec.ts',
                  line: 8,
                  tests: [
                    { projectName: 'chromium', results: [{ status: 'failed', error: { message: '\u001b[31mTimeout 5000ms\u001b[39m waiting for finish', stack: 'at checkout.spec.ts:30' } }] },
                    { projectName: 'mobile', results: [{ status: 'passed' }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const [failure, ...rest] = chunkFailures(report, 'test-results/results.json');
    expect(rest).toEqual([]);
    expect(failure).toMatchObject({
      kind: 'failure',
      title: 'checkout.spec.ts > Checkout > completes an order',
      meta: { project: 'chromium', status: 'failed', runAt: '2026-12-07T10:00:00Z' },
    });
    expect(failure!.text).toContain('Error: Timeout 5000ms waiting for finish');
    expect(failure!.id).toBe(chunkFailures(report, 'x')[0]!.id);
  });
});

test.describe('BM25', () => {
  test('tokenizer splits identifiers and drops stopwords (EN + PT)', () => {
    expect(tokenize('How does screenshot_vm use getByTestId?')).toEqual(
      expect.arrayContaining(['screenshot_vm', 'screenshot', 'vm', 'getbytestid', 'get', 'test', 'id']),
    );
    expect(tokenize('como funciona a allowlist')).toEqual(['funciona', 'allowlist']);
  });

  test('ranks the document with the rare exact term first', () => {
    const scores = new Bm25Index(['the login page form', 'VBOX_ALLOWED_VMS allowlist refusal', 'login button']).scores('allowlist');
    expect(scores.indexOf(Math.max(...scores))).toBe(1);
    expect(scores[0]).toBe(0);
  });
});

test.describe('index + hybrid search', () => {
  let root: string;
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  };

  test.beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'knowledge-'));
    await write('AGENTS.md', '# Agents\n\nVM control lives in mcp/virtualbox. Browser tests live in tests/e2e.');
    await write('docs/vm.md', '# VM\n\n## Allowlist\nOnly VMs in VBOX_ALLOWED_VMS can be controlled.\n\n## Keys\nScancodes set 1, release is code | 0x80.');
    await write('pages/LoginPage.ts', '/** Login screen. */\nexport class LoginPage {\n  login() {}\n}\n');
    await write('.env', 'SECRET=do-not-index');
    await write('docs/_templates/runbook.md', '# Template');
    await write('test-results/results.json', JSON.stringify({ suites: [] }));
  });
  test.afterEach(async () => rm(root, { recursive: true, force: true }));

  test('indexes sources, skips secrets/templates/generated output', async () => {
    const { index, stats } = await buildIndex({ root, embedder: createHashEmbedder() });
    expect(Object.keys(index.files)).toEqual(['AGENTS.md', 'docs/vm.md', 'pages/LoginPage.ts']);
    expect(index.chunks.some((c) => c.text.includes('do-not-index'))).toBe(false);
    expect(stats).toMatchObject({ files: 3, embedded: index.chunks.length, reused: 0, rebuilt: true });
    expect(isDenied('.env.local')).toBe(true);
    expect(isDenied('tests/e2e/visual.spec.ts-snapshots/a.md')).toBe(true);
  });

  test('re-embeds only changed files, and rebuilds when the model changes', async () => {
    const embedder = createHashEmbedder();
    const first = await buildIndex({ root, embedder });
    embedder.calls = 0;

    await write('docs/vm.md', '# VM\n\n## Allowlist\nChanged text about the allowlist.');
    const second = await buildIndex({ root, embedder, previous: first.index });
    expect(second.stats.rebuilt).toBe(false);
    expect(embedder.calls).toBe(second.stats.embedded);
    expect(second.stats.embedded).toBeLessThan(first.stats.embedded);
    expect(second.stats.reused).toBeGreaterThan(0);

    const other = await buildIndex({ root, embedder: createHashEmbedder(64), previous: second.index });
    expect(other.stats).toMatchObject({ rebuilt: true, reused: 0 });
  });

  test('hybrid search cites the right section; filters by kind and path', async () => {
    const embedder = createHashEmbedder();
    const { index } = await buildIndex({ root, embedder });
    const query = 'which VMs can be controlled? allowlist';
    const [top] = search(index, query, await embedder.embedQuery(query));
    expect(top!.chunk).toMatchObject({ path: 'docs/vm.md', title: 'VM > Allowlist', startLine: 3 });
    expect('vector' in top!.chunk).toBe(false);

    expect(search(index, 'login', null, { kind: 'code' }).map((h) => h.chunk.path)).toEqual(['pages/LoginPage.ts']);
    expect(search(index, 'VM', null, { pathPrefix: 'docs/' }).every((h) => h.chunk.path.startsWith('docs/'))).toBe(true);
  });

  test('keeps failure history across reindexes, deduplicated', async () => {
    const report = (title: string) =>
      JSON.stringify({
        stats: { startTime: new Date().toISOString() },
        suites: [{ title: 'a.spec.ts', specs: [{ title, file: 'a.spec.ts', line: 1, tests: [{ projectName: 'chromium', results: [{ status: 'failed', error: { message: 'boom' } }] }] }] }],
      });
    const embedder = createHashEmbedder();
    await write('test-results/results.json', report('first failure'));
    const one = await buildIndex({ root, embedder });
    await write('test-results/results.json', report('second failure'));
    const two = await buildIndex({ root, embedder, previous: one.index });
    const three = await buildIndex({ root, embedder, previous: two.index }); // same report again
    expect(three.index.chunks.filter((c) => c.kind === 'failure').map((c) => c.title).sort()).toEqual([
      'a.spec.ts > first failure',
      'a.spec.ts > second failure',
    ]);
  });

  test('index round-trips through the JSON file', async () => {
    const { index } = await buildIndex({ root, embedder: createHashEmbedder() });
    const file = join(root, '.knowledge', 'index.json');
    await saveIndex(file, index);
    const loaded = await loadIndex(file);
    expect(loaded!.chunks.length).toBe(index.chunks.length);
    expect(loaded!.chunks[0]!.vector[0]).toBeCloseTo(index.chunks[0]!.vector[0]!, 5);
    expect(await loadIndex(join(root, 'missing.json'))).toBeNull();
  });
});
