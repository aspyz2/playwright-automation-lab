import { runAgent, type AgentTool } from '../ollama/agent';
import type { ConnectedServers } from '../ollama/mcp-tools';
import type { ChatFn } from '../ollama/ollama-client';
import { parseAllowlist } from '../virtualbox/allowlist';
import { cidrWithin, formatScope, parseScope, type Scope } from '../virtualbox/scope';
import type { Goal } from './goal';

/**
 * What a delegated run may touch: the intersection of the goal file and the
 * machine-wide limits in .env. A goal can only narrow the limits, never widen
 * them.
 */
export interface DelegationPlan {
  vms: string[];
  scope: Scope | null;
  /** Passed to the child MCP servers; overrides .env for that run only. */
  childEnv: Record<string, string>;
}

export function planDelegation(goal: Goal, env: Record<string, string | undefined> = process.env): DelegationPlan {
  const allowed = parseAllowlist(env.VBOX_ALLOWED_VMS);
  const outside = goal.vms.filter((vm) => !allowed.has(vm));
  if (outside.length > 0) {
    throw new Error(`Goal "${goal.name}" lists VMs that are not in VBOX_ALLOWED_VMS: ${outside.join(', ')}.`);
  }

  const machine = parseScope(env.LAB_SCOPE);
  let scope = goal.scope ?? machine;
  if (goal.scope && machine) {
    const wide = goal.scope.cidrs.filter((c) => !machine.cidrs.some((m) => cidrWithin(c, m)));
    const hosts = [...goal.scope.hosts].filter((h) => !machine.hosts.has(h));
    if (wide.length > 0 || hosts.length > 0) {
      throw new Error(
        `Goal "${goal.name}" scope goes beyond LAB_SCOPE: ${[...wide.map((c) => c.label), ...hosts].join(', ')}.`,
      );
    }
    scope = goal.scope;
  }

  const childEnv: Record<string, string> = { VBOX_ALLOWED_VMS: goal.vms.join(',') };
  if (scope) childEnv.LAB_SCOPE = formatScope(scope);
  return { vms: goal.vms, scope, childEnv };
}

/**
 * Tools exposed to the local model: the ones listed in `delegate_tools`, or
 * every read-only tool when the list is empty. Short lists keep small models
 * on track.
 */
export function selectTools(all: readonly AgentTool[], goal: Goal): AgentTool[] {
  if (goal.delegateTools.length === 0) return all.filter((t) => t.readOnly);
  const names = new Set(all.map((t) => t.name));
  const missing = goal.delegateTools.filter((t) => !names.has(t));
  if (missing.length > 0) {
    throw new Error(
      `delegate_tools in goal "${goal.name}" names unknown tools: ${missing.join(', ')}. ` +
        `Available from ${goal.servers.join(', ')}: ${[...names].join(', ')}.`,
    );
  }
  return all.filter((t) => goal.delegateTools.includes(t.name));
}

export function delegatePrompt(goal: Goal, plan: DelegationPlan, task: string): string {
  const forbidden = goal.sections.forbidden ?? goal.sections['not allowed'] ?? '';
  return [
    `You are helping with the authorized lab goal "${goal.name}".`,
    `Goal objective: ${goal.objective}`,
    plan.vms.length ? `VMs you may control: ${plan.vms.join(', ')}.` : '',
    plan.scope ? `Networks in scope (anything else is refused): ${formatScope(plan.scope)}.` : '',
    goal.wifi
      ? `The only WiFi access point in scope is BSSID ${goal.wifi.bssid}${goal.wifi.essid ? ` (ESSID "${goal.wifi.essid}")` : ''}. ` +
        'Target that AP only; never another network. WiFi commands are not checked by software, so this is on you to respect.'
      : '',
    forbidden ? `Forbidden:\n${forbidden}` : '',
    '',
    `Your task (one step of the goal, given by the orchestrator):\n${task}`,
    '',
    'Report what you did and what you observed, with exact command output when relevant. ' +
      'If something is refused or out of scope, stop and say so; do not try to work around it.',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

export interface DelegationCall {
  tool: string;
  args: Record<string, unknown>;
  isError: boolean;
  /** First characters of the tool output, for the orchestrator to verify. */
  preview: string;
}

export interface DelegationResult {
  answer: string;
  steps: number;
  completed: boolean;
  calls: DelegationCall[];
  tools: string[];
}

export interface DelegateOptions {
  goal: Goal;
  task: string;
  maxSteps?: number;
  env?: Record<string, string | undefined>;
  /** Starts the goal's MCP servers with the narrowed env (connectServers in production). */
  connect: (servers: readonly string[], childEnv: Record<string, string>) => Promise<ConnectedServers>;
  chat: ChatFn;
  model: string;
  vision?: boolean;
  numCtx?: number;
  /** Off by default: thinking made a 9B model far too slow on CPU. */
  think?: boolean;
}

/** Runs one delegated step with the local model and reports every tool call. */
export async function delegate(options: DelegateOptions): Promise<DelegationResult> {
  const { goal, task, env = process.env, connect, chat, model, vision = false, numCtx, think = false } = options;
  if (goal.status !== 'active') {
    throw new Error(`Goal "${goal.name}" is "${goal.status}". Set status: active in the goal file to run it.`);
  }
  if (goal.servers.length === 0) throw new Error(`Goal "${goal.name}" lists no servers for the local model.`);
  const maxSteps = Math.min(options.maxSteps ?? goal.delegateMaxSteps, goal.delegateMaxSteps);
  const plan = planDelegation(goal, env);

  const connected = await connect(goal.servers, plan.childEnv);
  try {
    const tools = selectTools(connected.tools, goal);
    const approved = new Set(goal.delegateTools);
    const calls: DelegationCall[] = [];
    const pending = new Map<string, Record<string, unknown>[]>();

    const result = await runAgent({
      chat,
      model,
      tools,
      prompt: delegatePrompt(goal, plan, task),
      maxSteps,
      vision,
      think,
      numCtx,
      // Listing a tool in delegate_tools is the user's approval; anything else is denied.
      approve: async (tool) => approved.has(tool.name),
      onEvent: (event) => {
        if (event.type === 'tool_call') {
          pending.set(event.name, [...(pending.get(event.name) ?? []), event.args]);
        } else if (event.type === 'tool_result' || event.type === 'tool_denied') {
          const args = pending.get(event.name)?.shift() ?? {};
          calls.push(
            event.type === 'tool_result'
              ? { tool: event.name, args, isError: event.output.isError, preview: event.output.text.slice(0, 500) }
              : { tool: event.name, args, isError: true, preview: 'Denied: not listed in delegate_tools.' },
          );
        }
      },
    });
    return { answer: result.answer, steps: result.steps, completed: result.completed, calls, tools: tools.map((t) => t.name) };
  } finally {
    await connected.close();
  }
}
