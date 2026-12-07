---
kind: runbook
title: Update visual regression baselines (Windows and Linux)
area: tests
vm: "-"
status: verified
verified: 2026-12-07
---

## Symptom

`toHaveScreenshot` fails after an intentional UI change, or CI reports
"A snapshot doesn't exist ... writing actual".

## Cause

Baselines are per OS and project (`login-page-chromium-win32.png`,
`login-page-firefox-linux.png`): font rendering differs between systems.

## Steps

1. Windows baselines: `npx playwright test visual --update-snapshots`, review
   the PNGs in `tests/e2e/visual.spec.ts-snapshots/`, commit them.
2. Linux baselines: push; CI runs with `--update-snapshots=missing` and uploads
   the `linux-visual-baselines` artifact. Download it, copy the `*-linux.png`
   files into the same folder, review, commit, push.
3. The next CI run compares against the committed Linux baselines.

## Do not

- Do not regenerate baselines to make an unexpected diff go away; look at the
  diff in the HTML report first.
