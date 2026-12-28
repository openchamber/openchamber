import { cleanup, effect, signal, untracked } from "nsh";
import { currentWindow, focusedWindow } from "nsh/desktop";

import { desktopWindowsAvailable } from "./desktop-windows";

export type FocusedField = {
  readonly kind: "input" | "textarea";
  blur(): void;
  readonly keepsEscape?: boolean;
  readonly messageField?: boolean;
  readonly value?: string;
  readonly selectionStart?: number | null;
  readonly selectionEnd?: number | null;
};

type Blurrable = { blur(): void };

type FieldReads = {
  value?: () => string;
  selection?: () => { start: number; end: number };
  node?: () => Blurrable | undefined;
  keepsEscape?: boolean;
  messageField?: boolean;
};

const focused = signal<FocusedField | null>(null);
/** A field that takes app shortcuts while it is focused. `keys` null means every chord. */
type ShortcutCapture = { owner: symbol; keys: ReadonlySet<string> | null };
const shortcutCapture = signal<ShortcutCapture | null>(null);

export function focusedField(): FocusedField | null {
  return focused();
}

export const messageFieldHasKeyboard = (): boolean => untracked(focused)?.messageField === true;

export function shortcutCaptureFocused(): boolean {
  return shortcutCapture() !== null;
}

/** The chords a field takes from the app: undefined without a capture, null for all of them. */
export function capturedShortcutKeys(): ReadonlySet<string> | null | undefined {
  const capture = shortcutCapture();
  if (!capture) return undefined;
  return capture.keys;
}

export function reportShortcutCapture() {
  const owner = Symbol();
  const release = () => {
    if (untracked(shortcutCapture)?.owner === owner) shortcutCapture.set(null);
  };
  cleanup(release);
  return { onFocus: () => shortcutCapture.set({ owner, keys: null }), onBlur: release };
}

/** A field that owns only the chords it lists while it keeps the focus (a completion
 *  popup's Ctrl+P/Ctrl+N), as React's dispatcher skips a key the field already handled. */
export function useShortcutChordCapture(keys: () => readonly string[] | null) {
  const owner = Symbol();
  effect(() => {
    const next = keys();
    const current = untracked(shortcutCapture);
    if (!next || next.length === 0) {
      if (current?.owner === owner) shortcutCapture.set(null);
      return;
    }
    const set = new Set(next);
    if (current?.owner === owner && current.keys && current.keys.size === set.size && [...set].every((key) => current.keys?.has(key))) return;
    shortcutCapture.set({ owner, keys: set });
    return () => {
      if (untracked(shortcutCapture)?.owner === owner) shortcutCapture.set(null);
    };
  });
}

const keyboards = new Set<() => boolean>();

const inOwnWindow = (has: () => boolean) => {
  const own = desktopWindowsAvailable ? currentWindow() : null;
  return () => has() && (own === null || (focusedWindow() ?? own).id === own.id);
};

export function reportKeyboard(has: () => boolean) {
  const hasHere = inOwnWindow(has);
  keyboards.add(hasHere);
  cleanup(() => keyboards.delete(hasHere));
}

const lettersOwners = signal<readonly (() => boolean)[]>([]);

export function reportLettersTaken(takes: () => boolean) {
  const takesHere = inOwnWindow(takes);
  lettersOwners.update((owners) => [...owners, takesHere]);
  cleanup(() => lettersOwners.update((owners) => owners.filter((owner) => owner !== takesHere)));
}

export const lettersTaken = (): boolean => lettersOwners().some((takes) => takes());

export const otherFieldHasKeyboard = (): boolean => untracked(() => [...keyboards].some((has) => has()));

let leaving: (() => void) | null = null;

export function onFieldLeave(run: () => void) {
  let done = false;
  const leave = () => {
    done = true;
    run();
  };
  const release = () => {
    if (leaving === leave) leaving = null;
  };
  cleanup(release);
  return {
    onFocus: () => {
      done = false;
      leaving = leave;
    },
    onBlur: () => {
      release();
      if (!done) run();
      done = false;
    },
  };
}

export function leaveField() {
  const leave = leaving;
  leaving = null;
  if (leave) untracked(leave);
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
  const field: FocusedField = { kind, blur: () => node()?.blur(), keepsEscape: reads.keepsEscape, messageField: reads.messageField };
  if (reads.value) Object.defineProperty(field, "value", { get: reads.value, enumerable: true });
  if (reads.selection) {
    const selection = reads.selection;
    Object.defineProperty(field, "selectionStart", { get: () => selection().start, enumerable: true });
    Object.defineProperty(field, "selectionEnd", { get: () => selection().end, enumerable: true });
  }
  cleanup(() => clearFocusedIfHeldBy(field));
  let typing = false;
  if (!reads.messageField) reportKeyboard(() => typing);
  return {
    ref: (next: Blurrable) => {
      own = next;
    },
    onFocus: () => {
      typing = true;
      setFocused(field);
    },
    onBlur: () => {
      typing = false;
      clearFocusedIfHeldBy(field);
    },
  };
}
