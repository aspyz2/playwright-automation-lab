import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseFrontmatter } from '../knowledge/chunker';
import { parseScope, type Scope } from '../virtualbox/scope';

/**
 * A goal file (goals/<name>.md): an objective plus the limits inside which
 * the orchestrator may act freely. Frontmatter holds what tools enforce;
 * the body holds what the orchestrator reads.
 */
export interface Goal {
  name: string;
  status: 'draft' | 'active' | 'done' | 'abandoned';
  /** Lab networks this goal may target (subset of LAB_SCOPE). */
  scopeText: string;
  scope: Scope | null;
  /** VMs this goal may control (subset of VBOX_ALLOWED_VMS). */
  vms: string[];
  /**
   * The one WiFi access point this goal may test, pinned by BSSID (the AP's
   * MAC) and optional ESSID. WiFi is layer 2, so the LAB_SCOPE IP guard does
   * not apply; this is a declared target and a journal anchor, not a software
   * sandbox. Null when the goal has no WiFi target.
   */
  wifi: { bssid: string; essid?: string } | null;
  /** MCP servers from .mcp.json the delegated local model may use. */
  servers: string[];
  /**
   * Prefixed tools ("virtualbox__type_text") the local model may call without
   * asking. Listing a tool here is the approval. Empty = read-only tools only.
   */
  delegateTools: string[];
  /** Model calls per delegation. */
  delegateMaxSteps: number;
  /** Budget for the whole goal, read by the orchestrator. */
  maxSteps: number;
  objective: string;
  successCriteria: string[];
  /** Markdown sections by heading (Objective, Allowed, Forbidden, Notes...). */
  sections: Record<string, string>;
  path: string;
}

export const GOAL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const STATUSES = new Set(['draft', 'active', 'done', 'abandoned']);
/** A BSSID is a MAC: six colon- or dash-separated hex pairs. */
const BSSID = /^([0-9a-f]{2})([:-])([0-9a-f]{2}\2){4}[0-9a-f]{2}$/i;

/** Parses the optional WiFi target. BSSID is required when any wifi_* field is set. */
function parseWifi(meta: Record<string, string>, path: string): Goal['wifi'] {
  const bssid = meta.wifi_bssid?.trim();
  const essid = meta.wifi_essid?.trim();
  if (!bssid) {
    if (essid) throw new Error(`${path}: wifi_essid is set but wifi_bssid is missing; pin the AP by its BSSID.`);
    return null;
  }
  if (!BSSID.test(bssid)) throw new Error(`${path}: wifi_bssid "${bssid}" is not a MAC address (e.g. AA:BB:CC:11:22:33).`);
  return { bssid: bssid.toUpperCase().replace(/-/g, ':'), ...(essid ? { essid } : {}) };
}

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

function positiveInt(value: string | undefined, fallback: number, field: string): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error(`${field} must be an integer between 1 and 500.`);
  return n;
}

/** Splits the body by H1/H2 headings, ignoring fenced code. */
function sectionsOf(body: string): Record<string, string> {
  const sections: Record<string, string> = {};
  let current = '';
  let inFence = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = inFence ? null : /^#{1,2}\s+(.*)$/.exec(line);
    if (heading) {
      current = heading[1]!.trim().toLowerCase();
      sections[current] = '';
    } else if (current) {
      sections[current] += `${line}\n`;
    }
  }
  for (const key of Object.keys(sections)) sections[key] = sections[key]!.trim();
  return sections;
}

export function parseGoal(text: string, path: string): Goal {
  const { meta, body } = parseFrontmatter(text.replace(/\r\n/g, '\n'));
  const name = meta.name ?? '';
  if (!GOAL_NAME.test(name)) throw new Error(`${path}: "name" must be lowercase letters, digits and dashes.`);
  const status = (meta.status ?? 'draft') as Goal['status'];
  if (!STATUSES.has(status)) throw new Error(`${path}: "status" must be draft, active, done or abandoned.`);

  const sections = sectionsOf(body);
  const objective = sections.objective ?? '';
  if (!objective) throw new Error(`${path}: a "# Objective" section is required.`);
  const criteria = (sections['success criteria'] ?? '')
    .split('\n')
    .map((l) => /^\s*[-*]\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(l)?.[1]?.trim())
    .filter((l): l is string => !!l);
  if (criteria.length === 0) throw new Error(`${path}: list at least one item under "## Success criteria".`);

  let scope: Scope | null;
  try {
    scope = parseScope(meta.scope);
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`);
  }

  return {
    name,
    status,
    scopeText: meta.scope ?? '',
    scope,
    vms: list(meta.vms),
    wifi: parseWifi(meta, path),
    servers: list(meta.servers),
    delegateTools: list(meta.delegate_tools),
    delegateMaxSteps: positiveInt(meta.delegate_max_steps, 15, 'delegate_max_steps'),
    maxSteps: positiveInt(meta.max_steps, 40, 'max_steps'),
    objective,
    successCriteria: criteria,
    sections,
    path,
  };
}

/** Loads goals/<name>.md; the name is validated, so it cannot escape the folder. */
export async function loadGoal(goalsDir: string, name: string): Promise<Goal> {
  if (!GOAL_NAME.test(name)) throw new Error(`Invalid goal name "${name}".`);
  const path = join(goalsDir, `${name}.md`);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new Error(`Goal "${name}" not found. Use list_goals to see the available goals.`);
  }
  const goal = parseGoal(text, `goals/${name}.md`);
  if (goal.name !== name) throw new Error(`goals/${name}.md declares name "${goal.name}"; they must match.`);
  return goal;
}

export interface GoalSummary {
  name: string;
  status: string;
  objective: string;
  error?: string;
}

/** Every goals/*.md except templates (files starting with "_"). Broken files are reported, not thrown. */
export async function listGoals(goalsDir: string): Promise<GoalSummary[]> {
  let files: string[];
  try {
    files = await readdir(goalsDir);
  } catch {
    return [];
  }
  const goals: GoalSummary[] = [];
  for (const file of files.filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort()) {
    const name = file.slice(0, -3);
    try {
      const goal = await loadGoal(goalsDir, name);
      goals.push({ name, status: goal.status, objective: goal.objective.split('\n\n')[0]!.replace(/\s*\n\s*/g, ' ') });
    } catch (error) {
      goals.push({ name, status: 'invalid', objective: '', error: (error as Error).message });
    }
  }
  return goals;
}
