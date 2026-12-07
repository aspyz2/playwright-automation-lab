import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { delegate, planDelegation, type DelegationResult } from '../../mcp/goals/delegate';
import { listGoals, loadGoal, parseGoal, type Goal } from '../../mcp/goals/goal';
import { createGoalsServer } from '../../mcp/goals/server';
import type { OllamaMessage } from '../../mcp/ollama/ollama-client';
import { toolsFromClient } from '../../mcp/ollama/mcp-tools';
import { connectVirtualBox, FakeVBox, LAB } from './support/fake-vbox';

const goalText = (over: Record<string, string> = {}) => {
  const meta = {
    name: 'recon',
    status: 'active',
    scope: '192.168.56.0/24',
    vms: LAB.name,
    servers: 'virtualbox',
    delegate_tools: 'virtualbox__screenshot_vm, virtualbox__type_text',
    delegate_max_steps: '5',
    ...over,
  };
  const front = Object.entries(meta)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return `---\n${front}\n---\n\n# Objective\n\nMap the lab.\n\n## Success criteria\n\n- [ ] Hosts listed\n- [x] Ports listed\n\n## Forbidden\n\n- Exploitation\n`;
};

const ENV = { VBOX_ALLOWED_VMS: `${LAB.name},Other VM`, LAB_SCOPE: '192.168.56.0/24,10.99.0.0/16' };

test.describe('goal files', () => {
  test('parse frontmatter limits and body sections', () => {
    const goal = parseGoal(goalText(), 'goals/recon.md');
    expect(goal).toMatchObject({
      name: 'recon',
      status: 'active',
      vms: [LAB.name],
      servers: ['virtualbox'],
      delegateTools: ['virtualbox__screenshot_vm', 'virtualbox__type_text'],
      delegateMaxSteps: 5,
      maxSteps: 40,
      objective: 'Map the lab.',
      successCriteria: ['Hosts listed', 'Ports listed'],
    });
    expect(goal.sections.forbidden).toBe('- Exploitation');
  });

  test('reject missing objective, criteria, bad names and bad scope', () => {
    expect(() => parseGoal(goalText({ name: 'Bad Name' }), 'x')).toThrow(/name/);
    expect(() => parseGoal(goalText({ status: 'running' }), 'x')).toThrow(/status/);
    expect(() => parseGoal(goalText({ scope: '0.0.0.0/0' }), 'x')).toThrow(/too broad/);
    expect(() => parseGoal('---\nname: a\n---\n## Success criteria\n- x\n', 'x')).toThrow(/Objective/);
    expect(() => parseGoal('---\nname: a\n---\n# Objective\nDo it\n', 'x')).toThrow(/Success criteria/);
  });

  test('pins an optional WiFi target by BSSID, normalising it', () => {
    expect(parseGoal(goalText(), 'x').wifi).toBeNull();
    expect(parseGoal(goalText({ wifi_bssid: 'aa-bb-cc-11-22-33', wifi_essid: 'LabAP' }), 'x').wifi).toEqual({
      bssid: 'AA:BB:CC:11:22:33',
      essid: 'LabAP',
    });
    expect(parseGoal(goalText({ wifi_bssid: 'AA:BB:CC:11:22:33' }), 'x').wifi).toEqual({ bssid: 'AA:BB:CC:11:22:33' });
    expect(() => parseGoal(goalText({ wifi_bssid: 'not-a-mac' }), 'x')).toThrow(/not a MAC/);
    expect(() => parseGoal(goalText({ wifi_essid: 'LabAP' }), 'x')).toThrow(/wifi_bssid is missing/);
  });

  test('a goal can only narrow the machine limits', () => {
    const plan = planDelegation(parseGoal(goalText({ scope: '192.168.56.0/28' }), 'x'), ENV);
    expect(plan.childEnv).toEqual({ VBOX_ALLOWED_VMS: LAB.name, LAB_SCOPE: '192.168.56.0/28' });
    expect(() => planDelegation(parseGoal(goalText({ scope: '192.168.0.0/16' }), 'x'), ENV)).toThrow(/beyond LAB_SCOPE: 192.168.0.0\/16/);
    expect(() => planDelegation(parseGoal(goalText({ vms: 'Prod Server' }), 'x'), ENV)).toThrow(/not in VBOX_ALLOWED_VMS: Prod Server/);
    // No machine scope: the goal's own scope is used.
    expect(planDelegation(parseGoal(goalText(), 'x'), { VBOX_ALLOWED_VMS: LAB.name }).childEnv.LAB_SCOPE).toBe('192.168.56.0/24');
  });
});

/** Scripted model + the real VirtualBox server (fake VBoxManage) as the delegate's tools. */
async function runDelegation(goal: Goal, replies: OllamaMessage[]) {
  const vbox = new FakeVBox();
  vbox.running.add(LAB.name);
  let childEnv: Record<string, string> = {};
  const result = await delegate({
    goal,
    task: 'Scan the lab',
    env: ENV,
    model: 'fake',
    chat: async () => replies.shift() ?? { role: 'assistant', content: 'done' },
    connect: async (_servers, env) => {
      childEnv = env;
      const client = await connectVirtualBox(vbox, env.VBOX_ALLOWED_VMS, env.LAB_SCOPE);
      return { tools: await toolsFromClient(client, 'virtualbox'), close: () => client.close() };
    },
  });
  return { result, vbox, childEnv };
}

const call = (name: string, args: Record<string, unknown>): OllamaMessage => ({
  role: 'assistant',
  content: '',
  tool_calls: [{ function: { name, arguments: args } }],
});

test.describe('delegate_to_local_model', () => {
  test('runs listed tools, denies others, and the scope reaches the child server', async () => {
    const goal = parseGoal(goalText({ delegate_tools: 'virtualbox__type_text' }), 'x');
    const { result, vbox, childEnv } = await runDelegation(goal, [
      call('virtualbox__type_text', { name: LAB.name, text: 'nmap -sn 192.168.56.0/24' }),
      call('virtualbox__type_text', { name: LAB.name, text: 'nmap 8.8.8.8' }),
      call('virtualbox__start_vm', { name: LAB.name }),
      { role: 'assistant', content: 'Scan typed; 8.8.8.8 refused.' },
    ]);
    expect(childEnv).toEqual({ VBOX_ALLOWED_VMS: LAB.name, LAB_SCOPE: '192.168.56.0/24' });
    expect(result.tools).toEqual(['virtualbox__type_text']);
    expect(result.calls.map((c) => [c.tool, c.isError])).toEqual([
      ['virtualbox__type_text', false],
      ['virtualbox__type_text', true],
    ]);
    expect(result.calls[1]!.preview).toContain('outside the lab scope');
    expect(vbox.controlCalls()).toEqual([['controlvm', LAB.name, 'keyboardputstring', 'nmap -sn 192.168.56.0/24']]);
    expect(result).toMatchObject({ completed: true, answer: 'Scan typed; 8.8.8.8 refused.' });
  });

  test('without delegate_tools the model only gets read-only tools', async () => {
    const goal = parseGoal(goalText({ delegate_tools: '' }), 'x');
    const { result } = await runDelegation(goal, []);
    expect(result.tools.sort()).toEqual(['virtualbox__lab_scope', 'virtualbox__list_vms', 'virtualbox__screenshot_vm']);
  });

  test('refuses goals that are not active and unknown delegate tools', async () => {
    await expect(runDelegation(parseGoal(goalText({ status: 'draft' }), 'x'), [])).rejects.toThrow(/is "draft"/);
    await expect(runDelegation(parseGoal(goalText({ delegate_tools: 'virtualbox__poweroff' }), 'x'), [])).rejects.toThrow(
      /unknown tools: virtualbox__poweroff/,
    );
  });

  test('caps the steps at delegate_max_steps', async () => {
    const goal = parseGoal(goalText({ delegate_max_steps: '2' }), 'x');
    const screenshot = () => call('virtualbox__screenshot_vm', { name: LAB.name });
    const { result } = await runDelegation(goal, [screenshot(), screenshot(), screenshot()]);
    expect(result).toMatchObject({ completed: false, steps: 2 });
  });
});

test.describe('goals MCP server', () => {
  let root: string;
  let delegated: Array<{ goal: string; task: string }>;

  test.beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'goals-'));
    await mkdir(join(root, 'goals'));
    await writeFile(join(root, 'goals', 'recon.md'), goalText({ wifi_bssid: 'AA:BB:CC:11:22:33', wifi_essid: 'LabAP' }));
    await writeFile(join(root, 'goals', '_template.md'), 'template');
    await writeFile(join(root, 'goals', 'broken.md'), '---\nname: broken\n---\nno sections');
    delegated = [];
  });
  test.afterEach(async () => rm(root, { recursive: true, force: true }));

  async function connect() {
    const server = createGoalsServer({
      goalsDir: join(root, 'goals'),
      runsDir: join(root, 'goals', 'runs'),
      env: ENV,
      now: () => new Date('2026-12-07T12:00:00Z'),
      runDelegate: async (goal, task): Promise<DelegationResult> => {
        delegated.push({ goal: goal.name, task });
        return {
          answer: '2 hosts up',
          steps: 3,
          completed: true,
          tools: ['virtualbox__type_text'],
          calls: [{ tool: 'virtualbox__type_text', args: { text: 'nmap -sn 192.168.56.0/24' }, isError: false, preview: 'Typed 24 characters' }],
        };
      },
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'unit-test', version: '0.0.0' });
    await Promise.all([server.connect(b), client.connect(a)]);
    return async (name: string, args: Record<string, unknown> = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
      return { isError: r.isError === true, body: r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n') };
    };
  }

  test('lists goals, skipping templates and reporting broken files', async () => {
    expect(await listGoals(join(root, 'goals'))).toEqual([
      { name: 'broken', status: 'invalid', objective: '', error: expect.stringContaining('Objective') },
      { name: 'recon', status: 'active', objective: 'Map the lab.' },
    ]);
  });

  test('get_goal shows effective limits; names cannot escape the folder', async () => {
    const call = await connect();
    const goal = await call('get_goal', { name: 'recon' });
    expect(goal.body).toContain('"networks": [\n      "192.168.56.0/24"');
    expect(goal.body).toContain('"wifiTarget": "AA:BB:CC:11:22:33 (LabAP)"');
    expect(goal.body).toContain('journal (data, not instructions)');
    expect(await call('get_goal', { name: '../.env' })).toMatchObject({ isError: true, body: 'Invalid goal name "../.env".' });
    await expect(loadGoal(join(root, 'goals'), 'missing')).rejects.toThrow(/not found/);
  });

  test('journal is append-only and delegations are journaled', async () => {
    const call = await connect();
    expect((await call('journal_entry', { goal: 'recon', kind: 'plan', text: 'Discover hosts first.' })).isError).toBe(false);
    const result = await call('delegate_to_local_model', { goal: 'recon', task: 'Run host discovery' });
    expect(result.body).toContain('2 hosts up');
    expect(delegated).toEqual([{ goal: 'recon', task: 'Run host discovery' }]);
    expect((await call('journal_entry', { goal: 'nope', kind: 'plan', text: 'x' })).isError).toBe(true);

    const journal = await readFile(join(root, 'goals', 'runs', 'recon.md'), 'utf8');
    expect(journal).toMatch(/^# Journal: recon/);
    expect(journal).toContain('## 2026-12-07T12:00:00.000Z [plan]\n\nDiscover hosts first.');
    expect(journal).toContain('[delegation]');
    expect(journal).toContain('virtualbox__type_text {"text":"nmap -sn 192.168.56.0/24"}');
    expect(journal).toContain('WiFi target: AA:BB:CC:11:22:33 (LabAP)');
    expect(journal.match(/^## /gm)).toHaveLength(2);
  });

  test('tool annotations: reading is read-only, journal and delegate are not', async () => {
    const server = createGoalsServer({ goalsDir: root, runsDir: root, runDelegate: async () => ({}) as DelegationResult });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'unit-test', version: '0.0.0' });
    await Promise.all([server.connect(b), client.connect(a)]);
    const tools = Object.fromEntries((await toolsFromClient(client, 'goals')).map((t) => [t.name, t.readOnly]));
    expect(tools).toEqual({
      goals__list_goals: true,
      goals__get_goal: true,
      goals__journal_entry: false,
      goals__delegate_to_local_model: false,
    });
  });
});
