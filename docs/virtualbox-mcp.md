# VirtualBox MCP — letting Claude operate a VM

[`mcp/virtualbox-server.ts`](../mcp/virtualbox-server.ts) is a small MCP server
(stdio) that wraps `VBoxManage`. It gives a model eyes (screenshots) and hands
(keyboard) on a VirtualBox VM, so it can install software, walk through setup
wizards or test an app inside a disposable machine.

## Tools

| Tool | VBoxManage command | Notes |
|------|--------------------|-------|
| `list_vms` | `list vms` + `list runningvms` | Read-only. Shows `running` and `allowed` for each VM. |
| `lab_scope` | (none) | Read-only. Allowed VMs and the `LAB_SCOPE` networks. |
| `start_vm(name, headless = true)` | `startvm <vm> --type headless\|gui` | Idempotent: does nothing if already running. |
| `screenshot_vm(name)` | `controlvm <vm> screenshotpng <tmp file>` | Returns the PNG as MCP image content (base64); the temp file is deleted. |
| `type_text(name, text)` | `controlvm <vm> keyboardputstring <text>` | Up to 2000 chars, US layout. Does not press Enter. Refuses out-of-scope targets when `LAB_SCOPE` is set. |
| `press_keys(name, keys[])` | `controlvm <vm> keyboardputscancode <bytes…>` | Named keys and combos, see below. |

**Deliberately missing:** power off, reset, delete, snapshots, settings
changes, file transfer, guest command execution. Recovering from a bad state
is left to a human.

### Key names for `press_keys`

`Enter`, `Tab`, `Esc`, `Backspace`, `Space`, `Delete`, `Insert`, `Up`, `Down`,
`Left`, `Right`, `Home`, `End`, `PageUp`, `PageDown`, `F1`–`F12`, `a`–`z`,
`0`–`9`, plus combos with `Ctrl`, `Shift`, `Alt`, `Win`, e.g.
`["Ctrl+C"]`, `["Alt+F4"]`, `["Ctrl+Shift+Esc"]`, `["Tab", "Tab", "Enter"]`.
Names are case-insensitive. Keys are validated **before** anything is sent, so
a typo never reaches the VM half-typed.

They are translated to PC/AT scancode set 1 in
[`mcp/virtualbox/keys.ts`](../mcp/virtualbox/keys.ts): press = make code,
release = make code | `0x80`, arrow/navigation keys get the `e0` prefix, and
modifiers are released in reverse order.

## Safety model

- **Allowlist.** Only VMs named in `VBOX_ALLOWED_VMS` (comma-separated, exact,
  case-sensitive) can be started or controlled. Anything else gets a clear
  refusal and VBoxManage is never called for it:

  ```text
  VM "Prod Server" is not in the allowlist, so it cannot be controlled.
  Allowed VMs: Ubuntu Lab. Add it to VBOX_ALLOWED_VMS to permit it.
  ```

  An empty allowlist means every control tool refuses; `list_vms` still works.
- **No shell.** `child_process.execFile` with an argument array: VM names and
  typed text are passed verbatim, so `"; rm -rf /"` is just text typed into the VM.
- **Network scope.** With `LAB_SCOPE` set (e.g. `192.168.56.0/24,10.99.0.0/16`),
  `type_text` refuses text that mentions an IPv4 address, CIDR or URL host
  outside it, and nothing is typed. Loopback is always allowed. It is a guard
  rail, not a sandbox (it cannot see bare hostnames or DNS); isolate the lab
  network too: [runbook](../knowledge/runbooks/lab-network-isolation.md).
- **Must be running.** `screenshot_vm`, `type_text` and `press_keys` check the
  VM is running first and say so instead of returning a raw VBoxManage error.
- **What it cannot protect against:** whatever you let the model type *inside*
  an allowed VM runs with that guest user's rights. Use throw-away VMs, take a
  snapshot yourself before a session, and keep secrets out of them.

## Setup

1. Install VirtualBox. `VBoxManage` is found via `VBOX_MANAGE_PATH`, the
   installer's `VBOX_MSI_INSTALL_PATH`, `C:\Program Files\Oracle\VirtualBox`,
   or `PATH`, in that order.
2. Find the VM's exact name: `VBoxManage list vms`.
3. In `.env` (see `.env.example`):

   ```dotenv
   VBOX_ALLOWED_VMS=Ubuntu Lab
   ```

   The server loads the `.env` next to the project root by path, so it works
   regardless of the directory the MCP client starts it from.
4. It is already registered in [`.mcp.json`](../.mcp.json) as `virtualbox`.
   Open Claude Code in the repo and approve the server.

### Testing it by hand

```bash
npx tsx mcp/virtualbox-server.ts            # starts and waits on stdio
npx @modelcontextprotocol/inspector npx tsx mcp/virtualbox-server.ts   # UI
npx @modelcontextprotocol/inspector --cli -e "VBOX_ALLOWED_VMS=Ubuntu Lab" \
  npx tsx mcp/virtualbox-server.ts --method tools/call --tool-name list_vms
```

The Inspector does not forward your shell environment to the server; use
`-e KEY=value` or the `.env` file.

Without a VM at hand, `npx playwright test --project=unit` exercises every
tool against a fake VBoxManage through a real MCP client (in-memory
transport), including the allowlist refusals.

## The control loop: screenshot → decide → type

The server has no notion of "what is on screen"; the model closes the loop:

```mermaid
flowchart LR
    A[screenshot_vm] --> B{Model reads the image}
    B -->|goal reached| E[Done: report back]
    B -->|needs input| C[type_text / press_keys]
    C --> D[wait for the guest to react]
    D --> A
    B -->|unexpected state| F[Stop and ask the human]
```

Rules of thumb that keep it reliable:

1. **Always look first.** Start every step with `screenshot_vm`; never type blind.
2. **One small action per iteration**, then a new screenshot to confirm it landed.
3. **Prefer the keyboard path**: `Tab`/`Enter`/arrows are deterministic, there is no mouse tool.
4. **Give the guest time.** After `Enter` on something slow, take another screenshot before acting again.
5. **Stop on surprises**: unknown dialogs, password prompts, anything destructive. Ask the user.

### Example request

> Start "Ubuntu Lab" headless, wait for the login screen, log in as `lab` with
> the password I'll type myself, open a terminal with Ctrl+Alt+T and run
> `uname -a`. Show me a screenshot of the result.

Typical tool sequence: `list_vms` → `start_vm` → `screenshot_vm` (booting) →
`screenshot_vm` (login) → *(user types the password)* → `press_keys ["Ctrl+Alt+T"]`
→ `screenshot_vm` → `type_text "uname -a"` → `press_keys ["Enter"]` → `screenshot_vm`.
