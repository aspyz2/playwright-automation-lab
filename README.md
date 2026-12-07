# playwright-automation-lab

[![Playwright Tests](https://github.com/aspyz2/playwright-automation-lab/actions/workflows/playwright.yml/badge.svg)](https://github.com/aspyz2/playwright-automation-lab/actions/workflows/playwright.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?logo=playwright&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-stdio-6B4FBB)

Browser test automation with Playwright, plus two MCP servers that let an AI
**drive a web browser** and **operate a VirtualBox VM** through screenshots and
the keyboard. The same servers serve Claude Code and a **local open model**
(Llama, Qwen, ...) running on Ollama.

> 🇧🇷 [Resumo em português](#resumo-em-português) no final.

## What's inside

| Part | What it shows |
|------|---------------|
| **E2E suite** (`tests/e2e`, `pages/`) | 18 tests against [saucedemo.com](https://www.saucedemo.com) on Chromium, Firefox and a Pixel 7 profile: login, cart, full checkout with totals check, sorting, basic accessibility (ARIA snapshot, accessible names) and visual regression. Page Object Model, custom fixtures, no raw selectors in specs. |
| **CI** (`.github/workflows`) | GitHub Actions on every push/PR, type check, HTML report published as an artifact. |
| **Playwright MCP** (`.mcp.json`) | `@playwright/mcp` registered for Claude Code: "open X and extract Y" from the chat. [Docs](docs/playwright-mcp.md) |
| **VirtualBox MCP** (`mcp/`) | A custom MCP server around `VBoxManage`: list/start VMs, take screenshots, type text and press key combos, limited to an allowlist. [Docs](docs/virtualbox-mcp.md) |
| **Ollama agent** (`mcp/ollama-agent.ts`) | A tool-calling loop that lets a local model use the same `.mcp.json` servers, with approval prompts for state-changing tools and screenshots for vision models. [Docs](docs/ollama-agent.md) |
| **Unit tests** (`tests/unit`) | 31 browser-free tests: the VirtualBox server through a real MCP client against a fake `VBoxManage`, and the Ollama agent loop against a scripted model. |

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
        CC["Claude Code"]
        OA["ollama-agent.ts"] <--> OL[("Ollama<br/>local model")]
    end

    subgraph MCP["MCP servers (stdio, from .mcp.json)"]
        PMCP["@playwright/mcp"]
        VMCP["virtualbox-server.ts<br/>allowlist + key map"]
    end

    PT --> SPECS
    POM --> SITE[("saucedemo.com")]
    CC -- tools --> PMCP --> BROWSER["Chrome"] --> WEB[("any website")]
    CC -- tools --> VMCP -- "execFile, no shell" --> VBM["VBoxManage"] --> VM[("allowlisted VM")]
    OA -- tools --> PMCP
    OA -- tools --> VMCP
    GHA["GitHub Actions"] --> PT
```

```text
.
├── .github/workflows/playwright.yml   CI: install, type check, test, upload report
├── .mcp.json                          MCP servers for Claude Code
├── docs/                              Playwright MCP + VirtualBox MCP guides
├── mcp/
│   ├── virtualbox-server.ts           stdio entry point
│   ├── virtualbox/                    server, VBoxManage wrapper, allowlist, scancodes
│   ├── ollama-agent.ts                CLI: local model + MCP servers
│   └── ollama/                        Ollama client, agent loop, MCP tool adapter
├── pages/                             Page Objects (+ shared header component)
├── tests/
│   ├── e2e/                           browser specs (+ visual baselines)
│   ├── fixtures/                      typed fixtures and .env access
│   └── unit/                          MCP server tests, no browser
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

## Test report

![HTML report overview: 57 tests passed](docs/images/report-overview.png)

![Steps of the checkout test, each mapped to a Page Object line](docs/images/report-test-detail.png)

## Design decisions

- **Selectors**: `getByRole` first, `getByTestId` (`data-test`) second; CSS only for a structural container in one Page Object.
- **Fixtures over `beforeEach`**: `loggedIn` gives a ready inventory page; Page Objects are injected, specs stay declarative.
- **Assert behavior, not just presence**: the checkout test recomputes subtotal and `subtotal + tax = total` from the page's own numbers.
- **Least privilege for the VM server**: five tools, no power off / delete / snapshot / settings, allowlist checked before any `VBoxManage` call, `execFile` with an argument array so typed text can never become shell syntax.
- **One tool contract, many clients**: `.mcp.json` is the single source of truth; the Ollama agent reads it, so Claude Code and the local model always see the same servers and the same allowlist.
- **Human in the loop for local models**: the MCP `readOnlyHint` decides what runs freely and what needs a `y/N`.
- **Testable by construction**: the MCP server receives its `VBoxManage` runner as a dependency, so the full tool surface is tested through `InMemoryTransport` without VirtualBox.

## What I learned

- **Accessibility markup changes break tests in a good way.** saucedemo now exposes product images and titles as `button "View details for …"`; my count of buttons per card failed. Tests built on roles notice real accessibility changes that CSS selectors would ignore.
- **Visual tests are platform-bound.** Font rendering differs between Windows and Linux, so baselines need an OS suffix and a deliberate way to generate them in CI.
- **"Works headless" is not "the browser works".** On my Windows machine the Playwright-downloaded Chromium and Firefox builds failed to launch (a Windows side-by-side assembly error) while the headless shell and the installed Chrome were fine. The Windows event log, not the test output, held the answer.
- **In an MCP stdio server, stdout belongs to the protocol.** Any stray `console.log`, including a library's banner, corrupts the stream. Logs go to stderr, and `dotenv` runs in quiet mode.
- **A real smoke test still matters with good unit tests.** Every unit test passed, yet the first run against real VirtualBox could not find `VBoxManage.exe`: the default Windows path had lost its backslashes (`'C:\Program…'` is valid TypeScript with a different meaning). Building paths with `path.win32.join` and testing the resolver closed that gap.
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

**Como rodar:** `npm install`, `npx playwright install chromium firefox`,
`cp .env.example .env` e depois `npx playwright test`. Os detalhes de cada fase
estão nas seções acima e em [`docs/`](docs/).
