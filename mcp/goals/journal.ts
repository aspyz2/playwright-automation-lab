import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GOAL_NAME } from './goal';

export const ENTRY_KINDS = ['plan', 'action', 'observation', 'delegation', 'result', 'blocked'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** One append-only journal per goal: goals/runs/<goal>.md. */
export function journalPath(runsDir: string, goal: string): string {
  if (!GOAL_NAME.test(goal)) throw new Error(`Invalid goal name "${goal}".`);
  return join(runsDir, `${goal}.md`);
}

/**
 * Appends a timestamped entry. The journal is the evidence of what was done
 * inside the authorized scope, so entries are never rewritten or deleted
 * through the tools.
 */
export async function appendEntry(runsDir: string, goal: string, kind: EntryKind, text: string, now = new Date()): Promise<string> {
  const path = journalPath(runsDir, goal);
  await mkdir(runsDir, { recursive: true });
  let header = '';
  try {
    await readFile(path);
  } catch {
    header = `# Journal: ${goal}\n\nAppend-only log written through the goals MCP server.\n`;
  }
  const entry = `\n## ${now.toISOString()} [${kind}]\n\n${text.trim()}\n`;
  await appendFile(path, header + entry, 'utf8');
  return path;
}

/** The last `maxChars` of the journal, cut at an entry boundary. */
export async function journalTail(runsDir: string, goal: string, maxChars = 4000): Promise<string> {
  let text: string;
  try {
    text = await readFile(journalPath(runsDir, goal), 'utf8');
  } catch {
    return '';
  }
  if (text.length <= maxChars) return text;
  const tail = text.slice(-maxChars);
  const boundary = tail.indexOf('\n## ');
  return `[... earlier entries omitted]\n${boundary >= 0 ? tail.slice(boundary + 1) : tail}`;
}
