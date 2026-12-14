import { cleanup, signal, untracked } from "nsh";

export type FocusedField = {
  readonly kind: "input" | "textarea";
  blur(): void;
  readonly value?: string;
  readonly selectionStart?: number | null;
  readonly selectionEnd?: number | null;
};

type Blurrable = { blur(): void };

type FieldReads = {
  value?: () => string;
  selection?: () => { start: number; end: number };
  node?: () => Blurrable | undefined;
};

const focused = signal<FocusedField | null>(null);
const shortcutCapture = signal<symbol | null>(null);

export function focusedField(): FocusedField | null {
  return focused();
}

export function shortcutCaptureFocused(): boolean {
  return shortcutCapture() !== null;
}

export function reportShortcutCapture() {
  const owner = Symbol();
  const release = () => {
    if (untracked(shortcutCapture) === owner) shortcutCapture.set(null);
  };
  cleanup(release);
  return { onFocus: () => shortcutCapture.set(owner), onBlur: release };
}

export function setFocused(field: FocusedField) {
  focused.set(field);
}

export function clearFocusedIfHeldBy(field: FocusedField) {
  if (untracked(focused) === field) focused.set(null);
}

export function reportFocus(kind: FocusedField["kind"], reads: FieldReads = {}) {
  let own: Blurrable | undefined;
  const node = reads.node ?? (() => own);
  const field: FocusedField = { kind, blur: () => node()?.blur() };
  if (reads.value) Object.defineProperty(field, "value", { get: reads.value, enumerable: true });
  if (reads.selection) {
    const selection = reads.selection;
    Object.defineProperty(field, "selectionStart", { get: () => selection().start, enumerable: true });
    Object.defineProperty(field, "selectionEnd", { get: () => selection().end, enumerable: true });
  }
  cleanup(() => clearFocusedIfHeldBy(field));
  return {
    ref: (next: Blurrable) => {
      own = next;
    },
    onFocus: () => setFocused(field),
    onBlur: () => clearFocusedIfHeldBy(field),
  };
}
