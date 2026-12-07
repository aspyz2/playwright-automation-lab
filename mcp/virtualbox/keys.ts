/**
 * Named keys -> PC/AT scancode set 1, the format VBoxManage
 * `keyboardputscancode` expects. A key release ("break") is the make code
 * with bit 7 set; extended keys are prefixed with 0xE0 on press and release.
 */
interface Scancode {
  code: number;
  extended?: boolean;
}

const MODIFIERS: Record<string, Scancode> = {
  ctrl: { code: 0x1d },
  shift: { code: 0x2a },
  alt: { code: 0x38 },
  win: { code: 0x5b, extended: true },
};

const KEYS: Record<string, Scancode> = {
  esc: { code: 0x01 },
  backspace: { code: 0x0e },
  tab: { code: 0x0f },
  enter: { code: 0x1c },
  space: { code: 0x39 },
  capslock: { code: 0x3a },
  up: { code: 0x48, extended: true },
  down: { code: 0x50, extended: true },
  left: { code: 0x4b, extended: true },
  right: { code: 0x4d, extended: true },
  home: { code: 0x47, extended: true },
  end: { code: 0x4f, extended: true },
  pageup: { code: 0x49, extended: true },
  pagedown: { code: 0x51, extended: true },
  insert: { code: 0x52, extended: true },
  delete: { code: 0x53, extended: true },
  ...Object.fromEntries(
    ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10'].map((k, i) => [k, { code: 0x3b + i }]),
  ),
  f11: { code: 0x57 },
  f12: { code: 0x58 },
  // Digits 1-9 then 0 are contiguous in set 1.
  ...Object.fromEntries('1234567890'.split('').map((d, i) => [d, { code: 0x02 + i }])),
  ...lettersRow('qwertyuiop', 0x10),
  ...lettersRow('asdfghjkl', 0x1e),
  ...lettersRow('zxcvbnm', 0x2c),
};

const ALIASES: Record<string, string> = {
  escape: 'esc',
  return: 'enter',
  del: 'delete',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  control: 'ctrl',
  meta: 'win',
  super: 'win',
};

function lettersRow(letters: string, firstCode: number): Record<string, Scancode> {
  return Object.fromEntries(letters.split('').map((l, i) => [l, { code: firstCode + i }]));
}

const hex = (n: number) => n.toString(16).padStart(2, '0');
const press = (s: Scancode) => (s.extended ? ['e0', hex(s.code)] : [hex(s.code)]);
const release = (s: Scancode) => (s.extended ? ['e0', hex(s.code | 0x80)] : [hex(s.code | 0x80)]);

function normalize(token: string): string {
  const key = token.trim().toLowerCase();
  return ALIASES[key] ?? key;
}

export const SUPPORTED_KEYS: readonly string[] = [
  ...Object.keys(MODIFIERS).map((m) => `${m[0]!.toUpperCase()}${m.slice(1)}+<key>`),
  ...Object.keys(KEYS),
];

/**
 * Converts one key or combo ("Enter", "Ctrl+C", "Ctrl+Alt+Delete") into
 * scancode bytes: press modifiers, press+release the key, release modifiers
 * in reverse order.
 */
export function comboToScancodes(combo: string): string[] {
  const parts = combo.split('+').map(normalize);
  const keyName = parts.pop();
  if (!keyName) throw new Error(`Empty key combo "${combo}".`);

  const modifiers = parts.map((m) => {
    const mod = MODIFIERS[m];
    if (!mod) throw new Error(`Unknown modifier "${m}" in "${combo}". Use Ctrl, Shift, Alt or Win.`);
    return mod;
  });
  // A modifier alone ("Win") is a valid key press too.
  const key = KEYS[keyName] ?? MODIFIERS[keyName];
  if (!key) {
    throw new Error(`Unknown key "${keyName}" in "${combo}". Supported: ${SUPPORTED_KEYS.join(', ')}.`);
  }

  return [
    ...modifiers.flatMap(press),
    ...press(key),
    ...release(key),
    ...[...modifiers].reverse().flatMap(release),
  ];
}

export function keysToScancodes(keys: readonly string[]): string[] {
  return keys.flatMap(comboToScancodes);
}
