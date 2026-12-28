import { untracked } from "nsh";
import type { KeyEvent } from "nsh";

import { giveFirstKeys } from "../../desktop/first-keys";
import { otherFieldHasKeyboard } from "../../host/focus";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { menuOpen } from "../../ui/dropdown-menu/menu-window-dismiss";

/**
 * React's composer input redirect (hooks/useKeyboardShortcuts → inputRedirect.redirectKey): a printable
 * character typed while the keyboard is not in a text field goes into the chat input, wherever the press
 * landed. NSH has no document keydown to hang that on, so the shell captures the typing keys
 * (View.onKeyDown with captureKeys="text" in app/shell) and the composer on screen answers them here.
 * The composer declines by itself when it is not visible or already has the focus, exactly as
 * redirectKey does in React.
 */
type Redirect = (event: KeyEvent) => boolean;
type ComposerKeys = { takes: Redirect; shows: () => "draft" | "session" | null; add: (text: string) => void; types?: (text: string, removed: string, focus: boolean) => void; replaces: (from: string, to: string) => void };

let shown: ComposerKeys | null = null;
let held: (() => boolean) | null = null;
const pinned = new Map<string, Redirect>();
let lastPinned: string | null = null;

export const setComposerKeyRedirect = (next: ComposerKeys | null): void => {
  shown = next;
};

const typeFirstKeys = (text: string, removed: string): boolean => {
  if (!shown?.types || !shown.shows()) return false;
  if (text || removed) shown.types(text, removed, !otherFieldHasKeyboard() && !untracked(() => dialogOpen() || menuOpen()));
  return true;
};

export const takeFirstKeys = (): void => queueMicrotask(() => giveFirstKeys(typeFirstKeys));

export const composerOnScreen = (): ComposerKeys | null => shown;

export const holdTypedKeys = (next: () => boolean): (() => void) => {
  held = next;
  return () => {
    if (held === next) held = null;
  };
};

export const setPinnedKeyRedirect = (sessionId: string, redirect: Redirect): (() => void) => {
  pinned.set(sessionId, redirect);
  return () => {
    if (pinned.get(sessionId) === redirect) pinned.delete(sessionId);
  };
};

export const rememberChatColumn = (sessionId: string | null): void => {
  lastPinned = sessionId;
};

export const redirectKeyToComposer = (event: KeyEvent): boolean =>
  !held?.() && !otherFieldHasKeyboard() && (((lastPinned !== null && pinned.get(lastPinned)) || shown?.takes)?.(event) ?? false);
