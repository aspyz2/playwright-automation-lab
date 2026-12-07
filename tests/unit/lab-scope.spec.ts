import { expect, test } from '@playwright/test';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { cidrWithin, outOfScopeTargets, parseCidr, parseScope } from '../../mcp/virtualbox/scope';
import { connectVirtualBox, FakeVBox, LAB } from './support/fake-vbox';

const scope = parseScope('192.168.56.0/24, 10.99.0.0/16, dvwa.lab')!;

test.describe('lab scope', () => {
  test('parses CIDRs, single IPs and hostnames; empty means not configured', () => {
    expect(parseScope(undefined)).toBeNull();
    expect(parseScope(' , ')).toBeNull();
    expect(parseScope('10.0.0.5')!.cidrs[0]).toMatchObject({ bits: 32, label: '10.0.0.5' });
    expect([...scope.hosts]).toEqual(['dvwa.lab']);
    expect(() => parseScope('300.1.1.1')).toThrow(/Invalid network/);
    expect(() => parseScope('0.0.0.0/0')).toThrow(/too broad/);
    expect(() => parseScope('evil.com/x')).toThrow(/Invalid scope entry/);
  });

  test('accepts in-scope commands', () => {
    for (const cmd of [
      'nmap -sn 192.168.56.0/24',
      'nmap -sV -p 22,161 10.99.1.1 10.99.20.254',
      'curl http://dvwa.lab/login.php',
      'curl http://127.0.0.1:8080/ && ip a',
      'snmpwalk -v2c -c public 10.99.0.1 1.3.6.1.2.1.1', // OIDs are not addresses
      'apt list --installed | grep nmap 7.95',
    ]) {
      expect(outOfScopeTargets(cmd, scope), cmd).toEqual([]);
    }
  });

  test('reports out-of-scope IPs, wider CIDRs and URL hosts', () => {
    expect(outOfScopeTargets('nmap 8.8.8.8', scope)).toEqual(['8.8.8.8']);
    expect(outOfScopeTargets('nmap -sn 192.168.0.0/16', scope)).toEqual(['192.168.0.0/16']);
    expect(outOfScopeTargets('ping 192.168.57.1; curl https://example.com/x', scope)).toEqual(['192.168.57.1', 'example.com']);
    expect(outOfScopeTargets('wget http://user@203.0.113.9/a', scope)).toEqual(['203.0.113.9']);
  });

  test('CIDR containment', () => {
    expect(cidrWithin(parseCidr('10.99.4.0/24'), parseCidr('10.99.0.0/16'))).toBe(true);
    expect(cidrWithin(parseCidr('10.0.0.0/8'), parseCidr('10.99.0.0/16'))).toBe(false);
  });
});

test.describe('type_text with a lab scope', () => {
  async function connect(vbox: FakeVBox, labScope?: string) {
    const client = await connectVirtualBox(vbox, LAB.name, labScope);
    return (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: args }) as Promise<CallToolResult>;
  }
  const textOf = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');

  test('refuses an out-of-scope target and types nothing', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const call = await connect(vbox, '192.168.56.0/24');
    const result = await call('type_text', { name: LAB.name, text: 'nmap -sV 1.1.1.1' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('1.1.1.1 is outside the lab scope (192.168.56.0/24)');
    expect(vbox.controlCalls()).toEqual([]);
  });

  test('types in-scope commands', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const call = await connect(vbox, '192.168.56.0/24');
    const result = await call('type_text', { name: LAB.name, text: 'nmap -sn 192.168.56.0/24' });
    expect(result.isError).toBeFalsy();
    expect(vbox.controlCalls()).toEqual([['controlvm', LAB.name, 'keyboardputstring', 'nmap -sn 192.168.56.0/24']]);
  });

  test('without LAB_SCOPE nothing is checked, and lab_scope says so', async () => {
    const vbox = new FakeVBox();
    vbox.running.add(LAB.name);
    const call = await connect(vbox);
    expect((await call('type_text', { name: LAB.name, text: 'ping 8.8.8.8' })).isError).toBeFalsy();
    expect(JSON.parse(textOf(await call('lab_scope')))).toMatchObject({ allowedVms: [LAB.name], networks: [], enforced: false });
  });
});
