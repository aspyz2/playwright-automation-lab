/**
 * Goals MCP server (stdio): goal mode with the MCP client as orchestrator.
 *
 * Tools: list_goals, get_goal (read-only), journal_entry and
 * delegate_to_local_model (runs one step with the Ollama model, under the
 * goal's VMs and network scope).
 *
 * Run: npx tsx mcp/goals-server.ts
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { delegate } from './goals/delegate';
import { createGoalsServer } from './goals/server';
import { connectServers } from './ollama/mcp-tools';
import { createOllamaClient } from './ollama/ollama-client';

const root = fileURLToPath(new URL('..', import.meta.url));
config({ path: join(root, '.env'), quiet: true });

const ollama = createOllamaClient();
const configPath = join(root, '.mcp.json');

const server = createGoalsServer({
  goalsDir: join(root, 'goals'),
  runsDir: join(root, 'goals', 'runs'),
  runDelegate: async (goal, task, maxSteps) => {
    const model = process.env.OLLAMA_MODEL;
    if (!model) throw new Error('OLLAMA_MODEL is not set in .env, so there is no local model to delegate to.');
    const capabilities = await ollama.capabilities(model);
    if (!capabilities.includes('tools')) throw new Error(`Model "${model}" does not support tool calling.`);
    const numCtx = Number(process.env.OLLAMA_NUM_CTX ?? 32_768);
    return delegate({
      goal,
      task,
      maxSteps,
      model,
      chat: ollama.chat,
      vision: capabilities.includes('vision'),
      numCtx,
      connect: (servers, childEnv) => {
        if (servers.includes('goals')) throw new Error('A goal cannot give the local model the goals server itself.');
        return connectServers(configPath, servers, { env: childEnv, clientName: 'goals-delegate' });
      },
    });
  },
});

await server.connect(new StdioServerTransport());

// stdout carries the MCP protocol; diagnostics go to stderr.
console.error(`[goals-mcp] ready. Goals: ${join(root, 'goals')}. Local model: ${process.env.OLLAMA_MODEL ?? '(none)'}`);
