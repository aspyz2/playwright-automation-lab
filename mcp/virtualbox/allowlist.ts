/** Parses VBOX_ALLOWED_VMS ("Ubuntu Dev, Win11 Lab") into a set of exact VM names. */
export function parseAllowlist(raw: string | undefined): ReadonlySet<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name.length > 0),
  );
}

export class VmNotAllowedError extends Error {
  constructor(name: string, allowlist: ReadonlySet<string>) {
    const allowed = allowlist.size > 0 ? [...allowlist].join(', ') : '(none configured)';
    super(
      `VM "${name}" is not in the allowlist, so it cannot be controlled. ` +
        `Allowed VMs: ${allowed}. Add it to VBOX_ALLOWED_VMS to permit it.`,
    );
    this.name = 'VmNotAllowedError';
  }
}

/** Exact, case-sensitive match: VirtualBox VM names are case-sensitive. */
export function assertAllowed(name: string, allowlist: ReadonlySet<string>): void {
  if (!allowlist.has(name)) throw new VmNotAllowedError(name, allowlist);
}
