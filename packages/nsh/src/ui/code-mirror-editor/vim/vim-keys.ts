import { parseVimMappings } from "@/lib/codemirror/vimMappings";

import type { VimKey } from "./vim-session";

const NAMES = new Map([["escape", "Escape"], ["enter", "Enter"], ["backspace", "Backspace"], ["delete", "Delete"], ["tab", "Tab"], ["insert", "Insert"], ["space", " "], ["up", "ArrowUp"], ["down", "ArrowDown"], ["left", "ArrowLeft"], ["right", "ArrowRight"], ["home", "Home"], ["end", "End"], ["pageup", "PageUp"], ["pagedown", "PageDown"]]);
const NAMED = [...NAMES.keys()].filter((name) => name !== "space");
const CONTROL = [..."abcdefinopqrtuvwxy[", "space", "backspace", "escape"];
const VIM_NAMES = new Map([["esc", "escape"], ["cr", "enter"], ["enter", "enter"], ["return", "enter"], ["bs", "backspace"], ["del", "delete"], ["ins", "insert"], ["tab", "tab"], ["space", "space"], ["up", "up"], ["down", "down"], ["left", "left"], ["right", "right"], ["home", "home"], ["end", "end"], ["pageup", "pageup"], ["pagedown", "pagedown"]]);
const VIM_MODIFIERS = new Map([["c", "ctrl"], ["a", "alt"], ["s", "shift"], ["m", "cmd"], ["d", "cmd"]]);

const onMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
export const spelled = (keystroke: string) => keystroke.replace(/\bmod\b/, onMac() ? "cmd" : "ctrl");

const mappedKeys = (mappings: string) => parseVimMappings(mappings).mappings.flatMap(({ lhs }) =>
  Array.from(lhs.matchAll(/<((?:[casmd]-)+)([^>\s]+)>/gi), ([, modifiers, name]) => {
    const key = VIM_NAMES.get(name.toLowerCase()) ?? (/^([a-z0-9[\]\\;',./`=-]|f\d{1,2})$/i.test(name) ? name.toLowerCase() : null);
    const held = modifiers.toLowerCase().split("-").filter(Boolean).map((modifier) => VIM_MODIFIERS.get(modifier));
    return key ? [...new Set(held), key].join("+") : null;
  }).filter((key) => key !== null));

export function vimCaptureKeys(mappings: string): string[] {
  return [...new Set([
    ...NAMED, ...NAMED.map((name) => `shift+${name}`), ...CONTROL.map((name) => `ctrl+${name}`),
    ...["z", "shift+z", "d"].map((name) => spelled(`mod+${name}`)), ...mappedKeys(mappings),
  ])];
}

export const isIgnoredInVim = (keystroke: string) => onMac() && keystroke === "cmd+d";

export function vimKeyOf(keystroke: string): VimKey {
  const parts = keystroke.split("+");
  const name = parts.pop() ?? "";
  return { key: NAMES.get(name) ?? name, ctrl: parts.includes("ctrl"), alt: parts.includes("alt"), meta: parts.includes("cmd"), shift: parts.includes("shift") };
}
