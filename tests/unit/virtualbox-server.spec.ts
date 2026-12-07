import { expect, test } from '@playwright/test';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { parseVmList } from '../../mcp/virtualbox/server';
import { connectVirtualBox, FakeVBox, LAB, PNG, PROD } from './support/fake-vbox';

async function connect(vbox: FakeVBox, allowed = LAB.name) {
  const client = await connectVirtualBox(vbox, allowed);
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args }) as Promise<CallToolResult>;
  const textOf = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
  return { client, call, textOf };
}

test.describe('VirtualBox MCP server', () => {
  test('exposes exactly the allowed tools (no power-off, delete, snapshot or config)', async () => {
    const { client } = await connect(new FakeVBox());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['lab_scope', 'list_vms', 'press_keys', 'screenshot_vm', 'start_vm', 'type_text'].sort(),
    );
  });

  test('list_vms reports running and allowed flags', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(PROD.name);
    const { call, textOf } = await connect(vbox);
    const vms = JSON.parse(textOf(await call('list_vms')));
    expect(vms).toEqual([
      { ...LAB, running: false, allowed: true },
      { ...PROD, running: true, allowed: false },
    ]);
  });

  test('VM outside the allowlist is refused and VBoxManage is never asked to control it', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(PROD.name);
    const { call, textOf } = await connect(vbox);

    for (const [tool, args] of [
      ['start_vm', { name: PROD.name }],
      ['screenshot_vm', { name: PROD.name }],
      ['type_text', { name: PROD.name, text: 'rm -rf /' }],
      ['press_keys', { name: PROD.name, keys: ['Enter'] }],
    ] as const) {
      const result = await call(tool, args);
      expect(result.isError, tool).toBe(true);
      expect(textOf(result)).toContain('VM "Prod Server" is not in the allowlist');
      expect(textOf(result)).toContain('Allowed VMs: Ubuntu Lab');
    }
    expect(vbox.controlCalls()).toEqual([]);
  });

  test('empty allowlist refuses everything', async () => {
    const { call, textOf } = await connect(new FakeVBox(), '');
    const result = await call('start_vm', { name: LAB.name });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Allowed VMs: (none configured)');
  });

  test('start_vm defaults to headless and is idempotent', async () => {
    const vbox = new FakeVBox();
    const { call, textOf } = await connect(vbox);
    expect(textOf(await call('start_vm', { name: LAB.name }))).toContain('started (headless)');
    expect(textOf(await call('start_vm', { name: LAB.name }))).toContain('already running');
    expect(vbox.controlCalls()).toEqual([['startvm', LAB.name, '--type', 'headless']]);
  });

  test('screenshot_vm returns a base64 PNG image', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const { call } = await connect(vbox);
    const result = await call('screenshot_vm', { name: LAB.name });
    expect(result.isError).toBeFalsy();
    expect(result.content[0]).toEqual({ type: 'image', mimeType: 'image/png', data: PNG.toString('base64') });
  });

  test('control tools require the VM to be running', async () => {
    const { call, textOf } = await connect(new FakeVBox());
    const result = await call('type_text', { name: LAB.name, text: 'hello' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('is not running');
  });

  test('type_text and press_keys pass arguments as an array (no shell)', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const { call } = await connect(vbox);
    await call('type_text', { name: LAB.name, text: 'echo "hi" && whoami; $(id)' });
    await call('press_keys', { name: LAB.name, keys: ['Ctrl+C', 'Enter'] });
    expect(vbox.controlCalls()).toEqual([
      ['controlvm', LAB.name, 'keyboardputstring', 'echo "hi" && whoami; $(id)'],
      ['controlvm', LAB.name, 'keyboardputscancode', '1d', '2e', 'ae', '9d', '1c', '9c'],
    ]);
  });

  test('an unknown key fails before anything is sent to the VM', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const { call, textOf } = await connect(vbox);
    const result = await call('press_keys', { name: LAB.name, keys: ['Enter', 'NotAKey'] });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Unknown key "notakey"');
    expect(vbox.controlCalls()).toEqual([]);
  });
});

test('parseVmList ignores noise lines', () => {
  expect(parseVmList(`"A B" {${LAB.uuid}}\r\nwarning: something\n"<inaccessible>" {${PROD.uuid}}\n`)).toEqual([
    { name: 'A B', uuid: LAB.uuid },
    { name: '<inaccessible>', uuid: PROD.uuid },
  ]);
});
