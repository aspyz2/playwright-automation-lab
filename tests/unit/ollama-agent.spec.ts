import { expect, test } from '@playwright/test';
import { runAgent, type AgentTool } from '../../mcp/ollama/agent';
import { toolsFromClient } from '../../mcp/ollama/mcp-tools';
import type { ChatFn, ChatRequest, OllamaMessage } from '../../mcp/ollama/ollama-client';
import { connectVirtualBox, FakeVBox, LAB, PNG } from './support/fake-vbox';

/** Scripted stand-in for Ollama: returns the given replies in order and records requests. */
function scriptedModel(...replies: OllamaMessage[]): { chat: ChatFn; requests: ChatRequest[] } {
  const requests: ChatRequest[] = [];
  const chat: ChatFn = async (request) => {
    requests.push(structuredClone(request));
    const reply = replies.shift();
    if (!reply) throw new Error('model was called more times than scripted');
    return reply;
  };
  return { chat, requests };
}

const callTool = (name: string, args: Record<string, unknown> = {}): OllamaMessage => ({
  role: 'assistant',
  content: '',
  tool_calls: [{ function: { name, arguments: args } }],
});
const answer = (content: string): OllamaMessage => ({ role: 'assistant', content });

async function vboxTools(vbox = new FakeVBox()): Promise<{ vbox: FakeVBox; tools: AgentTool[] }> {
  return { vbox, tools: await toolsFromClient(await connectVirtualBox(vbox), 'virtualbox') };
}

test.describe('MCP tools for Ollama', () => {
  test('are prefixed with the server name and keep the readOnly hint', async () => {
    const { tools } = await vboxTools();
    const summary = Object.fromEntries(tools.map((t) => [t.name, t.readOnly]));
    expect(summary).toEqual({
      virtualbox__list_vms: true,
      virtualbox__lab_scope: true,
      virtualbox__start_vm: false,
      virtualbox__screenshot_vm: true,
      virtualbox__type_text: false,
      virtualbox__press_keys: false,
    });
    expect(tools.find((t) => t.name === 'virtualbox__start_vm')?.parameters).toMatchObject({
      type: 'object',
      properties: { name: { type: 'string' } },
    });
  });

  test('can be filtered to keep the list short for small models', async () => {
    const client = await connectVirtualBox(new FakeVBox());
    const tools = await toolsFromClient(client, 'virtualbox', (name) => name === 'list_vms');
    expect(tools.map((t) => t.name)).toEqual(['virtualbox__list_vms']);
  });
});

test.describe('Ollama agent loop', () => {
  test('runs a read-only tool and feeds the result back to the model', async () => {
    const { tools } = await vboxTools();
    const model = scriptedModel(callTool('virtualbox__list_vms'), answer('You have 2 VMs.'));

    const result = await runAgent({ chat: model.chat, model: 'test', tools, prompt: 'List my VMs' });

    expect(result).toMatchObject({ answer: 'You have 2 VMs.', steps: 2, completed: true });
    const [first, second] = model.requests;
    expect(first!.tools!.map((t) => t.function.name)).toContain('virtualbox__list_vms');
    const toolMessage = second!.messages.find((m) => m.role === 'tool');
    expect(toolMessage).toMatchObject({ tool_name: 'virtualbox__list_vms' });
    expect(toolMessage!.content).toContain('"name": "Ubuntu Lab"');
  });

  test('denies state-changing tools unless approved', async () => {
    const { vbox, tools } = await vboxTools();
    const model = scriptedModel(callTool('virtualbox__start_vm', { name: LAB.name }), answer('Not allowed.'));

    await runAgent({ chat: model.chat, model: 'test', tools, prompt: 'Start the lab' });

    expect(vbox.controlCalls()).toEqual([]);
    expect(model.requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', content: 'The user denied this tool call.' });
  });

  test('runs state-changing tools when the user approves', async () => {
    const { vbox, tools } = await vboxTools();
    const model = scriptedModel(callTool('virtualbox__start_vm', { name: LAB.name }), answer('Started.'));
    const asked: string[] = [];

    await runAgent({
      chat: model.chat,
      model: 'test',
      tools,
      prompt: 'Start the lab',
      approve: async (tool) => (asked.push(tool.name), true),
    });

    expect(asked).toEqual(['virtualbox__start_vm']);
    expect(vbox.controlCalls()).toEqual([['startvm', LAB.name, '--type', 'headless']]);
  });

  test('sends screenshots to vision models as an image message', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const { tools } = await vboxTools(vbox);
    const model = scriptedModel(callTool('virtualbox__screenshot_vm', { name: LAB.name }), answer('A login screen.'));

    await runAgent({ chat: model.chat, model: 'test', tools, prompt: 'What is on screen?', vision: true });

    const messages = model.requests[1]!.messages;
    expect(messages.at(-2)!.content).toContain('1 image(s) attached in the next message');
    expect(messages.at(-1)).toMatchObject({ role: 'user', images: [PNG.toString('base64')] });
  });

  test('omits images for models without vision', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const { tools } = await vboxTools(vbox);
    const model = scriptedModel(callTool('virtualbox__screenshot_vm', { name: LAB.name }), answer('Cannot see.'));

    await runAgent({ chat: model.chat, model: 'test', tools, prompt: 'What is on screen?', vision: false });

    const messages = model.requests[1]!.messages;
    expect(messages.some((m) => m.images)).toBe(false);
    expect(messages.at(-1)!.content).toContain('image(s) omitted: model has no vision');
  });

  test('tells the model when it invents a tool', async () => {
    const { tools } = await vboxTools();
    const model = scriptedModel(callTool('virtualbox__shutdown_vm', { name: LAB.name }), answer('OK.'));

    await runAgent({ chat: model.chat, model: 'test', tools, prompt: 'Shut it down', approve: async () => true });

    expect(model.requests[1]!.messages.at(-1)!.content).toMatch(/Unknown tool "virtualbox__shutdown_vm". Use one of: .*list_vms/);
  });

  test('stops after maxSteps and truncates long tool output', async () => {
    const longText = 'x'.repeat(500);
    const echo: AgentTool = {
      name: 'echo',
      description: 'returns a lot of text',
      parameters: { type: 'object', properties: {} },
      readOnly: true,
      invoke: async () => ({ text: longText, images: [], isError: false }),
    };
    const model = scriptedModel(callTool('echo'), callTool('echo'));

    const result = await runAgent({ chat: model.chat, model: 'test', tools: [echo], prompt: 'loop', maxSteps: 2, maxToolChars: 100 });

    expect(result).toMatchObject({ completed: false, steps: 2 });
    expect(model.requests[1]!.messages.at(-1)!.content).toContain('[... truncated 400 characters]');
  });

  test('passes think and num_ctx through and does not replay thinking', async () => {
    const model = scriptedModel({ role: 'assistant', content: 'done', thinking: 'secret reasoning' });
    const events: string[] = [];

    const result = await runAgent({
      chat: model.chat,
      model: 'test',
      tools: [],
      prompt: 'hi',
      think: false,
      numCtx: 8192,
      onEvent: (e) => events.push(e.type),
    });

    expect(model.requests[0]).toMatchObject({ think: false, options: { num_ctx: 8192 } });
    expect(events).toEqual(['thinking']);
    expect(result.messages.at(-1)).toEqual({ role: 'assistant', content: 'done' });
  });
});
