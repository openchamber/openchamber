import { keymap, platform, type KeyEvent } from "nsh";

import { TYPING_KEYS } from "../lib/typing-keys";

export type GridKey = { key: string; command: boolean; shift: boolean };

const plain = (key: string): GridKey => ({ key, command: false, shift: false });
const shifted = (key: string): GridKey => ({ key, command: false, shift: true });
const command = (key: string, shift = false): GridKey => ({ key, command: true, shift });

type Binding = readonly [combo: string, key: GridKey];

const HISTORY_KEYS: readonly Binding[] = [["mod+z", command("z")], ["mod+shift+z", command("z", true)]];
const SELECT_ALL: Binding = ["mod+a", command("a")];
const CELL_KEYS: readonly Binding[] = [
  ["mod+c", command("c")],
  ["up", plain("ArrowUp")],
  ["down", plain("ArrowDown")],
  ["left", plain("ArrowLeft")],
  ["right", plain("ArrowRight")],
  ["shift+up", shifted("ArrowUp")],
  ["shift+down", shifted("ArrowDown")],
  ["shift+left", shifted("ArrowLeft")],
  ["shift+right", shifted("ArrowRight")],
  ["tab", plain("Tab")],
  ["shift+tab", shifted("Tab")],
  ["escape", plain("Escape")],
  ["enter", plain("Enter")],
  ["f2", plain("F2")],
];
const EDIT_KEYS: readonly Binding[] = [
  ["mod+v", command("v")],
  ["delete", plain("Delete")],
  ["backspace", plain("Backspace")],
  ["space", plain(" ")],
  ["shift+space", shifted(" ")],
];
export const CELL_TYPING_KEYS: readonly string[] = TYPING_KEYS.map(({ combo }) => combo);
const KEEP_FROM_COMPOSER = Object.fromEntries(CELL_TYPING_KEYS.map((combo) => [combo, () => {}]));

export const typedInCell = ({ key, modifiers }: KeyEvent): GridKey | null =>
  key.length === 1 && key !== " " && !modifiers.control && !modifiers.platform && !modifiers.alt ? { key, command: false, shift: modifiers.shift } : null;

export function bindGridKeys(shown: { cell: boolean; editable: boolean }, run: (key: GridKey) => void): () => void {
  const keys: Binding[] = [SELECT_ALL];
  if (shown.editable) keys.push(...HISTORY_KEYS);
  if (shown.cell) keys.push(...CELL_KEYS);
  if (shown.cell && shown.editable) keys.push(...EDIT_KEYS);
  const stops = keys.map(([combo, key]) =>
    keymap.bind(combo, () => run(key), { when: "always", forFocus: true, overFocused: true, repeat: true }));
  if (platform.os === "web" && shown.cell && shown.editable) stops.push(keymap.bind(KEEP_FROM_COMPOSER, { when: "always", overFocused: true, repeat: true, passThrough: true }));
  return () => stops.forEach((stop) => stop());
}
