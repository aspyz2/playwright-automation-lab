# How to use this lab

Everything this project can do, in one place: the browser test suite, the four
MCP servers, the local-model agent, the RAG memory, and goal mode for
authorized security research in your own lab. Each MCP server is independent,
so you can use only the parts you need.

> 🇧🇷 Resumo rápido ao final em [Começo rápido](#começo-rápido-pt).

## Contents

1. [Install once](#1-install-once)
2. [E2E browser tests](#2-e2e-browser-tests)
3. [Playwright MCP — a browser for the AI](#3-playwright-mcp--a-browser-for-the-ai)
4. [VirtualBox MCP — operate a VM](#4-virtualbox-mcp--operate-a-vm)
5. [Local model via Ollama](#5-local-model-via-ollama)
6. [Knowledge MCP — cited project memory (RAG)](#6-knowledge-mcp--cited-project-memory-rag)
7. [Goal mode — objective + freedom inside limits](#7-goal-mode--objective--freedom-inside-limits)
8. [The security lab (VMs, networks, WiFi)](#8-the-security-lab-vms-networks-wifi)
9. [Using it from Cursor](#9-using-it-from-cursor)
10. [Safety model, in one page](#10-safety-model-in-one-page)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Install once

Node.js 20+ and Git. VirtualBox only for the VM parts; Ollama only for the
local model and RAG embeddings.

```bash
git clone https://github.com/aspyz2/playwright-automation-lab.git
cd playwright-automation-lab
npm install
npx playwright install chromium firefox
cp .env.example .env          # edit it; see each section below
npx tsc --noEmit              # type check
npx playwright test --project=unit   # 68 browser-free tests, no VM/Ollama needed
```

`.env` holds everything configurable. Nothing secret lives in git; `.env` is
local and `.env.example` documents every variable.

| Variable | Used by | Meaning |
|----------|---------|---------|
| `BASE_URL`, `SAUCE_*` | E2E tests | saucedemo public demo creds |
| `VBOX_ALLOWED_VMS` | VirtualBox MCP | exact VM names that may be controlled (comma-separated) |
| `LAB_SCOPE` | VirtualBox MCP | lab networks that may be targeted (CIDRs/IPs/hosts) |
| `VBOX_MANAGE_PATH` | VirtualBox MCP | path to `VBoxManage` if not on PATH |
| `OLLAMA_MODEL`, `OLLAMA_HOST`, `OLLAMA_NUM_CTX` | Ollama agent, goals | local model and server |
| `KNOWLEDGE_EMBED_MODEL`, `KNOWLEDGE_EMBED_DIMS` | Knowledge MCP | embedding model and size |

The MCP servers are registered in `.mcp.json` (Claude Code) and `.cursor/mcp.json`
(Cursor). On macOS/Linux replace `cmd /c npx` with `npx` in both.

---

## 2. E2E browser tests

Playwright tests against [saucedemo.com](https://www.saucedemo.com) with a Page
Object Model and typed fixtures.

```bash
npx playwright test                     # all projects
npx playwright test --project=chromium  # or firefox / mobile / unit
npx playwright show-report              # open the HTML report
npx playwright test visual --update-snapshots   # after an intended UI change
```

Projects: `chromium`, `firefox`, `mobile` (Pixel 7) and `unit` (browser-free,
tests the MCP servers). Visual baselines are per OS; CI generates and uploads
missing Linux baselines. Details: the E2E section of the
[README](../README.md).

---

## 3. Playwright MCP — a browser for the AI

Lets Claude (or Cursor, or the local model) drive a real browser from a prompt.

```bash
# registered in .mcp.json as "playwright"; nothing to run by hand
```

In Claude Code, open the repo and approve the `playwright` server, then ask:

> "Open saucedemo.com, log in with the demo user and list the three cheapest
> products."

Flags, limits and why it uses installed Chrome on Windows:
[docs/playwright-mcp.md](playwright-mcp.md).

---

## 4. VirtualBox MCP — operate a VM

A custom server around `VBoxManage`: list and start VMs, screenshot, type text,
press keys. Only VMs in `VBOX_ALLOWED_VMS` can be touched; there is no power-off,
delete, snapshot or settings tool.

```bash
VBoxManage list vms                    # find the exact name
# .env
VBOX_ALLOWED_VMS=kali-linux-2026.3-virtualbox-amd64
LAB_SCOPE=192.168.56.0/24              # optional; see section 8
npx tsx mcp/virtualbox-server.ts       # run standalone (stdio)
npx @modelcontextprotocol/inspector npx tsx mcp/virtualbox-server.ts   # try in a UI
```

| Tool | Does | Read-only |
|------|------|-----------|
| `list_vms` | every VM with running/allowed flags | yes |
| `lab_scope` | the allowed VMs and the `LAB_SCOPE` networks | yes |
| `start_vm(name, headless?)` | power on an allowed VM | no |
| `screenshot_vm(name)` | PNG of the screen | yes |
| `type_text(name, text)` | type a string (refuses out-of-scope targets) | no |
| `press_keys(name, keys[])` | key combos, e.g. `["Enter"]`, `["Ctrl+C"]` | no |

Example prompt after approving the `virtualbox` server:

> "Start kali-linux..., take a screenshot and tell me what's on screen."

The screenshot → decide → type loop and the key map:
[docs/virtualbox-mcp.md](virtualbox-mcp.md). First boot of Kali:
[kali-first-boot runbook](../knowledge/runbooks/kali-first-boot.md).

---

## 5. Local model via Ollama

Run the same MCP servers with a local open model instead of Claude.

```bash
ollama pull qwen3.5:9b                  # any model with tool calling
# .env
OLLAMA_MODEL=qwen3.5:9b
npx tsx mcp/ollama-agent.ts "Open https://example.com and tell me the main heading"
npx tsx mcp/ollama-agent.ts --servers virtualbox "List my VMs"
npx tsx mcp/ollama-agent.ts --servers knowledge --no-think "How are VM screenshots returned? Cite files."
```

Options: `--model`, `--servers`, `--tools`, `--max-steps`, `--num-ctx`,
`--think/--no-think`, `--yes`, `--verbose`. State-changing tools ask `[y/N]`
unless `--yes`. Vision models also read VM screenshots. Tip: on a 9B model use
`--no-think` on CPU — thinking can be very slow
([runbook](../knowledge/runbooks/ollama-agent-slow.md)). Full guide:
[docs/ollama-agent.md](ollama-agent.md).

---

## 6. Knowledge MCP — cited project memory (RAG)

Hybrid search (keywords + local embeddings) over docs, code, runbooks and past
test failures, with `path:line` citations.

```bash
ollama pull qwen3-embedding:0.6b
npm run knowledge:index                 # first build ~3 min; later runs re-embed only changes
npm run knowledge:search -- "how does the allowlist refuse a VM?"
npm run eval:rag                        # hit@5 / MRR per mode (needs Ollama)
```

MCP tools (server `knowledge`): `search_knowledge(query, k?, kind?, path_prefix?)`,
`get_chunk(id)` (both read-only) and `reindex()`. `kind` filters to `contract`,
`doc`, `runbook`, `code` or `failure`. Re-index after edits or a test run so new
code and failures are searchable. Eval table and design notes:
[docs/knowledge-mcp.md](knowledge-mcp.md).

Typical loop: `npx playwright test` → `reindex` → ask *"have we seen this error
before?"* → `search_knowledge(kind: "failure")`.

---

## 7. Goal mode — objective + freedom inside limits

You write a **goal file**; Claude orchestrates toward it, delegates cheap steps
to the local model, and journals everything. Built for authorized lab work.

```bash
cp goals/_template.md goals/my-goal.md  # fill it in, then set status: active
```

MCP tools (server `goals`): `list_goals`, `get_goal(name)` (read-only),
`journal_entry(goal, kind, text)`, `delegate_to_local_model(goal, task, max_steps?)`.

Run it in Claude Code (or Cursor) with the `goals`, `virtualbox` and
`knowledge` servers approved:

> "Work on goal lab-recon."

Claude reads the goal, acts inside its `scope` and `vms`, hands repetitive steps
to the local model, verifies the success criteria itself, and writes
`goals/runs/<name>.md` (git-ignored; commit a journal on purpose to keep it as
evidence). Example goals shipped:

| Goal | Tests |
|------|-------|
| [`lab-recon`](../goals/lab-recon.md) | map a host-only lab with a vulnerable target VM |
| [`network-device-audit`](../goals/network-device-audit.md) | your own switches/routers: management services, SNMP, CDP/LLDP |
| [`wifi-router-audit`](../goals/wifi-router-audit.md) | your own WiFi router: AP config, management UI, passphrase strength |

Goal file fields, the roles (you / orchestrator / local model), and the WiFi
pinning (`wifi_bssid`): [docs/goal-mode.md](goal-mode.md).

---

## 8. The security lab (VMs, networks, WiFi)

Only your own equipment, on an isolated network. The software guard is a guard
rail; the isolated network is the real boundary.

1. **Isolate the network** — host-only (VMs on this PC), internal network, or a
   dedicated NIC to physical lab switches:
   [lab-network-isolation runbook](../knowledge/runbooks/lab-network-isolation.md).
2. **A target VM** — e.g. Metasploitable 2 on the same host-only network as Kali.
3. **Set `.env`** — add the target to `VBOX_ALLOWED_VMS` if the agent must start
   it; put the lab ranges in `LAB_SCOPE`, e.g. `192.168.56.0/24,10.99.0.0/16`.
4. **Activate a goal** and run it (section 7).

**WiFi testing of your own router:** Kali needs a USB WiFi adapter with a
monitor-mode chipset, passed through to the VM
([wifi-adapter-passthrough runbook](../knowledge/runbooks/wifi-adapter-passthrough.md)).
WiFi is layer 2, so `LAB_SCOPE` does **not** constrain it; the `wifi_bssid`
field pins the target AP and anchors the journal, but the real limit is
discipline — your own AP only, ideally the only one powered during the test.

---

## 9. Using it from Cursor

`.cursor/mcp.json` lists the same four servers as `.mcp.json`. Open the repo
folder in Cursor and enable the servers in its MCP settings; then prompt exactly
as in Claude Code. The Cursor MCP docs could not be fetched when this was
written — if a server does not appear, check Cursor's current MCP config page.
On macOS/Linux replace `cmd /c npx` with `npx`.

---

## 10. Safety model, in one page

- **VM allowlist.** Only `VBOX_ALLOWED_VMS` can be controlled; no destructive VM
  tools exist at all.
- **Network scope.** With `LAB_SCOPE` set, `type_text` refuses any IPv4, CIDR or
  URL host outside it and types nothing. Loopback is always allowed. It does not
  see bare hostnames, DNS, IPv6 — so isolate the network too.
- **Goals only narrow.** A goal's `scope`/`vms` must fit inside `.env`; a wider
  goal is refused. The local model only gets the tools listed in
  `delegate_tools`, capped by `delegate_max_steps`.
- **Human keeps the keys.** Passwords (Kali, router, admin UIs) are always typed
  by you, never by the agent, and never written to the journal.
- **WiFi is discipline, not a sandbox.** See section 8.
- **Journal.** Every delegated step is logged automatically; append-only through
  the tools, as evidence of what ran inside the authorized scope.
- **Only your own targets.** This lab is for your own machines, VMs and network
  gear, on an isolated network. Nothing here is for third-party or production
  systems.

---

## 11. Troubleshooting

| Symptom | Cause / fix |
|---------|-------------|
| `VBoxManage` not found | set `VBOX_MANAGE_PATH` in `.env` |
| VM tools refuse a VM | add its exact name to `VBOX_ALLOWED_VMS` |
| `type_text` refuses a command | the target is outside `LAB_SCOPE`; widen it only to networks you own |
| Local model never finishes | add `--no-think` (slow on CPU); see the ollama-agent-slow runbook |
| RAG answers look stale | run `npm run knowledge:index` after edits/test runs |
| Browser fails to launch on Windows | use installed Chrome (`--browser chrome`); see playwright-browsers-windows runbook |
| Kali has no WiFi interface | pass a USB adapter through; internal cards and bridged NICs do not work |

Most how-tos that worked are captured as runbooks in
[`knowledge/runbooks/`](../knowledge/runbooks) and are searchable with
`search_knowledge`.

---

## Começo rápido (PT)

Ferramenta de portfólio que une testes Playwright e quatro servidores MCP
(navegador, VirtualBox, modelo local via Ollama e memória RAG), mais um **goal
mode** onde você dá um objetivo e limites e o Claude age sozinho dentro deles,
delegando passos ao modelo local. Feito para pesquisa de segurança **no seu
próprio laboratório isolado**.

```bash
npm install && npx playwright install chromium firefox
cp .env.example .env
npx playwright test --project=unit     # roda sem VM nem Ollama
```

Depois, no Claude Code ou Cursor, aprove os servidores do `.mcp.json` e peça,
por exemplo: *"Trabalhe no goal lab-recon."* Cada seção acima traz o passo a
passo completo; as regras de segurança estão resumidas na seção 10. Só mire
equipamento seu, em rede isolada.
