/** What a chunk is, used for filtering and ranking. */
export type ChunkKind =
  /** Hand-written routing file (AGENTS.md): ranked slightly higher. */
  | 'contract'
  | 'doc'
  | 'runbook'
  | 'code'
  /** A failed test from the Playwright JSON report. */
  | 'failure';

export interface Chunk {
  /** Stable id: `${path}#L${startLine}` (failures: `failure:<hash>`). */
  id: string;
  /** Repo-relative path with forward slashes. */
  path: string;
  startLine: number;
  endLine: number;
  /** Heading path ("Setup > Testing it by hand") or code symbol ("class LoginPage"). */
  title: string;
  kind: ChunkKind;
  text: string;
  /** Frontmatter fields (runbooks) or failure details (project, status...). */
  meta?: Record<string, string>;
}

export interface SearchHit {
  chunk: Chunk;
  score: number;
}
