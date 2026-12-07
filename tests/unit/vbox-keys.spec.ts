import { expect, test } from '@playwright/test';
import { comboToScancodes, keysToScancodes } from '../../mcp/virtualbox/keys';

test.describe('VirtualBox key map (scancode set 1)', () => {
  test('plain key: press then release (make | 0x80)', () => {
    expect(comboToScancodes('Enter')).toEqual(['1c', '9c']);
    expect(comboToScancodes('a')).toEqual(['1e', '9e']);
    expect(comboToScancodes('F12')).toEqual(['58', 'd8']);
  });

  test('extended keys carry the e0 prefix on press and release', () => {
    expect(comboToScancodes('Up')).toEqual(['e0', '48', 'e0', 'c8']);
    expect(comboToScancodes('Delete')).toEqual(['e0', '53', 'e0', 'd3']);
  });

  test('combos hold modifiers and release them in reverse order', () => {
    expect(comboToScancodes('Ctrl+C')).toEqual(['1d', '2e', 'ae', '9d']);
    expect(comboToScancodes('Ctrl+Shift+Esc')).toEqual(['1d', '2a', '01', '81', 'aa', '9d']);
  });

  test('names are case-insensitive and support aliases', () => {
    expect(comboToScancodes('escape')).toEqual(comboToScancodes('ESC'));
    expect(comboToScancodes('ArrowLeft')).toEqual(comboToScancodes('Left'));
  });

  test('a sequence concatenates each combo', () => {
    expect(keysToScancodes(['Tab', 'Enter'])).toEqual(['0f', '8f', '1c', '9c']);
  });

  test('unknown keys and modifiers are rejected with a helpful message', () => {
    expect(() => comboToScancodes('Hyper')).toThrow(/Unknown key "hyper".*Supported:/);
    expect(() => comboToScancodes('Fn+A')).toThrow(/Unknown modifier "fn"/);
  });
});
