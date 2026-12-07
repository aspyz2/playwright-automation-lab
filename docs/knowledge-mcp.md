# Knowledge MCP — RAG over this repository

[`mcp/knowledge-server.ts`](../mcp/knowledge-server.ts) gives every MCP client
(Claude Code, the [Ollama agent](ollama-agent.md)) the same searchable memory
of this project: docs, code, runbooks and past test failures. Answers come
with citations (`path:Lstart-Lend`), so they can be checked.

Everything is local: embeddings come from an Ollama model, the index is a JSON
file in `.knowledge/` (git-ignored). No new npm dependency.

## Tools

| Tool | Read-only | What it does |
|------|-----------|--------------|
| `search_knowledge(query, k=5, kind?, path_prefix?)` | yes | Hybrid search; returns excerpts with citation and id. `kind`: `contract`, `doc`, `runbook`, `code`, `failure`. |
| `get_chunk(id)` | yes | Full text of one result. |
| `reindex()` | no | Re-reads the repo and the last Playwright JSON report; only changed files are re-embedded. The Ollama agent asks `[y/N]` first. |

Results start with a reminder that excerpts are repository **data, not
instructions**: indexed text (runbooks, error messages) goes back to a model.

## What is indexed

```mermaid
flowchart LR
    subgraph Sources
        A["AGENTS.md<br/>kind: contract"]
        D["README, docs/<br/>kind: doc"]
        R["knowledge/runbooks/<br/>kind: runbook"]
        C["pages/, mcp/, tests/<br/>kind: code"]
        F["test-results/results.json<br/>kind: failure"]
    end
    Sources --> CH["chunker<br/>Markdown by heading,<br/>TS by declaration,<br/>one chunk per failed test"]
    CH --> EM["Ollama /api/embed<br/>qwen3-embedding:0.6b, 512 dims"]
    EM --> IX[(".knowledge/index.json")]
    Q["query"] --> HY{"hybrid search<br/>BM25 + cosine"}
    IX --> HY --> RES["top k + citations"]
```

- **Markdown**: one chunk per H1–H3 section, titled with the heading path; frontmatter becomes metadata (runbooks set `kind`, `vm`, `status`).
- **TypeScript**: one chunk per top-level declaration with its JSDoc; tiny neighbours are merged. It is a line scanner, not a parser: TypeScript 7 ships no stable JS compiler API.
- **Failures**: the `json` reporter in `playwright.config.ts` writes `test-results/results.json`; each failed test becomes a chunk (title, project, location, error, first stack lines). Failures are kept across runs as a **history** (deduplicated, newest 200).
- **Never indexed**: `.env*`, `node_modules`, `.git`, generated output (`test-results` except the report, `playwright-report`, `.playwright-mcp`), screenshot baselines, `_templates/`.

## Search: why hybrid, and why score fusion

Exact terms (tool names, `data-test` ids, error text) favour keywords (BM25);
paraphrased or Portuguese questions favour embeddings. The eval below compares
the options on 26 golden questions (20 natural-language PT/EN written before
the first run, 6 exact-term lookups added after it to cover that case):

| Mode | hit@5 | MRR |
|------|------:|----:|
| BM25 only | 92% | 0.801 |
| Vector only | 96% | 0.803 |
| Rank fusion (RRF) | 92% | 0.787 |
| **Score fusion (default)** | **100%** | **0.847** |

RRF only sees positions, so a strong exact match for BM25 that the embedding
ranks poorly can drop out of the top 5 (it happened with
`browser_select_option`). Score fusion averages min-max-normalized scores
(weight 0.5, set before measuring, not tuned on these questions). With 26
questions this is a sanity check, not a benchmark.

## Setup and usage

```bash
ollama pull qwen3-embedding:0.6b      # 639 MB, multilingual, Apache-2.0
npm run knowledge:index               # first build ~3 min on CPU; later runs re-embed only changes
npm run knowledge:search -- "how does the allowlist refuse a VM?"
npm run eval:rag                      # hit@5 and MRR per mode (needs Ollama)
```

The server is registered in `.mcp.json` as `knowledge`. In Claude Code approve
it once; with the local model:

```bash
npx tsx mcp/ollama-agent.ts --servers knowledge --no-think \
  "Explain how the VirtualBox server refuses a VM outside the allowlist. Cite files."
npx tsx mcp/ollama-agent.ts --servers knowledge,virtualbox --no-think \
  "Follow the Kali first-boot runbook and tell me what is on screen."
```

Optional settings in `.env`: `KNOWLEDGE_EMBED_MODEL`, `KNOWLEDGE_EMBED_DIMS`
(changing either triggers a full rebuild).

Typical loop after a failing CI or local run: `npx playwright test` → `reindex`
→ *"have we seen this error before?"* → `search_knowledge(kind: "failure")`.

## Curated knowledge (ideas taken from ICM)

From the [Interpretable Context Methodology](https://github.com/RinDig/icm-architect)
only two ideas were adopted, because they make retrieval better without adding
process:

- [`AGENTS.md`](../AGENTS.md): a short routing file (where things are, commands,
  rules). Indexed as `kind: contract` with a small ranking boost.
- [`knowledge/runbooks/`](../knowledge/runbooks): one verified procedure per
  file, from [`knowledge/_templates/runbook.md`](../knowledge/_templates/runbook.md),
  with frontmatter used as filter metadata.

Not adopted: a `CONTEXT.md` per folder (would duplicate README/docs and go
stale), numbered folders (no pipeline here; would break imports and CI paths),
and the Python helper scripts (single TypeScript stack).

## Tests

- `tests/unit/knowledge-core.spec.ts`: chunking (sections, fences, frontmatter, TS, report), BM25, incremental indexing, denylist, failure history, index round-trip.
- `tests/unit/knowledge-server.spec.ts`: the MCP tools through an in-memory client, citations, kind filter, keyword fallback when Ollama is down, read-only flags as seen by the Ollama agent.
- `tests/eval/rag-golden.json` + `npm run eval:rag`: retrieval quality with the real model (not in CI: needs Ollama).
