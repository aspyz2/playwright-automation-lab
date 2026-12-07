---
kind: runbook
title: Boot the Kali VM and reach the desktop
area: vm
vm: kali-linux-2026.3-virtualbox-amd64
status: verified
verified: 2026-12-07
---

## Symptom

You need the Kali VM running and logged in to work in it (terminal, tools).

## Cause

The official prebuilt image boots to a graphical login screen; nothing is
logged in automatically.

## Steps

1. `list_vms`: the VM must show `"allowed": true`. If not, add its exact name to
   `VBOX_ALLOWED_VMS` in `.env` and restart the MCP server.
2. `start_vm` with `headless: false` if the user wants to watch, `true` otherwise.
3. Wait about 45-90 seconds, then `screenshot_vm`. Expect a blue Kali background
   with a "Log In" dialog. If the screen is still black or shows boot text, wait
   and take another screenshot.
4. Ask the user to type the password in the VM window. Do not type passwords for
   the user. The image's documented default account is `kali`; the user should
   change the password with `passwd` on first login.
5. After login, open a terminal with `press_keys ["Ctrl+Alt+T"]`, then
   `screenshot_vm` to confirm it opened before typing commands.

## Do not

- Do not use `type_text` for credentials.
- Do not press keys before a screenshot confirms what is focused.
