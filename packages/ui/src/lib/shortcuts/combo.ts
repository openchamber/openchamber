export type ShortcutModifier = 'mod' | 'shift' | 'alt' | 'ctrl' | 'super';
export type ShortcutDisplayPlatform = 'macos' | 'windows' | 'other';
type ShortcutKey = string;

export type ShortcutCombo = string;

export const UNASSIGNED_SHORTCUT: ShortcutCombo = '__unassigned__';

interface ParsedShortcutChord {
  modifiers: Set<ShortcutModifier>;
  key: ShortcutKey;
}

export interface ParsedShortcut {
  chords: ReadonlyArray<ParsedShortcutChord>;
}

const MODIFIER_KEY_MAP: Record<string, ShortcutModifier> = {
  mod: 'mod',
  shift: 'shift',
  alt: 'alt',
  option: 'alt',
  ctrl: 'ctrl',
  meta: 'mod',
  cmd: 'mod',
  command: 'mod',
  super: 'super',
  win: 'super',
};

const MODIFIER_LABELS: Record<ShortcutDisplayPlatform, Record<ShortcutModifier, string>> = {
  macos: {
    mod: '⌘',
    shift: '⇧',
    alt: '⌥',
    ctrl: '⌃',
    super: 'Super',
  },
  windows: {
    mod: 'Ctrl',
    shift: 'Shift',
    alt: 'Alt',
    ctrl: 'Ctrl',
    super: 'Win',
  },
  other: {
    mod: 'Ctrl',
    shift: 'Shift',
    alt: 'Alt',
    ctrl: 'Ctrl',
    super: 'Super',
  },
};

const KEY_LABEL_MAP: Record<string, string> = {
  comma: ',',
  period: '.',
  minus: '-',
  plus: '+',
  enter: 'Enter',
  escape: 'Esc',
  tab: 'Tab',
  space: 'Space',
  backspace: '⌫',
  delete: '⌦',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  home: 'Home',
  end: 'End',
  pageup: 'Page Up',
  pagedown: 'Page Down',
};

const MODIFIER_PRIORITY: ShortcutModifier[] = ['mod', 'ctrl', 'super', 'shift', 'alt'];
export function isUnassignedShortcut(combo: ShortcutCombo): boolean {
  return combo.trim().toLowerCase() === UNASSIGNED_SHORTCUT;
}

export function normalizeCombo(combo: ShortcutCombo): ShortcutCombo {
  if (isUnassignedShortcut(combo)) return UNASSIGNED_SHORTCUT;

  const chords = combo
    .trim()
    .replace(/\s*\+\s*/g, '+')
    .split(/\s+/)
    .filter(Boolean);
  if (chords.length === 0 || chords.length > 2) return '';

  return chords.map(normalizeChord).join(' ');
}

function normalizeChord(combo: ShortcutCombo): ShortcutCombo {
  const rawParts = combo
    .toLowerCase()
    .trim()
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  const modifiers = new Set<ShortcutModifier>();
  let key = '';

  for (const rawPart of rawParts) {
    const part = rawPart === ',' ? 'comma' : rawPart === '.' ? 'period' : rawPart;
    const modifier = MODIFIER_KEY_MAP[part];
    if (modifier) {
      modifiers.add(modifier);
    } else {
      key = part;
    }
  }

  const orderedModifiers = MODIFIER_PRIORITY.filter((modifier) => modifiers.has(modifier));
  return [...orderedModifiers, key].filter(Boolean).join('+');
}

export function isValidShortcutCombo(combo: ShortcutCombo): boolean {
  if (isUnassignedShortcut(combo)) return true;
  const parsed = parseShortcut(combo);
  return parsed !== undefined && parsed.chords.every((chord) => chord.key.trim().length > 0);
}

export function parseShortcut(combo: ShortcutCombo): ParsedShortcut | undefined {
  if (isUnassignedShortcut(combo)) {
    return { chords: [{ modifiers: new Set<ShortcutModifier>(), key: UNASSIGNED_SHORTCUT }] };
  }

  const normalized = normalizeCombo(combo);
  if (!normalized) return undefined;

  return {
    chords: normalized.split(' ').map((chord) => {
      const modifiers = new Set<ShortcutModifier>();
      let key: ShortcutKey = '';
      for (const part of chord.split('+')) {
        const modifier = MODIFIER_KEY_MAP[part];
        if (modifier) {
          modifiers.add(modifier);
        } else {
          key = part;
        }
      }
      return { modifiers, key };
    }),
  };
}

export function formatShortcutOnPlatform(
  combo: ShortcutCombo,
  unassignedLabel: string,
  platform: ShortcutDisplayPlatform,
): string {
  if (isUnassignedShortcut(combo)) return unassignedLabel;
  const parsed = parseShortcut(combo);
  if (!parsed || parsed.chords.some((chord) => !chord.key && chord.modifiers.size === 0)) {
    return unassignedLabel;
  }
  return parsed.chords.map((chord) => formatChordForDisplay(chord, platform)).join(', ');
}

function formatChordForDisplay(
  parsed: ParsedShortcutChord,
  platform: ShortcutDisplayPlatform,
): string {
  const modifierLabels = MODIFIER_LABELS[platform];
  const parts = MODIFIER_PRIORITY
    .filter((modifier) => parsed.modifiers.has(modifier))
    .map((modifier) => modifierLabels[modifier]);
  if (parsed.key) {
    parts.push(KEY_LABEL_MAP[parsed.key.toLowerCase()] || parsed.key.toUpperCase());
  }
  return parts.join(' + ');
}
