import { signal, untracked } from "nsh";

export type FocusedField = {
  readonly kind: "input" | "textarea";
  blur(): void;
  readonly value?: string;
  readonly selectionStart?: number | null;
  readonly selectionEnd?: number | null;
};

const focused = signal<FocusedField | null>(null);

export function focusedField(): FocusedField | null {
  return focused();
}

export function setFocused(field: FocusedField) {
  focused.set(field);
}

export function clearFocusedIfHeldBy(field: FocusedField) {
  if (untracked(focused) === field) focused.set(null);
}
