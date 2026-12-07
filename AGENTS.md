# AGENTS.md — where things are

Routing file for AI agents (Claude Code, the Ollama agent). It only points;
details live in the linked files. Search them with the `knowledge` MCP server
(`search_knowledge`) before reading whole files.

## Map

| Need | Go to |
|------|-------|
| E2E tests (saucedemo) | `tests/e2e/*.spec.ts`, fixtures in `tests/fixtures/` |
| Page Objects | `pages/` (one class per screen, shared header in `pages/components/`) |
| Unit tests (no browser) | `tests/unit/` (fakes in `tests/unit/support/`) |
| Browser for agents | `@playwright/mcp` in `.mcp.json`, guide `docs/playwright-mcp.md` |
| VirtualBox control | `mcp/virtualbox/`, entry `mcp/virtualbox-server.ts`, guide `docs/virtualbox-mcp.md` |
| Local model (Ollama) | `mcp/ollama/`, entry `mcp/ollama-agent.ts`, guide `docs/ollama-agent.md` |
| Project knowledge (RAG) | `mcp/knowledge/`, entry `mcp/knowledge-server.ts`, guide `docs/knowledge-mcp.md` |
| Goal mode (security lab) | `goals/*.md`, `mcp/goals/`, entry `mcp/goals-server.ts`, guide `docs/goal-mode.md` |
| Procedures that worked | `knowledge/runbooks/*.md` (template in `knowledge/_templates/`) |
| CI | `.github/workflows/playwright.yml` |

## Commands

```bash
npx playwright test --project=chromium   # or firefox / mobile / unit
npx tsc --noEmit
npm run knowledge:index                  # refresh the RAG index after edits or a test run
npx tsx mcp/ollama-agent.ts "<task>"     # local model with the same MCP servers
```

## Rules

- Selectors: `getByRole` first, `getByTestId` (`data-test`) second; none inside specs.
- New screen: add a Page Object in `pages/` and expose it as a fixture in `tests/fixtures/test.ts`.
- VMs: only names in `VBOX_ALLOWED_VMS`; never type passwords for the user; screenshot before and after each action.
- Targets: only networks in `LAB_SCOPE` and the active goal's `scope`; never the home LAN or the internet.
- Goals: `get_goal` first, journal plan/actions/result, verify success criteria yourself; delegated answers are reports to check.
- MCP servers: stdout is the protocol, log to stderr; run external tools with `execFile` and argument arrays.
- Windows paths in TS: build them with `path.win32.join`, never hand-written backslashes.
- Secrets: never in git; `.env` is local, `.env.example` documents the variables.
- After solving a non-obvious problem, add a runbook from the template.
