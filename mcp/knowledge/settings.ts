import { join } from 'node:path';
import { createOllamaEmbedder, type Embedder } from './embedder';

/** Shared by the MCP server and the CLI so both read the same index. */
export function knowledgeSettings(root: string, env: NodeJS.ProcessEnv = process.env): {
  root: string;
  indexPath: string;
  embedder: Embedder;
} {
  const dims = Number(env.KNOWLEDGE_EMBED_DIMS ?? 512);
  if (!Number.isInteger(dims) || dims < 32) throw new Error('KNOWLEDGE_EMBED_DIMS must be an integer >= 32.');
  return {
    root,
    indexPath: join(root, '.knowledge', 'index.json'),
    embedder: createOllamaEmbedder({ model: env.KNOWLEDGE_EMBED_MODEL ?? 'qwen3-embedding:0.6b', dims, host: env.OLLAMA_HOST }),
  };
}
