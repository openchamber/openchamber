import { keymap, platform } from "nsh";
import type { ShortcutCombo } from "@/lib/shortcuts";
import { isMacOS } from "@/lib/utils";

export interface RecordingKeyboardEvent {
  altKey: boolean;
  code: string;
  ctrlKey: boolean;
  isComposing: boolean;
  key: string;
  metaKey: boolean;
  repeat: boolean;
  shiftKey: boolean;
}

export interface ShortcutRecordingState {
  chords: ShortcutCombo[];
  livePreview: ShortcutCombo | null;
  settled: boolean;
}

interface RecordingOptions {
  maxKeys: number;
  macModifiers: boolean;
  recordBackspace: boolean;
  shortcutToken: (event: RecordingKeyboardEvent) => string;
}

export const DEFAULT_MAX_KEY_COUNT = 3;
export const emptyRecording: ShortcutRecordingState = { chords: [], livePreview: null, settled: false };
export const usesMacShortcutModifiers = () => platform.os === "macos" || platform.os === "ios" || (platform.os === "web" && isMacOS());

const MODIFIER_KEYS = ["meta", "control", "shift", "alt"];
const NATIVE_KEY_TOKENS = new Map([
  [" ", "space"], [",", "comma"], [".", "period"], ["+", "plus"], ["-", "minus"], ["_", "minus"],
]);
const PUNCTUATION_KEYS = new Map([
  ["Backquote", "`"], ["Minus", "minus"], ["Equal", "="], ["BracketLeft", "["], ["BracketRight", "]"],
  ["Backslash", "\\"], ["Semicolon", ";"], ["Quote", "'"], ["Comma", "comma"], ["Period", "period"], ["Slash", "/"],
]);

function nativeShortcutToken(event: RecordingKeyboardEvent): string {
  const key = event.key.toLowerCase();
  if (key === "unidentified" || key === "dead" || key === "process") return "";
  if (key.length === 1) {
    const physical = event.altKey || key.charCodeAt(0) > 127;
    const namedToken = NATIVE_KEY_TOKENS.get(key);
    const shiftedSymbol = event.shiftKey && !namedToken && !/^[a-z0-9]$/.test(key);
    if (physical && /^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase();
    if (physical || shiftedSymbol) {
      if (/^Digit[0-9]$/.test(event.code)) return event.code.slice(5);
      const punctuation = PUNCTUATION_KEYS.get(event.code);
      if (punctuation) return punctuation;
    }
    return namedToken ?? key;
  }
  return key;
}

function modifiers(event: RecordingKeyboardEvent, mac: boolean, released?: string): string[] {
  const meta = event.metaKey || released === "meta";
  const ctrl = event.ctrlKey || released === "control";
  const shift = event.shiftKey || released === "shift";
  const alt = event.altKey || released === "alt";
  const parts: string[] = [];
  if (mac ? meta : ctrl) parts.push("mod");
  if (mac ? ctrl : meta) parts.push(mac ? "ctrl" : "super");
  if (shift) parts.push("shift");
  if (alt) parts.push("alt");
  return parts;
}

export function isBareBackspace(event: RecordingKeyboardEvent): boolean {
  return event.key === "Backspace" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

export function modifierReleaseChord(event: RecordingKeyboardEvent, maxKeys: number): ShortcutCombo | null {
  const key = event.key.toLowerCase();
  if (!MODIFIER_KEYS.includes(key)) return null;
  const parts = modifiers(event, usesMacShortcutModifiers(), key);
  return parts.length <= maxKeys ? parts.join("+") : null;
}

export function settleShortcutRecordingState(state: ShortcutRecordingState): ShortcutRecordingState {
  return state.chords.length > 0 ? { ...state, livePreview: null, settled: true } : state;
}

export function updateShortcutRecordingState(
  state: ShortcutRecordingState,
  event: RecordingKeyboardEvent,
  phase: "keydown" | "keyup",
  maxChords = 2,
  {
    maxKeys = DEFAULT_MAX_KEY_COUNT,
    macModifiers = usesMacShortcutModifiers(),
    recordBackspace = false,
    shortcutToken = nativeShortcutToken,
  }: Partial<RecordingOptions> = {},
): ShortcutRecordingState {
  if (event.repeat || event.isComposing) return state;
  const parts = modifiers(event, macModifiers);
  const livePreview = parts.length && parts.length <= maxKeys ? parts.join("+") : null;
  if (phase === "keyup") return { ...state, livePreview };

  if (isBareBackspace(event) && (state.chords.length !== 1 || state.settled) && !recordBackspace) {
    const chords = state.chords.slice(0, -1);
    return { chords, livePreview: null, settled: chords.length > 0 };
  }

  if (parts.length + 1 > maxKeys || MODIFIER_KEYS.includes(event.key.toLowerCase())) {
    return { ...state, livePreview };
  }
  const key = shortcutToken(event);
  if (!key) return { ...state, livePreview };
  const chord = [...parts, key].join("+");
  const chords = state.settled ? [chord] : state.chords.length < maxChords ? [...state.chords, chord] : state.chords;
  return { chords, livePreview: null, settled: chords.length >= maxChords };
}

export function nativeMenuAccepts(combo: ShortcutCombo): boolean {
  const parts = combo.split("+");
  if (combo.includes(" ") || !parts.slice(0, -1).some((part) => part !== "shift")) return false;
  const key = parts.at(-1);
  if (!key || ["mod", "ctrl", "super", "shift", "alt"].includes(key)) return false;
  try {
    keymap.label(combo.replace("arrow", "").replace(/(?:comma|period)$/, (token) => token === "comma" ? "," : "."));
    return true;
  } catch {
    return false;
  }
}
