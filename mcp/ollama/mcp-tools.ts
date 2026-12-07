import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { AgentTool, ToolOutput } from './agent';

interface StdioServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/** Reads the stdio servers from .mcp.json, the same file Claude Code uses. */
export async function readMcpConfig(path: string): Promise<Record<string, StdioServerConfig>> {
  const raw = JSON.parse(await readFile(path, 'utf8')) as { mcpServers?: Record<string, StdioServerConfig> };
  return raw.mcpServers ?? {};
}

/** Flattens MCP content blocks into text + base64 images. */
export function toToolOutput(result: CallToolResult): ToolOutput {
  const texts: string[] = [];
  const images: string[] = [];
  for (const block of result.content ?? []) {
    if (block.type === 'text') texts.push(block.text);
    else if (block.type === 'image') images.push(block.data);
    else texts.push(`[${block.type} content omitted]`);
  }
  return { text: texts.join('\n'), images, isError: result.isError === true };
}

/**
 * Wraps every tool of a connected MCP client as an AgentTool. Names are
 * prefixed with the server ("virtualbox__list_vms") so two servers can never
 * collide, and an optional filter keeps the list short for small models.
 */
export async function toolsFromClient(
  client: Client,
  server: string,
  filter?: (toolName: string, server: string) => boolean,
): Promise<AgentTool[]> {
  const { tools } = await client.listTools();
  return tools
    .filter((tool) => !filter || filter(tool.name, server))
    .map((tool) => ({
      name: `${server}__${tool.name}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      description: tool.description ?? tool.title ?? tool.name,
      parameters: tool.inputSchema as Record<string, unknown>,
      readOnly: tool.annotations?.readOnlyHint === true,
      invoke: async (args) =>
        toToolOutput((await client.callTool({ name: tool.name, arguments: args })) as CallToolResult),
    }));
}

export interface ConnectedServers {
  tools: AgentTool[];
  close(): Promise<void>;
}

/** Starts the named servers from .mcp.json over stdio and collects their tools. */
export async function connectServers(
  configPath: string,
  names: readonly string[],
  {
    filter,
    verbose = false,
    env = {},
    clientName = 'ollama-agent',
  }: {
    filter?: (toolName: string, server: string) => boolean;
    verbose?: boolean;
    /** Extra variables for every child server; they win over .env (used to narrow scope per goal). */
    env?: Record<string, string>;
    clientName?: string;
  } = {},
): Promise<ConnectedServers> {
  const config = await readMcpConfig(configPath);
  const clients: Client[] = [];
  const tools: AgentTool[] = [];
  try {
    for (const name of names) {
      const server = config[name];
      if (!server) {
        throw new Error(`Server "${name}" not found in ${configPath}. Available: ${Object.keys(config).join(', ')}.`);
      }
      const transport = new StdioClientTransport({
        command: server.command,
        args: server.args ?? [],
        env: { ...(process.env as Record<string, string>), ...server.env, ...env },
        cwd: dirname(configPath),
        stderr: verbose ? 'inherit' : 'ignore',
      });
      const client = new Client({ name: clientName, version: '0.1.0' });
      await client.connect(transport);
      clients.push(client);
      tools.push(...(await toolsFromClient(client, name, filter)));
    }
  } catch (error) {
    await Promise.allSettled(clients.map((c) => c.close()));
    throw error;
  }
  return {
    tools,
    close: async () => {
      await Promise.allSettled(clients.map((c) => c.close()));
    },
  };
}
