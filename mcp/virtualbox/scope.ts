/**
 * Network scope guard for authorized lab work.
 *
 * LAB_SCOPE lists the networks you own and may test, e.g.
 * "192.168.56.0/24, 10.10.0.0/16, 172.16.5.1". When it is set, type_text
 * refuses any text that mentions an IPv4 address (or an http/https/ftp URL
 * host) outside those networks, so neither Claude nor the local model can
 * type `nmap 8.8.8.8` into the attack VM by mistake or by prompt injection.
 *
 * This is a guard rail, not a sandbox: real isolation comes from the lab
 * network itself (host-only / internal network / a dedicated NIC to your lab
 * switches). See knowledge/runbooks/lab-network-isolation.md.
 */

export interface Cidr {
  /** Network address as an unsigned 32-bit integer. */
  base: number;
  bits: number;
  /** Original text, for messages. */
  label: string;
}

export interface Scope {
  cidrs: readonly Cidr[];
  /** Exact hostnames allowed in URLs (lowercase), e.g. "dvwa.lab". */
  hosts: ReadonlySet<string>;
}

/** Always allowed: the VM talking to itself. */
const LOOPBACK: Cidr = { base: ipToInt('127.0.0.0')!, bits: 8, label: '127.0.0.0/8' };

function ipToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

const mask = (bits: number) => (bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0);

export function parseCidr(raw: string): Cidr {
  const label = raw.trim();
  const [ip, bitsText] = label.split('/');
  const bits = bitsText === undefined ? 32 : Number(bitsText);
  const value = ipToInt(ip ?? '');
  if (value === null || !Number.isInteger(bits) || bits < 0 || bits > 32) {
    throw new Error(`Invalid network "${label}" in scope. Use IPv4 or CIDR, e.g. 192.168.56.0/24.`);
  }
  if (bits < 8) throw new Error(`Network "${label}" is too broad for a lab scope (minimum /8).`);
  return { base: (value & mask(bits)) >>> 0, bits, label };
}

/**
 * Parses LAB_SCOPE: comma-separated CIDRs, single IPs and hostnames.
 * Returns null when unset/empty, meaning "no network scope configured".
 */
export function parseScope(raw: string | undefined): Scope | null {
  const items = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.length === 0) return null;
  const cidrs: Cidr[] = [];
  const hosts = new Set<string>();
  for (const item of items) {
    if (/^[\d./]+$/.test(item)) cidrs.push(parseCidr(item));
    else if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i.test(item)) hosts.add(item.toLowerCase());
    else throw new Error(`Invalid scope entry "${item}". Use CIDRs, IPs or hostnames.`);
  }
  return { cidrs, hosts };
}

export function inCidr(ip: number, cidr: Cidr): boolean {
  return ((ip & mask(cidr.bits)) >>> 0) === cidr.base;
}

/** True when every address of `inner` is inside `outer`. */
export function cidrWithin(inner: Cidr, outer: Cidr): boolean {
  return inner.bits >= outer.bits && inCidr(inner.base, outer);
}

export function ipInScope(ip: string, scope: Scope): boolean {
  const value = ipToInt(ip);
  if (value === null) return false;
  return [LOOPBACK, ...scope.cidrs].some((c) => inCidr(value, c));
}

// Dotted quads not glued to other digits/dots (skips version strings like 1.2.3.4.5).
const IPV4 = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?:\/\d{1,2})?(?![\d.]*\d)/g;
const URL_HOST = /\b(?:https?|ftp):\/\/(?:[^@/\s]+@)?(\[[^\]]+\]|[^/:\s?#]+)/gi;

/** Every target mentioned in the text that falls outside the scope. */
export function outOfScopeTargets(text: string, scope: Scope): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(IPV4)) {
    const ip = m[1]!;
    if (ipToInt(ip) === null) continue; // e.g. 999.1.1.1: not an address
    const cidrText = m[0];
    if (!cidrText.includes('/')) {
      if (!ipInScope(ip, scope)) out.add(ip);
    } else {
      // A CIDR argument (nmap 10.0.0.0/8) must fit inside the scope as a whole.
      try {
        const cidr = parseCidr(cidrText);
        if (![LOOPBACK, ...scope.cidrs].some((c) => cidrWithin(cidr, c))) out.add(cidrText);
      } catch {
        out.add(cidrText);
      }
    }
  }
  for (const m of text.matchAll(URL_HOST)) {
    const host = m[1]!.toLowerCase();
    if (ipToInt(host) !== null) continue; // already checked as an IP
    if (host === 'localhost' || scope.hosts.has(host)) continue;
    out.add(host);
  }
  return [...out];
}

export class OutOfScopeError extends Error {
  constructor(targets: string[], scope: Scope) {
    const allowed = [...scope.cidrs.map((c) => c.label), ...scope.hosts].join(', ');
    super(
      `Refused: ${targets.join(', ')} ${targets.length === 1 ? 'is' : 'are'} outside the lab scope ` +
        `(${allowed}). Only networks listed in LAB_SCOPE may be targeted. Nothing was typed.`,
    );
    this.name = 'OutOfScopeError';
  }
}

export function assertInScope(text: string, scope: Scope | null): void {
  if (!scope) return;
  const targets = outOfScopeTargets(text, scope);
  if (targets.length > 0) throw new OutOfScopeError(targets, scope);
}

/** Text form of a scope, the inverse of parseScope (used to pass it to child servers). */
export function formatScope(scope: Scope): string {
  return [...scope.cidrs.map((c) => c.label), ...scope.hosts].join(',');
}
