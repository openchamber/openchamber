import { signal, untracked } from "nsh";

import { focusedField, type FocusedField } from "./focus";

type Press = { surface: symbol; field: FocusedField | null };

const pressed = signal<Press | null>(null);

export const pressSurface = (surface: symbol): void => pressed.set({ surface, field: untracked(focusedField) });
export const forgetPressedSurface = (): void => pressed.set(null);

export function surfaceTakesShortcut(surface: symbol, focusInside: boolean): boolean {
  const press = pressed();
  const pressIsLatest = press !== null && (focusedField() === null || press.field === focusedField());
  return pressIsLatest ? press.surface === surface : focusInside;
}
