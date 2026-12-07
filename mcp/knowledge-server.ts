/**
 * Knowledge MCP server (stdio): RAG over this repository.
 *
 * Tools: search_knowledge, get_chunk (read-only) and reindex. Embeddings come
 * from a local Ollama model; the index is a JSON file in .knowledge/.
 *
 * Run: npx tsx mcp/knowledge-server.ts
 */
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { knowledgeSettings } from './knowledge/settings';
import { createKnowledgeServer } from './knowledge/server';

const root = fileURLToPath(new URL('..', import.meta.url));
config({ path: `${root}.env`, quiet: true });

const settings = knowledgeSettings(root);
const server = createKnowledgeServer(settings);
await server.connect(new StdioServerTransport());

// stdout carries the MCP protocol; diagnostics go to stderr.
console.error(`[knowledge-mcp] ready. Embeddings: ${settings.embedder.model} (${settings.embedder.dims} dims). Index: ${settings.indexPath}`);
