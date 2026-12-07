# playwright-automation-lab

[![Playwright Tests](https://github.com/aspyz2/playwright-automation-lab/actions/workflows/playwright.yml/badge.svg)](https://github.com/aspyz2/playwright-automation-lab/actions/workflows/playwright.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?logo=playwright&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-stdio-6B4FBB)

Browser test automation with Playwright, plus **four MCP servers** that let an
AI **drive a web browser**, **operate a VirtualBox VM** through screenshots and
the keyboard, **search a cited memory** of the project (RAG), and **pursue a
goal** inside declared limits. The same servers serve Claude Code, Cursor and a
**local open model** (Llama, Qwen, ...) on Ollama. In **goal mode** you give an
objective and limits and Claude works toward it on its own, delegating steps to
the local model — built for authorized security research in an isolated lab.

> 📖 New here? **[docs/how-to-use.md](docs/how-to-use.md)** is the complete,
> everything-it-can-do guide.
>
> 🇧🇷 [Resumo em português](#resumo-em-português) no final.

### Why this project

A portfolio piece that goes past "I can write a test." It shows:

- **Test engineering** — Playwright E2E with a Page Object Model, typed
  fixtures, accessibility and visual regression, green in CI across Chromium,
  Firefox and mobile.
- **Building tools for AI, not just using them** — four MCP servers from
  scratch (TypeScript, stdio, the MCP SDK), each tested through a real MCP
  client with no external dependency.
- **Local + frontier models on one contract** — one `.mcp.json` drives Claude,
  Cursor and a local Ollama model; Claude orchestrates and delegates cheap
  steps to the local model.
- **Retrieval done honestly** — a hybrid RAG with an eval that compares four
  ranking modes and ships the one that measured best (100% hit@5), not the one
  that sounded best.
- **Security engineering with guardrails** — a VM allowlist, a network-scope
  check, goals that can only narrow limits, an append-only journal, and
  passwords always left to a human. Everything is scoped to your own isolated
  lab; nothing here targets third-party or production systems.

## What's inside

| Part | What it shows |
|------|---------------|
| **E2E suite** (`tests/e2e`, `pages/`) | 18 tests against [saucedemo.com](https://www.saucedemo.com) on Chromium, Firefox and a Pixel 7 profile: login, cart, full checkout with totals check, sorting, basic accessibility (ARIA snapshot, accessible names) and visual regression. Page Object Model, custom fixtures, no raw selectors in specs. |
| **CI** (`.github/workflows`) | GitHub Actions on every push/PR, type check, HTML report published as an artifact. |
| **Playwright MCP** (`.mcp.json`) | `@playwright/mcp` registered for Claude Code: "open X and extract Y" from the chat. [Docs](docs/playwright-mcp.md) |
| **VirtualBox MCP** (`mcp/`) | A custom MCP server around `VBoxManage`: list/start VMs, take screenshots, type text and press key combos, limited to an allowlist. [Docs](docs/virtualbox-mcp.md) |
| **Ollama agent** (`mcp/ollama-agent.ts`) | A tool-calling loop that lets a local model use the same `.mcp.json` servers, with approval prompts for state-changing tools and screenshots for vision models. [Docs](docs/ollama-agent.md) |
| **Knowledge MCP / RAG** (`mcp/knowledge/`) | Hybrid search (BM25 + local embeddings) over docs, code, runbooks and past test failures, with `path:line` citations. Measured: 100% hit@5 on a 26-question eval. [Docs](docs/knowledge-mcp.md) |
| **Goal mode** (`goals/`, `mcp/goals/`) | Goal files with objective, verifiable criteria, network scope and VM limits; Claude orchestrates, the local model runs delegated steps; append-only journal. `type_text` refuses targets outside `LAB_SCOPE`. [Docs](docs/goal-mode.md) |
| **Unit tests** (`tests/unit`) | 67 browser-free tests: the MCP servers through a real MCP client (fake `VBoxManage`, fake embeddings) and the Ollama agent loop against a scripted model. |

## Architecture

```mermaid
flowchart LR
    subgraph Dev["Developer / CI"]
        PT["npx playwright test"]
    end

    subgraph Suite["E2E suite"]
        SPECS["specs<br/>tests/e2e"] --> FIX["fixtures<br/>tests/fixtures"]
        FIX --> POM["Page Objects<br/>pages/"]
    end

    subgraph AI["AI clients"]
        CC["Claude Code / Cursor"]
        OA["ollama-agent.ts"] <--> OL[("Ollama<br/>local model")]
    end

    subgraph MCP["MCP servers (stdio, from .mcp.json)"]
        PMCP["@playwright/mcp"]
        VMCP["virtualbox-server.ts<br/>allowlist + key map"]
        KMCP["knowledge-server.ts<br/>hybrid RAG + citations"]
        GMCP["goals-server.ts<br/>goals, journal, delegate"]
    end

    PT --> SPECS
    POM --> SITE[("saucedemo.com")]
    CC -- tools --> PMCP --> BROWSER["Chrome"] --> WEB[("any website")]
    CC -- tools --> VMCP -- "execFile, no shell" --> VBM["VBoxManage"] --> VM[("allowlisted VM")] --> LAB[("isolated lab network<br/>LAB_SCOPE")]
    OA -- tools --> PMCP
    OA -- tools --> VMCP
    CC -- tools --> KMCP
    OA -- tools --> KMCP
    KMCP --> IDX[(".knowledge/index.json<br/>docs, code, runbooks, failures")]
    KMCP -- "/api/embed" --> OL
    CC -- tools --> GMCP
    GMCP -- "delegate_to_local_model" --> OL
    GMCP --> GF[("goals/*.md<br/>goals/runs/ journal")]
    GHA["GitHub Actions"] --> PT
```

```text
.
├── .github/workflows/playwright.yml   CI: install, type check, test, upload report
├── .mcp.json                          MCP servers for Claude Code
├── .cursor/mcp.json                   the same servers for Cursor
├── AGENTS.md                          routing file for AI agents (indexed first)
├── docs/                              guides: Playwright MCP, VirtualBox, Ollama agent, knowledge, goal mode
├── goals/                             goal files (+ template); runs/ holds journals (git-ignored)
├── knowledge/runbooks/                verified procedures (+ template)
├── mcp/
│   ├── virtualbox-server.ts           stdio entry point
│   ├── virtualbox/                    server, VBoxManage wrapper, allowlist, lab scope, scancodes
│   ├── ollama-agent.ts                CLI: local model + MCP servers
│   ├── ollama/                        Ollama client, agent loop, MCP tool adapter
│   ├── knowledge-server.ts            RAG MCP server (+ knowledge-cli.ts)
│   ├── knowledge/                     chunker, BM25, embedder, index, server
│   ├── goals-server.ts                goal mode MCP server
│   └── goals/                         goal parser, journal, delegation to the local model
├── pages/                             Page Objects (+ shared header component)
├── tests/
│   ├── e2e/                           browser specs (+ visual baselines)
│   ├── fixtures/                      typed fixtures and .env access
│   ├── unit/                          MCP server tests, no browser
│   └── eval/rag-golden.json           golden questions for the RAG eval
└── playwright.config.ts               chromium, firefox, mobile (Pixel 7), unit
```

## Running it from scratch

Requirements: Node.js 20+ (developed on 24), Git. VirtualBox only for the VM part.

### 1. Setup

```bash
git clone https://github.com/aspyz2/playwright-automation-lab.git
cd playwright-automation-lab
npm install
npx playwright install chromium firefox
cp .env.example .env        # public saucedemo demo credentials, nothing secret
```

### 2. E2E tests

```bash
npx playwright test                    # all projects
npx playwright test --project=chromium # or firefox / mobile / unit
npx playwright show-report             # open the HTML report
npx tsc --noEmit                       # strict type check
```

Visual baselines are per OS (`*-win32.png`, `*-linux.png`). After an
intentional UI change: `npx playwright test visual --update-snapshots`.
In CI, missing Linux baselines are generated and uploaded as the
`linux-visual-baselines` artifact; commit them to make CI compare against them.

### 3. Playwright MCP (browser for Claude)

Open Claude Code in the repo root and approve the `playwright` server from
`.mcp.json`. Then ask, for example: *"Open saucedemo.com, log in with the demo
user and list the three cheapest products."*
See [docs/playwright-mcp.md](docs/playwright-mcp.md) for flags, limits and
security notes. The config uses `cmd /c npx` (Windows); on macOS/Linux use
`npx` directly.

### 4. VirtualBox MCP

```bash
VBoxManage list vms                       # find the exact VM name
# .env
VBOX_ALLOWED_VMS=Ubuntu Lab
npx tsx mcp/virtualbox-server.ts          # starts on stdio
npx @modelcontextprotocol/inspector npx tsx mcp/virtualbox-server.ts   # try it in a UI
npx playwright test --project=unit        # no VM needed
```

Then approve the `virtualbox` server in Claude Code and ask: *"Start Ubuntu Lab,
take a screenshot and tell me what's on screen."* The control loop
(screenshot → decide → type) is described in
[docs/virtualbox-mcp.md](docs/virtualbox-mcp.md).

### 5. Local model via Ollama

```bash
ollama pull qwen3.5:9b                    # any model with tool calling; vision for VM screenshots
# .env
OLLAMA_MODEL=qwen3.5:9b
npx tsx mcp/ollama-agent.ts "Open https://example.com and tell me the main heading"
npx tsx mcp/ollama-agent.ts --servers virtualbox "List my VMs"
```

State-changing tools ask `[y/N]` before running. Options, limits and a
Claude-vs-local comparison: [docs/ollama-agent.md](docs/ollama-agent.md).

### 6. Knowledge (RAG)

```bash
ollama pull qwen3-embedding:0.6b
npm run knowledge:index                   # re-run after edits or a test run (only changes are re-embedded)
npm run knowledge:search -- "how does the allowlist refuse a VM?"
npm run eval:rag                          # hit@5 / MRR for bm25, vector, rrf, hybrid
npx tsx mcp/ollama-agent.ts --servers knowledge --no-think "How are VM screenshots returned? Cite files."
```

Details, eval table and design notes: [docs/knowledge-mcp.md](docs/knowledge-mcp.md).

### 7. Goal mode (security lab)

```bash
# 1. isolate the lab first: knowledge/runbooks/lab-network-isolation.md
# 2. .env
LAB_SCOPE=192.168.56.0/24
# 3. copy goals/_template.md to goals/<name>.md, fill it in, set status: active
```

Then, in Claude Code or Cursor: *"Work on goal lab-recon."* Claude reads the
goal, acts inside its scope, delegates steps to the local model and verifies
the success criteria; everything lands in `goals/runs/<name>.md`.
Limits and roles: [docs/goal-mode.md](docs/goal-mode.md).

## Test report

![HTML report overview: 57 tests passed](docs/images/report-overview.png)

![Steps of the checkout test, each mapped to a Page Object line](docs/images/report-test-detail.png)

## Design decisions

- **Selectors**: `getByRole` first, `getByTestId` (`data-test`) second; CSS only for a structural container in one Page Object.
- **Fixtures over `beforeEach`**: `loggedIn` gives a ready inventory page; Page Objects are injected, specs stay declarative.
- **Assert behavior, not just presence**: the checkout test recomputes subtotal and `subtotal + tax = total` from the page's own numbers.
- **Least privilege for the VM server**: six tools, no power off / delete / snapshot / settings, allowlist checked before any `VBoxManage` call, `execFile` with an argument array so typed text can never become shell syntax.
- **One tool contract, many clients**: `.mcp.json` is the single source of truth; the Ollama agent reads it, so Claude Code and the local model always see the same servers and the same allowlist.
- **Measured retrieval, not assumed**: the RAG eval compares keyword, vector, rank fusion and score fusion on golden questions; the default is the one that won.
- **Curated knowledge over ceremony**: from ICM only a short `AGENTS.md` and runbooks were adopted, because they improve retrieval; per-folder context files and numbered folders were not.
- **Human in the loop for local models**: the MCP `readOnlyHint` decides what runs freely and what needs a `y/N`.
- **Autonomy with layered limits**: in goal mode the network isolation, `.env`, the goal file and the tools each narrow what can be done; a goal can never widen `.env`, and the local model gets only the tools the goal lists.
- **Testable by construction**: the MCP server receives its `VBoxManage` runner as a dependency, so the full tool surface is tested through `InMemoryTransport` without VirtualBox.

## What I learned

- **Accessibility markup changes break tests in a good way.** saucedemo now exposes product images and titles as `button "View details for …"`; my count of buttons per card failed. Tests built on roles notice real accessibility changes that CSS selectors would ignore.
- **Visual tests are platform-bound.** Font rendering differs between Windows and Linux, so baselines need an OS suffix and a deliberate way to generate them in CI.
- **"Works headless" is not "the browser works".** On my Windows machine the Playwright-downloaded Chromium and Firefox builds failed to launch (a Windows side-by-side assembly error) while the headless shell and the installed Chrome were fine. The Windows event log, not the test output, held the answer.
- **In an MCP stdio server, stdout belongs to the protocol.** Any stray `console.log`, including a library's banner, corrupts the stream. Logs go to stderr, and `dotenv` runs in quiet mode.
- **A real smoke test still matters with good unit tests.** Every unit test passed, yet the first run against real VirtualBox could not find `VBoxManage.exe`: the default Windows path had lost its backslashes (`'C:\Program…'` is valid TypeScript with a different meaning). Building paths with `path.win32.join` and testing the resolver closed that gap.
- **Rank fusion can hide the best exact match.** My first hybrid search used Reciprocal Rank Fusion and scored *worse* than vectors alone: RRF only sees positions, so a chunk that BM25 matched exactly but the embedding ranked low fell out of the top 5. Averaging normalized scores fixed it (92% → 100% hit@5). Without the eval I would have shipped the worse one.
- **Tooling assumptions age.** TypeScript 7 no longer ships a stable JavaScript compiler API, so the code chunker became a small line scanner over consistently formatted code.
- **Keyboard automation is lower level than it looks.** `keyboardputscancode` takes PC/AT set-1 scancodes: release is `code | 0x80`, arrow keys need an `e0` prefix, and modifiers must be released in reverse order.

---

## Resumo em português

Projeto de portfólio que reúne **automação de testes com Playwright** e
**servidores MCP** para dar novas capacidades a um assistente de IA (Claude Code):

- **Testes E2E** no saucedemo.com em Chromium, Firefox e mobile (Pixel 7): login, carrinho, checkout com conferência de totais, ordenação, acessibilidade básica e teste visual. Page Object Model, fixtures tipadas e nenhum seletor solto nos testes.
- **CI** no GitHub Actions, com o relatório HTML publicado como artifact.
- **Playwright MCP**: o Claude abre sites e extrai informações direto do chat.
- **MCP do VirtualBox**: servidor próprio que lista e liga VMs, tira screenshot e digita, só em VMs de uma allowlist, sem ferramentas destrutivas e sem shell.
- **Agente com Ollama**: um modelo aberto local (Llama, Qwen…) usa os mesmos servidores MCP, pedindo confirmação antes de qualquer ação que altere algo.
- **Goal mode**: você escreve um objetivo com critérios verificáveis e limites (rede, VMs, ferramentas); o Claude orquestra sozinho dentro desses limites, delega passos ao modelo local e registra tudo num diário. Feito para pesquisa de segurança autorizada em laboratório isolado (VMs vulneráveis e switches/roteadores próprios).
- **RAG local (servidor `knowledge`)**: busca híbrida (palavras + embeddings locais) em docs, código, runbooks e histórico de falhas de teste, sempre citando arquivo e linhas. Na avaliação com 26 perguntas, acertou 100% no top 5.

**Como rodar:** `npm install`, `npx playwright install chromium firefox`,
`cp .env.example .env` e depois `npx playwright test`. Os detalhes de cada fase
estão nas seções acima e em [`docs/`](docs/).
