---
kind: runbook
title: Ollama agent is slow or wanders off task
area: ollama
vm: "-"
status: verified
verified: 2026-12-07
---

## Symptom

`mcp/ollama-agent.ts` takes about a minute per step, hits `--max-steps`, or
invents actions (for example sorting by adding `?sort=price-asc` to a URL).

## Cause

Reasoning models (qwen3.5) think before every tool call by default, which
dominates the time on consumer hardware. Small models also get confused by
long tool lists and miss the tool they actually need.

## Steps

1. Add `--no-think`. Measured: "log in to saucedemo and find the cheapest
   product" did not finish in 15 minutes with thinking; with `--no-think` it
   answered correctly in 9 model calls.
2. Pass only the tools the task needs with `--tools`, e.g.
   `browser_navigate,browser_snapshot,browser_type,browser_click,browser_select_option`.
3. Make the task concrete: name the site, the credentials source and the expected answer format.
4. Watch the `→` lines; if a call repeats, stop with Ctrl+C and rephrase.

## Do not

- Do not raise `--max-steps` to fix a wandering agent; narrow the task instead.
