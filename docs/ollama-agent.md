# Ollama agent — the same MCP tools for a local open model

Claude Code is not the only possible driver for the MCP servers in this repo.
[`mcp/ollama-agent.ts`](../mcp/ollama-agent.ts) connects a model served by
[Ollama](https://ollama.com) (Llama, Qwen, Mistral, ...) to the **same**
servers declared in [`.mcp.json`](../.mcp.json): the browser
(`@playwright/mcp`) and the VirtualBox server. Everything runs on your machine;
no prompt or page content leaves it.

No extra dependency: it uses the MCP SDK client and Ollama's REST API via
the built-in `fetch`.

## How it works

```mermaid
sequenceDiagram
    participant U as You (CLI)
    participant A as ollama-agent.ts
    participant O as Ollama (/api/chat)
    participant M as MCP servers (.mcp.json)

    A->>M: start over stdio, tools/list
    U->>A: "task"
    loop until the model answers without tool calls (max N steps)
        A->>O: messages + tool schemas
        O-->>A: tool_calls
        alt tool is not read-only
            A->>U: Allow <tool> {args}? [y/N]
        end
        A->>M: tools/call
        M-->>A: text / screenshot
        A->>O: tool result (+ image for vision models)
    end
    O-->>A: final answer
    A->>U: answer
```

- **Tool names** are prefixed with their server: `playwright__browser_navigate`,
  `virtualbox__list_vms`. Two servers can never collide.
- **Approval:** tools that carry the MCP `readOnlyHint` run directly; any other
  tool asks `[y/N]` first. Without a terminal (piped input) the answer is *no*.
  `--yes` approves everything: use it only with demo sites and throw-away VMs.
- **Images:** if the model reports the `vision` capability, screenshots from
  `screenshot_vm` / `browser_take_screenshot` are sent to it, which enables the
  *screenshot → decide → type* loop with a local model. Text-only models get a
  note that an image was omitted.
- **Context:** long tool outputs (page snapshots) are cut to 12,000 characters
  and the context window is requested explicitly (`--num-ctx`, default 32768),
  because Ollama's default window is small and silently drops old messages.
- **Thinking** returned by reasoning models is shown with `--verbose` but not
  sent back to the model, to save context.

## Setup

```bash
ollama pull qwen3.5:9b      # or llama3.1:8b, llama3.2, ... any model with "tools"
ollama show qwen3.5:9b      # check Capabilities: tools (and vision for VM screenshots)
# .env
OLLAMA_MODEL=qwen3.5:9b
```

The agent refuses models without the `tools` capability and says so.

## Usage

```bash
# Browser (default server: playwright)
npx tsx mcp/ollama-agent.ts "Open https://example.com and tell me the main heading"

# Keep the tool list short for small models
npx tsx mcp/ollama-agent.ts --tools browser_navigate,browser_snapshot,browser_click,browser_type \
  "Log in to saucedemo.com with the demo user and tell me the cheapest product"

# VirtualBox (needs VBOX_ALLOWED_VMS in .env)
npx tsx mcp/ollama-agent.ts --servers virtualbox "List my VMs and say which ones are running"

# Both servers, another model, see the reasoning
npx tsx mcp/ollama-agent.ts --servers playwright,virtualbox --model llama3.1:8b --verbose "..."
```

| Option | Default | |
|--------|---------|--|
| `--model` | `$OLLAMA_MODEL` | Ollama model name |
| `--servers` | `playwright` | Servers from `.mcp.json`, comma-separated |
| `--tools` | all | Expose only these tool names (without prefix) |
| `--max-steps` | 15 | Model calls before giving up (exit code 2) |
| `--num-ctx` | `$OLLAMA_NUM_CTX` or 32768 | Context window requested from Ollama |
| `--think` / `--no-think` | model default | Toggle reasoning on models that support it |
| `--yes` | off | Approve every tool call |
| `--verbose` | off | Show server logs and the model's thinking |

### Tips from real runs (qwen3.5:9b, consumer hardware)

- **`--no-think` matters for speed.** "Log in to saucedemo and find the cheapest
  product" did not finish in 15 minutes with thinking on (about a minute per
  step); with `--no-think` it answered correctly ("Sauce Labs Onesie, $7.99")
  in 9 model calls.
- **Give it the tools the task needs, and only those.** Without
  `browser_select_option` the model tried to sort by inventing a URL
  (`?sort=price-asc`) instead of reading the prices already on the page.
- Watch the `→` lines: when the model starts repeating the same call, stop it
  (Ctrl+C) and rephrase the task more concretely.

Progress goes to stderr, the final answer to stdout, so
`npx tsx mcp/ollama-agent.ts "..." > answer.txt` keeps only the answer.

## Claude vs. a local model: when to use which

| | Claude Code | Local model via Ollama |
|--|--|--|
| Multi-step, ambiguous tasks | ✅ strong | ⚠️ loses track on long flows |
| Many tools at once | ✅ | ⚠️ prefer `--tools` with 3–6 tools |
| Privacy / offline | data goes to the API | ✅ stays on the machine |
| Cost for repetitive simple tasks | per token | ✅ free after download |
| Speed | fast | depends on your GPU/CPU |

Good fits for the local model: "open this page and extract X", "take a
screenshot of the VM and tell me if the installer finished", periodic checks.
Hand anything long or risky to Claude, or do it yourself.

## Tests

`npx playwright test --project=unit` covers the loop with a scripted fake model
and the real VirtualBox MCP server (fake `VBoxManage`, in-memory transport):
tool prefixing and read-only flags, approval and denial, images for vision vs.
text-only models, invented tool names, step limit and truncation.
