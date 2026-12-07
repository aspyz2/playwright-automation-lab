# Goal mode: an objective, limits, and freedom to act

Instead of driving every step, you write a **goal file**: what should be true
at the end, how to check it, and the limits. The orchestrator (Claude Code,
or Cursor) then works toward it on its own, hands cheap repetitive steps to
the local model, and writes everything to a journal.

Built for **authorized security research in your own lab**: an attack VM
(Kali), vulnerable target VMs, and your own switches and routers.

```mermaid
flowchart LR
    U["You"] -- "writes" --> G["goals/&lt;name&gt;.md<br/>objective, criteria,<br/>scope, VMs, tools"]
    O["Orchestrator<br/>Claude Code / Cursor"] -- "get_goal" --> GS["goals-server.ts"]
    GS --> G
    O -- "plans, verifies" --> VB["virtualbox-server.ts<br/>VM allowlist + LAB_SCOPE"]
    O -- "delegate_to_local_model" --> GS
    GS -- "narrowed env" --> D["local model (Ollama)<br/>+ goal's servers/tools"]
    D --> VB
    VB --> K[("Kali VM")] --> LAB[("lab network<br/>targets, switches, routers")]
    O -- "journal_entry" --> J[("goals/runs/&lt;name&gt;.md")]
    GS -- "delegations" --> J
```

## Roles

| Who | Does | Does not |
|-----|------|----------|
| You | Write and activate the goal, build the isolated lab, type passwords, approve anything outside the goal | Watch every step |
| Orchestrator (Claude) | Read the goal, plan, act with the MCP tools, delegate steps, **verify** the success criteria, journal | Leave the scope, type passwords, treat delegated answers as facts |
| Local model | One concrete step at a time (run a scan, read a screen, summarise output) with the tools the goal lists | Plan the goal or call tools not listed in `delegate_tools` |

## Limits, from outermost to innermost

1. **The network itself.** Kali and the targets live on a host-only/internal
   network or on a dedicated NIC to the lab switches, with no route to the home
   LAN or the internet. This is the real boundary:
   [runbook](../knowledge/runbooks/lab-network-isolation.md).
2. **`.env`, machine-wide**: `VBOX_ALLOWED_VMS` (VMs that can be controlled) and
   `LAB_SCOPE` (networks that can be targeted).
3. **The goal file**: `vms` and `scope` can only **narrow** the `.env` limits.
   A goal that names a wider network or another VM is refused.
4. **Tools**: `type_text` refuses text mentioning an IP, CIDR or URL host
   outside the scope; nothing is typed. The local model only gets the tools in
   `delegate_tools` (or read-only ones), and each delegation is capped by
   `delegate_max_steps`.
5. **Journal**: every delegation is logged automatically; the orchestrator logs
   its plan, actions and result. Append-only through the tools.

The scope check is a **guard rail, not a sandbox**. It sees IPv4 addresses,
CIDRs and URL hosts in typed text. It does not see bare hostnames
(`nmap scanme.example`), DNS answers, IPv6, integer/hex IP forms, nmap ranges
like `10.0.0.5-200` beyond the first address, or files read with `-iL`. That is
why layer 1 matters most.

## Goal file

Copy [`goals/_template.md`](../goals/_template.md). Frontmatter is enforced by
the tools; the body is for the orchestrator.

| Field | Meaning |
|-------|---------|
| `status` | `draft`, `active`, `done`, `abandoned`. Only `active` goals can delegate. |
| `scope` | CIDRs, IPs, lab hostnames. Must fit inside `LAB_SCOPE` when that is set. |
| `vms` | VMs this goal may control (each must be in `VBOX_ALLOWED_VMS`). |
| `wifi_bssid`, `wifi_essid` | Optional. The one WiFi AP this goal may test, pinned by MAC. See the WiFi note below. |
| `servers` | `.mcp.json` servers the local model may use (never `goals`). |
| `delegate_tools` | Prefixed tool names the local model may call without asking. Listing is the approval. Empty = read-only tools. |
| `delegate_max_steps`, `max_steps` | Budget per delegation, and for the whole goal. |
| `# Objective`, `## Success criteria` | Required. Criteria must be checkable by the orchestrator. |
| `## Allowed`, `## Forbidden`, `## Notes` | Free text the orchestrator follows. |

Examples: [`lab-recon`](../goals/lab-recon.md) (map a host-only lab with a
vulnerable VM), [`network-device-audit`](../goals/network-device-audit.md)
(physical switches and routers: management services, SNMP, CDP/LLDP) and
[`wifi-router-audit`](../goals/wifi-router-audit.md) (your own WiFi router).

### WiFi targets

`wifi_bssid` pins the one access point a goal may test (your own router);
`wifi_essid` is its name. The BSSID is validated as a MAC and shown in
`get_goal`, in the delegated model's prompt, and at the top of every delegated
journal entry.

**This is not a software limit.** WiFi is layer 2; the `LAB_SCOPE` IP guard
does not see WiFi commands, and the radio hears every nearby AP. Nothing in
code can stop a command aimed at another BSSID. The field declares the target
and anchors the journal; the real limit is discipline: your own AP only,
ideally the only AP of yours powered during the test. The adapter is a USB
device passed into Kali — set it up with
[wifi-adapter-passthrough](../knowledge/runbooks/wifi-adapter-passthrough.md)
and confirm monitor mode before activating a WiFi goal.

## Tools (`goals` server)

| Tool | Read-only | What it does |
|------|-----------|--------------|
| `list_goals` | yes | Goals with status and objective; broken files are reported. |
| `get_goal(name)` | yes | Objective, criteria, effective limits, the goal text and the end of the journal. |
| `journal_entry(goal, kind, text)` | no | Appends `plan`, `action`, `observation`, `delegation`, `result` or `blocked`. |
| `delegate_to_local_model(goal, task, max_steps?)` | no | Runs one step with the Ollama model under the goal's limits; returns its answer and every tool call. |

The VirtualBox server adds `lab_scope` (read-only): allowed VMs and networks.

## Running a goal

1. Build the lab and set `.env`: `VBOX_ALLOWED_VMS`, `LAB_SCOPE`, `OLLAMA_MODEL`.
2. Write the goal, set `status: active`.
3. In Claude Code (or Cursor) at the repo root, approve the `goals`,
   `virtualbox` and `knowledge` servers, then: *"Work on goal lab-recon."*
4. Read `goals/runs/lab-recon.md` (git-ignored; commit a journal on purpose if
   you want it as evidence). If something non-obvious was solved, turn it into
   a runbook.

## Cursor

`.cursor/mcp.json` lists the same servers as `.mcp.json` (same `mcpServers`
shape, without the `type` field). Open the repo folder in Cursor and enable the
servers in its MCP settings. The Cursor documentation could not be fetched when
this was written, so check its current MCP page if a server does not appear.
On macOS/Linux replace `cmd /c npx` with `npx` in both files.

## Tests

`tests/unit/lab-scope.spec.ts` (scope parsing, CIDR containment, refusals that
type nothing) and `tests/unit/goals.spec.ts` (goal parsing, limits can only
narrow, delegation with a scripted model against the real VirtualBox server,
journal, tool annotations).
