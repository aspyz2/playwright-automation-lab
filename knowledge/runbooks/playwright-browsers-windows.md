---
kind: runbook
title: Playwright browsers fail to launch on Windows (spawn UNKNOWN)
area: browser
vm: "-"
status: verified
verified: 2026-12-07
---

## Symptom

`browserType.launch: spawn UNKNOWN` for Firefox, or for headed Chromium
(`chrome-win64\chrome.exe`), including from `@playwright/mcp`. Headless
Chromium tests still pass.

## Cause

Windows refuses to start the binary: Event Viewer, Application log, source
`SideBySide`, says a dependent assembly (`mozglue` for Firefox, the version
assembly such as `159.0.8154.6` for Chromium) could not be found, although
the files are present. Seen with the version 159 builds downloaded by
Playwright 1.65 on Windows 11 build 26200. Root cause in Windows not
identified; reinstalling with `npx playwright install --force` did not help.

## Steps

1. Confirm in Event Viewer (or `Get-WinEvent -LogName Application` filtered on
   provider `SideBySide`) that it is this error.
2. For the browser MCP use the installed Chrome: `--browser chrome` in `.mcp.json`.
3. For tests, headless Chromium (`chromium_headless_shell`) works locally.
4. Firefox is covered by CI on Linux (GitHub Actions); check the run there.

## Do not

- Do not disable Windows security features to work around it.
