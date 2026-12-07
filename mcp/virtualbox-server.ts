/**
 * VirtualBox MCP server (stdio).
 *
 * Exposes list_vms, start_vm, screenshot_vm, type_text and press_keys on top
 * of VBoxManage. Only VMs named in VBOX_ALLOWED_VMS can be started or
 * controlled; there are deliberately no tools to power off, delete, snapshot
 * or reconfigure a VM.
 *
 * Run: npx tsx mcp/virtualbox-server.ts
 */
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseAllowlist } from './virtualbox/allowlist';
import { createVirtualBoxServer } from './virtualbox/server';
import { createVBoxManage, resolveVBoxManagePath } from './virtualbox/vboxmanage';

// Load the project's .env no matter which directory the MCP client starts us from.
// Variables already set in the environment win over the file.
config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const allowlist = parseAllowlist(process.env.VBOX_ALLOWED_VMS);
const binary = resolveVBoxManagePath();
const server = createVirtualBoxServer({ vbox: createVBoxManage(binary), allowlist });

await server.connect(new StdioServerTransport());

// stdout carries the MCP protocol; diagnostics go to stderr.
console.error(
  `[virtualbox-mcp] ready. VBoxManage: ${binary}. Allowed VMs: ${
    allowlist.size > 0 ? [...allowlist].join(', ') : 'none (all control tools will refuse)'
  }`,
);
