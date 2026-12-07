import { writeFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { parseAllowlist } from '../../../mcp/virtualbox/allowlist';
import { parseScope } from '../../../mcp/virtualbox/scope';
import { createVirtualBoxServer } from '../../../mcp/virtualbox/server';
import type { VBoxManage } from '../../../mcp/virtualbox/vboxmanage';

export const LAB = { name: 'Ubuntu Lab', uuid: '11111111-1111-1111-1111-111111111111' };
export const PROD = { name: 'Prod Server', uuid: '22222222-2222-2222-2222-222222222222' };
export const PNG = Buffer.from('89504e470d0a1a0a', 'hex'); // PNG signature is enough here

/** In-memory VBoxManage: records calls and simulates a tiny VirtualBox. */
export class FakeVBox implements VBoxManage {
  readonly calls: string[][] = [];
  running = new Set<string>();

  async run(args: readonly string[]): Promise<string> {
    this.calls.push([...args]);
    const line = (vm: { name: string; uuid: string }) => `"${vm.name}" {${vm.uuid}}`;
    const [cmd, sub, ...rest] = args;
    if (cmd === 'list' && sub === 'vms') return [LAB, PROD].map(line).join('\n');
    if (cmd === 'list' && sub === 'runningvms')
      return [LAB, PROD].filter((vm) => this.running.has(vm.name)).map(line).join('\n');
    if (cmd === 'startvm') return void this.running.add(sub!), 'started';
    if (cmd === 'controlvm' && rest[0] === 'screenshotpng') return void (await writeFile(rest[1]!, PNG)), '';
    if (cmd === 'controlvm') return '';
    throw new Error(`unexpected VBoxManage call: ${args.join(' ')}`);
  }

  controlCalls(): string[][] {
    return this.calls.filter((c) => c[0] === 'controlvm' || c[0] === 'startvm');
  }
}

/** Real VirtualBox MCP server + real MCP client, linked in memory. */
export async function connectVirtualBox(vbox: FakeVBox, allowed = LAB.name, labScope?: string): Promise<Client> {
  const server = createVirtualBoxServer({ vbox, allowlist: parseAllowlist(allowed), scope: parseScope(labScope) });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'unit-test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}
