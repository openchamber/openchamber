import { keymap } from "nsh";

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
  ...TYPING_KEYS.map(({ combo, character, shift }): Binding => [combo, { key: character, command: false, shift }]),
];

export function bindGridKeys(shown: { cell: boolean; editable: boolean }, run: (key: GridKey) => void): () => void {
  const keys: Binding[] = [SELECT_ALL];
  if (shown.editable) keys.push(...HISTORY_KEYS);
  if (shown.cell) keys.push(...CELL_KEYS);
  if (shown.cell && shown.editable) keys.push(...EDIT_KEYS);
  const stops = keys.map(([combo, key]) =>
    keymap.bind(combo, () => run(key), { when: "always", forFocus: true, overFocused: true, repeat: true }));
  return () => stops.forEach((stop) => stop());
}
