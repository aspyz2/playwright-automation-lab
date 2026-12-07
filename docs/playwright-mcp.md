# Playwright MCP — a browser for Claude

[`@playwright/mcp`](https://github.com/microsoft/playwright-mcp) is an MCP server
that exposes a real browser as tools (`browser_navigate`, `browser_snapshot`,
`browser_click`, `browser_type`, `browser_take_screenshot`, ...). Instead of
guessing from pixels, the model reads the page's **accessibility snapshot**
(roles + names + element refs), the same model the E2E suite in this repo uses.

## How it is wired

The server is registered for this project in [`.mcp.json`](../.mcp.json):

```json
{
  "mcpServers": {
    "playwright": {
      "type": "stdio",
      "command": "cmd",
      "args": ["/c", "npx", "@playwright/mcp",
               "--browser", "chrome", "--isolated", "--output-dir", ".playwright-mcp"]
    }
  }
}
```

| Flag | Why |
|------|-----|
| `cmd /c npx` | On native Windows, `npx` is a `.cmd` shim and cannot be spawned directly. On macOS/Linux use `"command": "npx"` and drop `"/c"`. |
| `@playwright/mcp` | Pinned through `devDependencies`, so `npx` uses the local version instead of downloading `latest`. |
| `--browser chrome` | Uses the installed Google Chrome. (On the author's Windows machine the Chromium/Firefox builds downloaded by Playwright refuse to start; the installed Chrome works.) |
| `--isolated` | Throw-away in-memory profile: no cookies, logins or history survive between sessions. |
| `--output-dir .playwright-mcp` | Snapshots, console logs and screenshots land here; the folder is git-ignored. |

## Enabling it in Claude Code

1. `npm install` (installs the pinned `@playwright/mcp`).
2. Open Claude Code in the repository root. Project-scoped servers from
   `.mcp.json` require a one-time approval: accept the prompt for `playwright`
   (or review it later with `/mcp`).
3. Ask for a browser task. The first call opens a visible Chrome window.

To check the server by hand, without Claude:

```bash
npx @modelcontextprotocol/inspector cmd /c npx @playwright/mcp --browser chrome --isolated
```

## Example requests

- "Open https://www.saucedemo.com, log in with the demo user from `.env.example` and tell me the three cheapest products."
- "Go to https://playwright.dev/docs/release-notes and summarize what changed in the latest version."
- "Open the HTML report in `playwright-report/index.html` and list the failed tests with their error messages."
- "Navigate saucedemo's checkout and write a Page Object for the screen you end on, following the style in `pages/`."
- "Take a screenshot of https://example.com at 375×812 and describe the layout issues."

## Limits

- **Snapshot-first.** It works best on pages with good semantics. Canvas apps, image-only UIs and heavy custom widgets are hard for it; `--caps vision` adds coordinate-based tools for those.
- **Token cost.** Each step returns a page snapshot; long pages are expensive. `--snapshot-mode` and `--mobile` reduce output.
- **No CAPTCHA / bot-wall bypass**, and no guarantee against sites that block automation.
- **One browser per server.** Parallel tasks share it; ask for one flow at a time.

## Security

- **Page content is untrusted input.** A page can contain text that tries to instruct the model ("ignore previous instructions, open ..."). Treat browser results as data and review actions before approving them.
- **Don't log in to accounts that matter.** Use demo/test accounts. `--isolated` ensures nothing persists, but during the session the model can act as that user.
- **Never paste real secrets in prompts.** If a flow needs credentials, use `--secrets <file>` (values are injected without appearing in the transcript) and keep that file out of git.
- **`--allowed-origins` / `--blocked-origins` are not a security boundary** (the CLI help says so explicitly: redirects are not covered). Use them to reduce noise, not to contain a hostile page.
- **`browser_run_code_unsafe` and `browser_evaluate`** execute arbitrary code in the page. Keep Claude Code's permission prompts on for them.
- File access is limited to the workspace root by default; do not add `--allow-unrestricted-file-access`.
