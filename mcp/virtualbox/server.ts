import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { assertAllowed } from './allowlist';
import { keysToScancodes } from './keys';
import { assertInScope, formatScope, type Scope } from './scope';
import type { VBoxManage } from './vboxmanage';

export interface VirtualBoxServerOptions {
  vbox: VBoxManage;
  allowlist: ReadonlySet<string>;
  /** Where temporary screenshot PNGs are written (deleted after reading). */
  screenshotDir?: string;
  /** Lab networks from LAB_SCOPE; when set, type_text refuses out-of-scope targets. */
  scope?: Scope | null;
}

export interface VmInfo {
  name: string;
  uuid: string;
  running: boolean;
  allowed: boolean;
}

const VM_LINE = /^"(.*)" \{([0-9a-fA-F-]+)\}$/;

/** Parses `VBoxManage list vms` output: one `"Name" {uuid}` per line. */
export function parseVmList(output: string): Array<{ name: string; uuid: string }> {
  return output
    .split(/\r?\n/)
    .map((line) => VM_LINE.exec(line.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ name: m[1]!, uuid: m[2]! }));
}

const vmName = z.string().min(1).max(200).describe('Exact VirtualBox VM name, as returned by list_vms.');

const text = (value: string): CallToolResult => ({ content: [{ type: 'text', text: value }] });
const failure = (error: unknown): CallToolResult => ({
  content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
  isError: true,
});

/**
 * Wraps a handler so that any thrown error (allowlist refusal, VBoxManage
 * failure, unknown key) becomes a readable MCP error result instead of a
 * protocol-level failure.
 */
function safely<A>(handler: (args: A) => Promise<CallToolResult>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return await handler(args);
    } catch (error) {
      return failure(error);
    }
  };
}

export function createVirtualBoxServer({
  vbox,
  allowlist,
  screenshotDir = tmpdir(),
  scope = null,
}: VirtualBoxServerOptions): McpServer {
  const server = new McpServer({ name: 'virtualbox', version: '0.1.0' });

  async function listVms(): Promise<VmInfo[]> {
    const [all, running] = await Promise.all([vbox.run(['list', 'vms']), vbox.run(['list', 'runningvms'])]);
    const runningIds = new Set(parseVmList(running).map((vm) => vm.uuid));
    return parseVmList(all).map((vm) => ({
      ...vm,
      running: runningIds.has(vm.uuid),
      allowed: allowlist.has(vm.name),
    }));
  }

  async function isRunning(name: string): Promise<boolean> {
    return parseVmList(await vbox.run(['list', 'runningvms'])).some((vm) => vm.name === name);
  }

  /** Allowlist first, then require the VM to be running. */
  async function requireRunning(name: string): Promise<void> {
    assertAllowed(name, allowlist);
    if (!(await isRunning(name))) {
      throw new Error(`VM "${name}" is not running. Start it with start_vm first.`);
    }
  }

  server.registerTool(
    'list_vms',
    {
      title: 'List VirtualBox VMs',
      description:
        'Lists every registered VirtualBox VM with its UUID, whether it is running, and whether ' +
        'it is in the allowlist (only allowed VMs can be started or controlled).',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safely(async () => {
      const vms = await listVms();
      if (vms.length === 0) return text('No VMs registered in VirtualBox.');
      return text(JSON.stringify(vms, null, 2));
    }),
  );

  server.registerTool(
    'lab_scope',
    {
      title: 'Show the lab scope',
      description:
        'Shows the allowlisted VMs and the lab networks (LAB_SCOPE) that may be targeted. ' +
        'type_text refuses any IP or URL outside these networks.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safely(async () =>
      text(
        JSON.stringify(
          {
            allowedVms: [...allowlist],
            networks: scope ? formatScope(scope).split(',') : [],
            enforced: scope !== null,
            note: scope ? 'Loopback (127.0.0.0/8) is always allowed.' : 'LAB_SCOPE is not set: typed text is not checked for targets.',
          },
          null,
          2,
        ),
      ),
    ),
  );

  server.registerTool(
    'start_vm',
    {
      title: 'Start a VM',
      description:
        'Powers on an allowlisted VM. headless=true (default) runs it without a window; ' +
        'use screenshot_vm to see the screen either way.',
      inputSchema: {
        name: vmName,
        headless: z.boolean().default(true).describe('Run without a GUI window (default true).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    safely(async ({ name, headless }) => {
      assertAllowed(name, allowlist);
      if (await isRunning(name)) return text(`VM "${name}" is already running.`);
      await vbox.run(['startvm', name, '--type', headless ? 'headless' : 'gui'], { timeoutMs: 120_000 });
      return text(`VM "${name}" started (${headless ? 'headless' : 'gui'}). It may take a while to boot.`);
    }),
  );

  server.registerTool(
    'screenshot_vm',
    {
      title: 'Screenshot a VM',
      description:
        "Captures the current screen of a running, allowlisted VM and returns it as a PNG image. " +
        'Use it before and after typing to verify what happened.',
      inputSchema: { name: vmName },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safely(async ({ name }) => {
      await requireRunning(name);
      const file = join(screenshotDir, `vbox-mcp-${randomUUID()}.png`);
      try {
        await vbox.run(['controlvm', name, 'screenshotpng', file]);
        const data = (await readFile(file)).toString('base64');
        return {
          content: [
            { type: 'image', data, mimeType: 'image/png' },
            { type: 'text', text: `Screenshot of "${name}".` },
          ],
        };
      } finally {
        await rm(file, { force: true });
      }
    }),
  );

  server.registerTool(
    'type_text',
    {
      title: 'Type text into a VM',
      description:
        'Types a string into the focused window of a running, allowlisted VM, as if typed on ' +
        'a US keyboard. Does not press Enter; use press_keys for that. When a lab scope is ' +
        'configured, text that mentions an IP or URL outside it is refused (see lab_scope).',
      inputSchema: {
        name: vmName,
        text: z.string().min(1).max(2000).describe('Text to type (max 2000 characters).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    safely(async ({ name, text: value }) => {
      assertAllowed(name, allowlist);
      // Scope check before touching the VM, so a refused command types nothing.
      assertInScope(value, scope);
      await requireRunning(name);
      await vbox.run(['controlvm', name, 'keyboardputstring', value]);
      return text(`Typed ${value.length} characters into "${name}".`);
    }),
  );

  server.registerTool(
    'press_keys',
    {
      title: 'Press keys in a VM',
      description:
        'Presses named keys or combos in order, e.g. ["Enter"], ["Tab", "Tab", "Enter"], ' +
        '["Ctrl+C"], ["Alt+F4"]. Keys: Enter, Tab, Esc, Backspace, Space, Delete, Insert, ' +
        'Up, Down, Left, Right, Home, End, PageUp, PageDown, F1-F12, a-z, 0-9. ' +
        'Modifiers: Ctrl, Shift, Alt, Win.',
      inputSchema: {
        name: vmName,
        keys: z.array(z.string().min(1).max(40)).min(1).max(32).describe('Keys or combos, pressed in order.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    safely(async ({ name, keys }) => {
      // Validate keys before touching the VM, so a typo sends nothing.
      const scancodes = keysToScancodes(keys);
      await requireRunning(name);
      await vbox.run(['controlvm', name, 'keyboardputscancode', ...scancodes]);
      return text(`Pressed ${keys.join(', ')} in "${name}".`);
    }),
  );

  return server;
}
