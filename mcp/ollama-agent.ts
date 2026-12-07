/**
 * Ollama agent: lets a local open model (Llama, Qwen, ...) served by Ollama
 * use the same MCP servers as Claude Code, read from .mcp.json.
 *
 *   npx tsx mcp/ollama-agent.ts "Open saucedemo.com and tell me the page title"
 *   npx tsx mcp/ollama-agent.ts --servers virtualbox "List my VMs"
 *
 * Tools without the MCP readOnlyHint ask for confirmation unless --yes is set.
 */
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { config } from 'dotenv';
import { runAgent, type AgentEvent, type AgentTool } from './ollama/agent';
import { connectServers } from './ollama/mcp-tools';
import { createOllamaClient } from './ollama/ollama-client';

const root = fileURLToPath(new URL('..', import.meta.url));
config({ path: `${root}.env`, quiet: true });

const HELP = `Usage: npx tsx mcp/ollama-agent.ts [options] "<task>"

Options:
  --model <name>      Ollama model (default: $OLLAMA_MODEL)
  --servers <list>    MCP servers from .mcp.json, comma-separated (default: playwright)
  --tools <list>      Only expose these tools, e.g. browser_navigate,browser_snapshot
  --max-steps <n>     Model calls before giving up (default: 15)
  --num-ctx <n>       Context window to request (default: $OLLAMA_NUM_CTX or 32768)
  --think / --no-think  Force thinking on/off for models that support it
  --yes               Approve every tool call without asking
  --verbose           Show MCP server logs and the model's thinking
  -h, --help          Show this help`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: 'string' },
    servers: { type: 'string', default: 'playwright' },
    tools: { type: 'string' },
    'max-steps': { type: 'string', default: '15' },
    'num-ctx': { type: 'string' },
    think: { type: 'boolean' },
    'no-think': { type: 'boolean' },
    yes: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

const prompt = positionals.join(' ').trim();
if (values.help || !prompt) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const model = values.model ?? process.env.OLLAMA_MODEL;
if (!model) fail('No model given. Use --model or set OLLAMA_MODEL in .env (see .env.example).');

const maxSteps = Number(values['max-steps']);
const numCtx = Number(values['num-ctx'] ?? process.env.OLLAMA_NUM_CTX ?? 32_768);
if (!Number.isInteger(maxSteps) || maxSteps < 1) fail('--max-steps must be a positive integer.');
if (!Number.isInteger(numCtx) || numCtx < 2048) fail('--num-ctx must be an integer >= 2048.');
const think = values['no-think'] ? false : values.think ? true : undefined;

const allowedTools = values.tools?.split(',').map((t) => t.trim()).filter(Boolean);
const serverNames = values.servers.split(',').map((s) => s.trim()).filter(Boolean);

const ollama = createOllamaClient();
const capabilities = await ollama.capabilities(model).catch((error: Error) => fail(error.message));
if (!capabilities.includes('tools')) {
  fail(`Model "${model}" does not support tool calling (capabilities: ${capabilities.join(', ')}).`);
}
const vision = capabilities.includes('vision');

const rl = createInterface({ input: process.stdin, output: process.stderr });
async function approve(tool: AgentTool, args: Record<string, unknown>): Promise<boolean> {
  if (values.yes) return true;
  if (!process.stdin.isTTY) return false; // nobody to ask: deny
  const answer = await rl.question(`  ? Allow ${tool.name} ${JSON.stringify(args)} [y/N] `);
  return /^y(es)?$/i.test(answer.trim());
}

const preview = (text: string, max = 300) => (text.length > max ? `${text.slice(0, max)}…` : text).replace(/\s+/g, ' ');
function onEvent(event: AgentEvent): void {
  switch (event.type) {
    case 'thinking':
      if (values.verbose) console.error(`  (thinking) ${preview(event.text, 500)}`);
      break;
    case 'tool_call':
      console.error(`→ ${event.name} ${JSON.stringify(event.args)}`);
      break;
    case 'tool_denied':
      console.error(`  ✗ denied`);
      break;
    case 'tool_result': {
      const { output } = event;
      const images = output.images.length ? ` [+${output.images.length} image]` : '';
      console.error(`  ${output.isError ? '✗' : '✓'} ${preview(output.text)}${images}`);
      break;
    }
  }
}

console.error(`model: ${model} (${capabilities.join(', ')}) | servers: ${serverNames.join(', ')}`);
const servers = await connectServers(`${root}.mcp.json`, serverNames, {
  filter: allowedTools ? (name) => allowedTools.includes(name) : undefined,
  verbose: values.verbose,
}).catch((error: Error) => fail(error.message));
console.error(`tools: ${servers.tools.map((t) => t.name).join(', ')}\n`);

try {
  const result = await runAgent({
    chat: ollama.chat,
    model,
    tools: servers.tools,
    prompt,
    maxSteps,
    vision,
    think,
    numCtx,
    approve,
    onEvent,
  });
  console.log(`\n${result.answer}`);
  console.error(`\n(${result.steps} model call${result.steps === 1 ? '' : 's'}${result.completed ? '' : ', incomplete'})`);
  process.exitCode = result.completed ? 0 : 2;
} finally {
  rl.close();
  await servers.close();
}
