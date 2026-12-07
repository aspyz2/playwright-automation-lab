import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { win32 } from 'node:path';

/** Anything that can run a VBoxManage command. Injected so tests can fake it. */
export interface VBoxManage {
  run(args: readonly string[], options?: { timeoutMs?: number }): Promise<string>;
}

export class VBoxManageError extends Error {}

/**
 * Resolution order: VBOX_MANAGE_PATH, the installer's VBOX_MSI_INSTALL_PATH,
 * the default Windows install folder, and finally `VBoxManage` on PATH.
 */
export const DEFAULT_WINDOWS_VBOXMANAGE = win32.join('C:', 'Program Files', 'Oracle', 'VirtualBox', 'VBoxManage.exe');

export function resolveVBoxManagePath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string {
  if (env.VBOX_MANAGE_PATH) return env.VBOX_MANAGE_PATH;
  if (platform === 'win32') {
    const candidates = [
      env.VBOX_MSI_INSTALL_PATH && win32.join(env.VBOX_MSI_INSTALL_PATH, 'VBoxManage.exe'),
      DEFAULT_WINDOWS_VBOXMANAGE,
    ];
    for (const candidate of candidates) {
      if (candidate && exists(candidate)) return candidate;
    }
  }
  return 'VBoxManage';
}

/**
 * Real implementation. Uses execFile (no shell): every argument is passed
 * as-is to the process, so VM names or typed text can never be interpreted
 * as shell syntax.
 */
export function createVBoxManage(binary = resolveVBoxManagePath()): VBoxManage {
  return {
    run(args, { timeoutMs = 30_000 } = {}) {
      return new Promise((resolve, reject) => {
        execFile(
          binary,
          [...args],
          { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
          (error, stdout, stderr) => {
            if (!error) return resolve(stdout);
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
              return reject(
                new VBoxManageError(
                  `VBoxManage not found ("${binary}"). Install VirtualBox or set VBOX_MANAGE_PATH.`,
                ),
              );
            }
            const detail = stderr.trim() || error.message;
            reject(new VBoxManageError(`VBoxManage ${args[0] ?? ''} failed: ${detail}`));
          },
        );
      });
    },
  };
}
