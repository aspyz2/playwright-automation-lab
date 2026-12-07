---
# Lowercase, digits and dashes; must match the file name (goals/<name>.md).
name: my-goal
# draft | active | done | abandoned. Only "active" goals can delegate to the local model.
status: draft
# Lab networks this goal may target: CIDRs, IPs or lab hostnames, comma-separated.
# Must fit inside LAB_SCOPE in .env when that is set. Only networks you own or are authorized to test.
scope: 192.168.56.0/24
# VMs this goal may control; each must also be in VBOX_ALLOWED_VMS.
vms: kali-linux-2026.3-virtualbox-amd64
# Optional WiFi target: the ONE access point this goal may test (your own).
# wifi_bssid is the AP's MAC; required if you set any wifi_* field. WiFi is
# layer 2, so the scope guard does NOT constrain it: this only declares the
# target and anchors the journal. See docs/goal-mode.md.
# wifi_bssid: AA:BB:CC:11:22:33
# wifi_essid: my-lab-ap
# MCP servers (from .mcp.json) the local model may use for delegated steps.
servers: virtualbox, knowledge
# Tools the local model may call without asking. Listing one here is your approval.
# Leave empty to allow only read-only tools.
delegate_tools: virtualbox__screenshot_vm, virtualbox__type_text, virtualbox__press_keys, knowledge__search_knowledge
# Model calls per delegated step, and the total budget for the orchestrator.
delegate_max_steps: 15
max_steps: 40
---

# Objective

One or two sentences: what should be true when this goal is done.

## Success criteria

- [ ] A check the orchestrator can verify itself (a screenshot, an output, a file).
- [ ] Another verifiable check.

## Allowed

What the orchestrator may do on its own inside the scope (tools, kinds of commands).

## Forbidden

- Any target outside `scope`.
- Typing passwords for the user (ask the user to type them).
- Destructive actions on the lab devices unless listed under Allowed.

## Notes

Context, credentials the user will type, links to runbooks.
