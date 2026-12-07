import { expect, test } from '@playwright/test';
import { DEFAULT_WINDOWS_VBOXMANAGE, resolveVBoxManagePath } from '../../mcp/virtualbox/vboxmanage';

const none = () => false;
const only = (path: string) => (p: string) => p === path;

test.describe('VBoxManage path resolution', () => {
  test('default Windows path is a well-formed absolute path', () => {
    expect(DEFAULT_WINDOWS_VBOXMANAGE).toBe('C:\\Program Files\\Oracle\\VirtualBox\\VBoxManage.exe');
  });

  test('VBOX_MANAGE_PATH wins over everything', () => {
    expect(resolveVBoxManagePath({ VBOX_MANAGE_PATH: 'D:\\vb\\VBoxManage.exe' }, 'win32', () => true)).toBe(
      'D:\\vb\\VBoxManage.exe',
    );
  });

  test('installer variable comes before the default folder', () => {
    const fromMsi = 'E:\\Oracle\\VirtualBox\\VBoxManage.exe';
    const env = { VBOX_MSI_INSTALL_PATH: 'E:\\Oracle\\VirtualBox\\' };
    expect(resolveVBoxManagePath(env, 'win32', only(fromMsi))).toBe(fromMsi);
  });

  test('falls back to the default Windows folder when it exists', () => {
    expect(resolveVBoxManagePath({}, 'win32', only(DEFAULT_WINDOWS_VBOXMANAGE))).toBe(DEFAULT_WINDOWS_VBOXMANAGE);
  });

  test('otherwise relies on PATH', () => {
    expect(resolveVBoxManagePath({}, 'win32', none)).toBe('VBoxManage');
    expect(resolveVBoxManagePath({}, 'linux', () => true)).toBe('VBoxManage');
  });
});
