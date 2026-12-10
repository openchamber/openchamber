import type React from 'react';
import { isDesktopShell } from '@/lib/desktop';
import { isMacOS, isWindows } from '@/lib/utils';

import { formatShortcutOnPlatform, isUnassignedShortcut, normalizeCombo, isValidShortcutCombo, parseShortcut, UNASSIGNED_SHORTCUT, type ShortcutDisplayPlatform, type ShortcutModifier, type ShortcutCombo } from './combo';
export { normalizeCombo, isValidShortcutCombo, parseShortcut, UNASSIGNED_SHORTCUT, type ParsedShortcut, type ShortcutCombo } from './combo';
export type ShortcutConflict = 'exact' | 'prefix';

const RISKY_BROWSER_SHORTCUT_KEYS = new Set(['w', 't', 'r', 'p', 's', 'f', 'l', 'n', 'q', 'd', 'h', 'j', 'o', 'u']);
const MODIFIER_KEY_ALIASES: Record<ShortcutModifier, readonly string[]> = {
  mod: isMacOS() && isDesktopShell() ? ['meta'] : isMacOS() ? ['meta', 'control'] : ['control'],
  shift: ['shift'],
  alt: ['alt'],
  ctrl: ['control'],
  super: ['meta'],
};

const SHIFTED_KEY_BASE_MAP: Record<string, string> = {
  '{': '[',
  '}': ']',
  ':': ';',
  '"': "'",
  '<': ',',
  '>': '.',
  '?': '/',
  '|': '\\',
  '~': '`',
  '!': '1',
  '@': '2',
  '#': '3',
  '$': '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
};

export function keyToShortcutToken(key: string): string {
  const lowered = key.toLowerCase();

  if (lowered === ',') return 'comma';
  if (lowered === '.') return 'period';
  if (lowered === ' ') return 'space';
  if (lowered === 'esc') return 'escape';
  if (lowered === '+') return 'plus';
  if (lowered === '-' || lowered === '_') return 'minus';
  if (lowered === 'arrowup') return 'arrowup';
  if (lowered === 'arrowdown') return 'arrowdown';
  if (lowered === 'arrowleft') return 'arrowleft';
  if (lowered === 'arrowright') return 'arrowright';

  return SHIFTED_KEY_BASE_MAP[lowered] ?? lowered;
}

function getShortcutDisplayPlatform(): ShortcutDisplayPlatform {
  if (isMacOS()) return 'macos';
  if (isWindows()) return 'windows';
  return 'other';
}

export function formatShortcutForDisplay(
  combo: ShortcutCombo,
  unassignedLabel = 'Unassigned',
  platform = getShortcutDisplayPlatform(),
): string {
  return formatShortcutOnPlatform(combo, unassignedLabel, platform);
}

export function getShortcutConflict(left: ShortcutCombo, right: ShortcutCombo): ShortcutConflict | undefined {
  const normalizedLeft = normalizeCombo(left);
  const normalizedRight = normalizeCombo(right);
  const hasInvalidBinding = !isValidShortcutCombo(normalizedLeft) || !isValidShortcutCombo(normalizedRight);
  const hasUnassignedBinding = normalizedLeft === UNASSIGNED_SHORTCUT
    || normalizedRight === UNASSIGNED_SHORTCUT;
  if (hasInvalidBinding || hasUnassignedBinding) return undefined;
  if (normalizedLeft === normalizedRight) return 'exact';

  const leftChords = normalizedLeft.split(' ');
  const rightChords = normalizedRight.split(' ');
  const sharesLeader = leftChords[0] === rightChords[0];
  return sharesLeader && leftChords.length !== rightChords.length ? 'prefix' : undefined;
}

const MENU_ACCELERATOR_KEY = /^(?:[a-z0-9]|f(?:[1-9]|1\d|2[0-4])|arrow(?:up|down|left|right)|space|tab|escape|backspace|delete|insert|home|end|pageup|pagedown|comma|period|plus|minus|enter|[/;'[\]\\`=])$/;

export function isMenuAcceleratorCombo(combo: ShortcutCombo): boolean {
  const parsed = parseShortcut(combo);
  if (parsed?.chords.length !== 1) return false;
  const { modifiers, key } = parsed.chords[0];
  return MENU_ACCELERATOR_KEY.test(key) && (['mod', 'ctrl', 'alt', 'super'] as const).some((modifier) => modifiers.has(modifier));
}

export function isRiskyBrowserShortcut(combo: ShortcutCombo): boolean {
  if (isUnassignedShortcut(combo)) return false;
  const parsed = parseShortcut(combo);
  if (!parsed) return false;
  return parsed.chords.some((chord) => {
    if (!chord.modifiers.has('mod')) return false;
    if (chord.modifiers.has('alt')) return false;
    if (chord.modifiers.has('shift')) {
      return chord.key.toLowerCase() === 'w' || chord.key.toLowerCase() === 'q';
    }
    return RISKY_BROWSER_SHORTCUT_KEYS.has(chord.key.toLowerCase());
  });
}

const CODE_KEY_MAP = new Map<string, string>([
  ['Comma', ','],
  ['Period', '.'],
  ['Slash', '/'],
  ['Backquote', '`'],
  ['BracketLeft', '['],
  ['BracketRight', ']'],
  ['Semicolon', ';'],
  ['Quote', "'"],
  ['Minus', '-'],
  ['Equal', '='],
]);

function keyFromEventCode(code: string): string | null {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  return CODE_KEY_MAP.get(code) ?? null;
}

export function resolveShortcutEventKey(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'altKey'>,
): string {
  const raw = event.key;
  if (event.altKey) return keyFromEventCode(event.code) ?? raw;
  if (raw.length === 1 && raw.charCodeAt(0) > 127) return keyFromEventCode(event.code) ?? raw;
  return raw;
}

export function resolveShortcutEventDigit(
  event: Pick<KeyboardEvent, 'key' | 'code'>,
): string | null {
  if (event.code.startsWith('Digit') && event.code.length === 6) return event.code.slice(5);
  return event.key.length === 1 && event.key >= '0' && event.key <= '9' ? event.key : null;
}

export function eventMatchesShortcut(
  event: KeyboardEvent | React.KeyboardEvent,
  combo: ShortcutCombo,
): boolean {
  if (isUnassignedShortcut(combo)) return false;
  const parsed = parseShortcut(combo);
  if (!parsed || parsed.chords.length !== 1) return false;
  const chord = parsed.chords[0];

  const expectedMod = chord.modifiers.has('mod');
  const expectedShift = chord.modifiers.has('shift');
  const expectedAlt = chord.modifiers.has('alt');
  const expectedCtrl = chord.modifiers.has('ctrl');
  const expectedSuper = chord.modifiers.has('super');
  const isDesktopMac = isMacOS() && isDesktopShell();
  const isMac = isMacOS();
  let modMatches = event.ctrlKey;
  if (isDesktopMac) {
    modMatches = event.metaKey;
  } else if (isMac) {
    modMatches = event.metaKey || event.ctrlKey;
  }

  if (expectedMod && !modMatches) return false;
  if (isMac) {
    if (expectedSuper) return false;
    if (!expectedMod && event.metaKey) return false;
  } else if (expectedSuper !== event.metaKey) {
    return false;
  }
  if (expectedShift !== event.shiftKey) return false;
  if (expectedAlt !== event.altKey) return false;
  if (expectedCtrl) {
    if (!event.ctrlKey) return false;
  } else {
    const ctrlUsedAsMod = expectedMod && !isDesktopMac && event.ctrlKey;
    if (event.ctrlKey && !ctrlUsedAsMod) return false;
  }

  return keyToShortcutToken(resolveShortcutEventKey(event)) === keyToShortcutToken(chord.key);
}

export function heldSequenceChord(leader: ShortcutCombo, chord: ShortcutCombo): ShortcutCombo | undefined {
  const modifiers = parseShortcut(leader)?.chords[0]?.modifiers;
  return modifiers && normalizeCombo([...modifiers, chord].join('+'));
}

export function eventMatchesHeldSequenceKey(
  event: KeyboardEvent | React.KeyboardEvent,
  leader: ShortcutCombo,
  chord: ShortcutCombo,
): boolean {
  const held = heldSequenceChord(leader, chord);
  return held !== undefined && eventMatchesShortcut(event, held);
}

export function isShortcutPrefixHeld(prefixCombo: ShortcutCombo, heldKeys: ReadonlySet<string>): boolean {
  if (isUnassignedShortcut(prefixCombo)) return false;
  const parsed = parseShortcut(prefixCombo);
  if (!parsed || parsed.chords.length !== 1) return false;
  const chord = parsed.chords[0];

  for (const modifier of chord.modifiers) {
    if (!MODIFIER_KEY_ALIASES[modifier].some((alias) => heldKeys.has(alias))) return false;
  }
  return !chord.key || heldKeys.has(chord.key.toLowerCase());
}

export function eventMatchesShortcutPrefix(
  event: KeyboardEvent | React.KeyboardEvent,
  prefixCombo: ShortcutCombo,
  heldKeys?: ReadonlySet<string>,
): boolean {
  if (isUnassignedShortcut(prefixCombo)) return false;
  const parsed = parseShortcut(prefixCombo);
  if (!parsed || parsed.chords.length !== 1) return false;
  const chord = parsed.chords[0];
  const expectedMod = chord.modifiers.has('mod');
  const expectedShift = chord.modifiers.has('shift');
  const expectedAlt = chord.modifiers.has('alt');
  const expectedCtrl = chord.modifiers.has('ctrl');
  const isDesktopMac = isMacOS() && isDesktopShell();
  const isMac = isMacOS();
  const modMatches = isDesktopMac ? event.metaKey : isMac ? event.metaKey || event.ctrlKey : event.ctrlKey;

  if (expectedMod && !modMatches) return false;
  if (!expectedMod && event.metaKey) return false;
  if (expectedShift !== event.shiftKey || expectedAlt !== event.altKey) return false;
  if (expectedCtrl) {
    if (!event.ctrlKey) return false;
  } else {
    const ctrlUsedAsMod = expectedMod && !isDesktopMac && event.ctrlKey;
    if (event.ctrlKey && !ctrlUsedAsMod) return false;
  }

  return !chord.key || Boolean(heldKeys?.has(chord.key.toLowerCase()));
}
