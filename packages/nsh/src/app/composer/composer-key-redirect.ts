import { signal, untracked } from "nsh";
import type { KeyEvent } from "nsh";

import { giveFirstKeys } from "../../desktop/first-keys";
import { otherFieldHasKeyboard } from "../../host/focus";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { menuOpen } from "../../ui/dropdown-menu/menu-window-dismiss";

/**
 * React's composer input redirect (hooks/useKeyboardShortcuts → inputRedirect.redirectKey): a printable
 * character typed while the keyboard is not in a text field goes into the chat input, wherever the press
 * landed. The shell hears typed characters (app/shell/global-shortcuts.ts) and the composer on screen
 * answers them here.
 * The composer declines by itself when it is not visible or already has the focus, exactly as
 * redirectKey does in React.
 */
type Redirect = (event: KeyEvent) => boolean;
type LetterKeys = { takes: Redirect; wants: () => boolean };
type ComposerKeys = LetterKeys & { shows: () => "draft" | "session" | null; add: (text: string) => void; types?: (text: string, removed: string, focus: boolean, waits?: boolean) => void; replaces: (from: string, to: string) => void };

const onScreen = signal<ComposerKeys | null>(null);
let held: (() => boolean) | null = null;
const pinned = signal<ReadonlyMap<string, LetterKeys>>(new Map());
const lastPinned = signal<string | null>(null);

export const setComposerKeyRedirect = (next: ComposerKeys | null): void => {
  onScreen.set(next);
};

const typeFirstKeys = (text: string, removed: string, waits?: boolean): boolean => {
  const shown = composerOnScreen();
  if (!shown?.types || !shown.shows()) return false;
  shown.types(text, removed, !otherFieldHasKeyboard() && !untracked(() => dialogOpen() || menuOpen()), waits);
  return true;
};

export const takeFirstKeys = (): void => queueMicrotask(() => giveFirstKeys(typeFirstKeys));

export const composerOnScreen = (): ComposerKeys | null => untracked(onScreen);

export const holdTypedKeys = (next: () => boolean): (() => void) => {
  held = next;
  return () => {
    if (held === next) held = null;
  };
};

export const setPinnedKeyRedirect = (sessionId: string, keys: LetterKeys): (() => void) => {
  pinned.update((all) => new Map(all).set(sessionId, keys));
  return () => {
    pinned.update((all) => all.get(sessionId) === keys ? new Map([...all].filter(([id]) => id !== sessionId)) : all);
  };
};

export const rememberChatColumn = (sessionId: string | null): void => {
  lastPinned.set(sessionId);
};

const composerForLetters = (): LetterKeys | null => {
  const last = lastPinned();
  return (last !== null ? pinned().get(last) : undefined) ?? onScreen();
};

export const composerWantsLetters = (): boolean => composerForLetters()?.wants() === true;

export const redirectKeyToComposer = (event: KeyEvent): boolean =>
  !held?.() && !otherFieldHasKeyboard() && (untracked(composerForLetters)?.takes(event) ?? false);
