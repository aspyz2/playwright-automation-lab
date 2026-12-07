import { createHash } from 'node:crypto';
import type { Chunk, ChunkKind } from './types';

/** Upper bound per chunk: keeps results small enough for a 9B local model. */
export const MAX_CHUNK_CHARS = 1800;

type ChunkBase = Omit<Chunk, 'id' | 'text' | 'startLine' | 'endLine'>;

/** Splits text longer than `max` on blank lines, keeping line numbers right. */
function splitLong(base: ChunkBase, text: string, startLine: number, max = MAX_CHUNK_CHARS): Chunk[] {
  const lines = text.split('\n');
  const chunks: Chunk[] = [];
  let current: string[] = [];
  let currentStart = startLine;

  const flush = (endLine: number) => {
    const body = current.join('\n').trim();
    if (body) chunks.push({ ...base, id: `${base.path}#L${currentStart}`, text: body, startLine: currentStart, endLine });
    current = [];
  };

  lines.forEach((line, i) => {
    const lineNo = startLine + i;
    const size = current.join('\n').length + line.length + 1;
    if (size > max && current.length > 0 && (line.trim() === '' || size > max * 1.5)) {
      flush(lineNo - 1);
      currentStart = lineNo;
    }
    current.push(line);
  });
  flush(startLine + lines.length - 1);
  return chunks;
}

/** Minimal YAML frontmatter: `key: value` lines between `---` fences. */
export function parseFrontmatter(text: string): { meta: Record<string, string>; body: string; bodyStartLine: number } {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { meta: {}, body: text, bodyStartLine: 1 };
  const meta: Record<string, string> = {};
  for (const line of match[1]!.split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1]!] = kv[2]!.replace(/^["']|["']$/g, '');
  }
  return { meta, body: text.slice(match[0].length), bodyStartLine: match[0].split('\n').length };
}

/**
 * Markdown: one chunk per H1-H3 section, titled with the heading path, so a
 * hit reads as "Safety model" under docs/virtualbox-mcp.md. Headings inside
 * code fences are ignored; long sections are split on blank lines.
 */
export function chunkMarkdown(path: string, text: string, kind: ChunkKind = 'doc'): Chunk[] {
  const { meta, body, bodyStartLine } = parseFrontmatter(text.replace(/\r\n/g, '\n'));
  const chunkKind = (meta.kind as ChunkKind | undefined) ?? kind;
  const lines = body.split('\n');
  const headings: string[] = [];
  const sections: Array<{ title: string; start: number; lines: string[] }> = [];
  let inFence = false;
  let current = { title: meta.title ?? '', start: bodyStartLine, lines: [] as string[] };

  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = !inFence ? /^(#{1,3})\s+(.*)$/.exec(line) : null;
    if (heading) {
      sections.push(current);
      const level = heading[1]!.length;
      headings.length = level - 1;
      headings[level - 1] = heading[2]!.trim();
      current = { title: headings.filter(Boolean).join(' > '), start: bodyStartLine + i, lines: [] };
    }
    current.lines.push(line);
  });
  sections.push(current);

  const metaOrUndefined = Object.keys(meta).length > 0 ? meta : undefined;
  return sections
    .filter((s) => s.lines.join('').trim() !== '')
    .flatMap((s) =>
      splitLong({ path, title: s.title || path, kind: chunkKind, meta: metaOrUndefined }, s.lines.join('\n'), s.start),
    );
}

// A top-level declaration starts at column 0 (formatted code, as in this repo).
const DECLARATION =
  /^(export\s+)?(default\s+)?(declare\s+)?(async\s+)?(abstract\s+)?(function\*?|class|interface|type|enum|const|let|var)\s+([A-Za-z_$][\w$]*)?/;
const COMMENT_LINE = /^\s*(\/\*\*?|\*|\/\/)/;

/**
 * TypeScript: one chunk per top-level declaration, including the JSDoc or
 * comment block right above it. Imports are skipped and small neighbouring
 * declarations are merged, so a file of tiny helpers does not explode into
 * dozens of chunks.
 *
 * Deliberately a line scanner instead of a parser: TypeScript 7 ships no
 * stable JS compiler API, and the repo's code is consistently formatted.
 */
export function chunkTypeScript(path: string, text: string): Chunk[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const starts: Array<{ line: number; title: string }> = [];

  lines.forEach((line, i) => {
    const m = DECLARATION.exec(line);
    if (!m) return;
    let start = i;
    while (start > 0 && COMMENT_LINE.test(lines[start - 1]!)) start--;
    const keyword = m[6]!.replace('*', '');
    starts.push({ line: start, title: `${m[1] ? 'export ' : ''}${keyword} ${m[7] ?? '(anonymous)'}` });
  });
  if (starts.length === 0) return splitLong({ path, title: path, kind: 'code' }, lines.join('\n'), 1);

  const blocks = starts.map((s, i) => {
    const lastLine = (starts[i + 1]?.line ?? lines.length) - 1;
    const body = lines
      .slice(s.line, lastLine + 1)
      .join('\n')
      .replace(/\s+$/, '');
    return { title: s.title, start: s.line + 1, end: s.line + body.split('\n').length, body };
  });

  const chunks: Chunk[] = [];
  let group: typeof blocks = [];
  const flush = () => {
    if (group.length === 0) return;
    const first = group[0]!;
    const last = group.at(-1)!;
    const title = group.map((b) => b.title).join('; ');
    const body = group.map((b) => b.body).join('\n\n');
    if (body.length > MAX_CHUNK_CHARS) {
      chunks.push(...splitLong({ path, title, kind: 'code' }, lines.slice(first.start - 1, last.end).join('\n'), first.start));
    } else {
      chunks.push({ id: `${path}#L${first.start}`, path, startLine: first.start, endLine: last.end, title, kind: 'code', text: body });
    }
    group = [];
  };
  for (const block of blocks) {
    const size = group.reduce((n, b) => n + b.body.length, 0);
    if (group.length > 0 && size + block.body.length >= 600) flush();
    group.push(block);
    if (block.body.length >= 600) flush();
  }
  flush();
  return chunks;
}

const ANSI = /\u001b\[[0-9;]*m/g;

interface ReportResult {
  status: string;
  error?: { message?: string; stack?: string };
  errors?: Array<{ message?: string }>;
}
interface ReportSpec {
  title: string;
  file: string;
  line: number;
  tests: Array<{ projectName: string; results: ReportResult[] }>;
}
interface ReportSuite {
  title: string;
  specs?: ReportSpec[];
  suites?: ReportSuite[];
}
export interface PlaywrightJsonReport {
  suites?: ReportSuite[];
  stats?: { startTime?: string };
}

/**
 * Playwright JSON report: one chunk per failed test (last attempt), with the
 * title path, project, location and the first lines of the error. The id is
 * a hash of test + error, so the same failure seen twice is stored once.
 */
export function chunkFailures(report: PlaywrightJsonReport, reportPath: string): Chunk[] {
  const chunks: Chunk[] = [];
  const runAt = report.stats?.startTime ?? '';

  const visit = (suite: ReportSuite, titles: string[]) => {
    const title = suite.title.replace(/\\/g, '/');
    const path = title ? [...titles, title] : titles;
    for (const rawSpec of suite.specs ?? []) {
      // Reports written on Windows use backslashes; keep paths uniform.
      const spec = { ...rawSpec, file: rawSpec.file.replace(/\\/g, '/') };
      for (const test of spec.tests) {
        const last = test.results.at(-1);
        if (!last || !['failed', 'timedOut'].includes(last.status)) continue;
        const message = (last.error?.message ?? last.errors?.[0]?.message ?? '').replace(ANSI, '').trim();
        const stack = (last.error?.stack ?? '').replace(ANSI, '').split('\n').slice(0, 8).join('\n');
        const title = [...path, spec.title].join(' > ');
        const text = [
          `Test failed: ${title}`,
          `Project: ${test.projectName} | Status: ${last.status} | Location: ${spec.file}:${spec.line}`,
          `Error: ${message}`,
          stack ? `Stack:\n${stack}` : '',
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, MAX_CHUNK_CHARS);
        const hash = createHash('sha256')
          .update(`${test.projectName}|${spec.file}|${title}|${message}`)
          .digest('hex')
          .slice(0, 16);
        chunks.push({
          id: `failure:${hash}`,
          path: reportPath,
          startLine: spec.line,
          endLine: spec.line,
          title,
          kind: 'failure',
          text,
          meta: { project: test.projectName, status: last.status, file: spec.file, runAt },
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, path);
  };
  for (const suite of report.suites ?? []) visit(suite, []);
  return chunks;
}

/** Picks the chunker from the path. */
export function chunkFile(path: string, text: string): Chunk[] {
  if (path.endsWith('.md')) {
    if (/(^|\/)AGENTS\.md$/.test(path)) return chunkMarkdown(path, text, 'contract');
    if (path.startsWith('knowledge/runbooks/')) return chunkMarkdown(path, text, 'runbook');
    return chunkMarkdown(path, text, 'doc');
  }
  if (path.endsWith('.ts')) return chunkTypeScript(path, text);
  return [];
}
